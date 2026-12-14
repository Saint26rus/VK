import { NextRequest } from "next/server";
import { findApp } from "@/lib/catalog";
import { createBuyerAuthenticator } from "@/server/buyer-auth";
import {
  buildInstallManifest,
  makeInstallUrl,
  makePackageUrl,
} from "@/server/install-manifest";
import { isOpaqueToken } from "@/server/install-grants";
import { installationUnavailable } from "@/server/install-unavailable";
import { getOwnerInstallStatus } from "@/server/owner-install-status";
import { storePostOrigin, storeRequestOrigin } from "@/server/store-origin";

const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "X-Content-Type-Options": "nosniff",
};

function config() {
  const url = process.env.TAPLI_SUPABASE_URL;
  const key = process.env.TAPLI_SUPABASE_PUBLISHABLE_KEY;
  const origin = process.env.TAPLI_PUBLIC_ORIGIN;
  const pilot = process.env.TAPLI_OWNER_OTA_ENABLED === "true";
  // Stopping new sales must not strand an existing paid entitlement.
  // Trial and purchase rights are checked independently by the OTA RPC.
  const production = process.env.TAPLI_OTA_ENABLED === "true";
  if (
    pilot === production ||
    (pilot && process.env.TAPLI_TRIAL_ENABLED === "true") ||
    process.env.TAPLI_AUTH_ENABLED !== "true" ||
    !url ||
    !key ||
    !origin
  )
    return null;
  try {
    if (
      new URL(url).origin !== url ||
      new URL(origin).origin !== origin ||
      !url.startsWith("https://") ||
      !origin.startsWith("https://") ||
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)
    )
      return null;
    return { url, key, origin, pilot };
  } catch {
    return null;
  }
}

type Config = NonNullable<ReturnType<typeof config>>;
const denied = (_head = false) => new Response(null, { status: 404, headers });
async function gateway(
  cfg: Config,
  body: unknown,
  token?: string,
  signal?: AbortSignal,
) {
  const path = cfg.pilot
    ? "/functions/v1/tapli-owner-install"
    : "/functions/v1/tapli-install";
  return fetch(new URL(path, cfg.url), {
    method: "POST",
    headers: {
      apikey: cfg.key,
      ...(token ? { Authorization: "Bearer " + token } : {}),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    cache: "no-store",
    redirect: "error",
    ...(signal ? { signal } : {}),
  });
}

export async function pilotStatus(request: NextRequest) {
  const cfg = config();
  const token = request.cookies.get("__Host-tapli-buyer")?.value;
  const appId = request.nextUrl.searchParams.get("app");
  if (
    !cfg?.pilot ||
    !appId ||
    !findApp(appId) ||
    [...request.nextUrl.searchParams.keys()].length !== 1
  )
    return Response.json({ enabled: false }, { headers });
  const status = await getOwnerInstallStatus({
    hasSession: Boolean(token),
    getStatus: () =>
      gateway(
        cfg,
        { action: "status", appId },
        token,
        AbortSignal.timeout(15000),
      ),
  });
  return Response.json(status, { headers });
}

export async function createSession(request: NextRequest) {
  const cfg = config();
  if (!cfg) return installationUnavailable();
  const origin = storePostOrigin(request, cfg.origin);
  if (
    !origin ||
    !request.headers.get("content-type")?.startsWith("application/json")
  )
    return denied();
  const token = request.cookies.get("__Host-tapli-buyer")?.value;
  if (!token)
    return Response.json(
      { code: "SIGN_IN_REQUIRED" },
      { status: 401, headers },
    );
  try {
    const authenticate = createBuyerAuthenticator({
      projectUrl: cfg.url,
      publishableKey: cfg.key,
    });
    const user = await authenticate(
      new Request(cfg.origin, {
        headers: { authorization: "Bearer " + token },
      }),
    );
    if (!user)
      return Response.json(
        { code: "SIGN_IN_REQUIRED" },
        { status: 401, headers },
      );
    if (
      process.env.TAPLI_SIGNUP_ENABLED !== "true" &&
      user !== process.env.TAPLI_AUTH_PILOT_USER_ID
    )
      return Response.json(
        { code: "ACCESS_UNAVAILABLE" },
        { status: 403, headers },
      );
    const raw = await request.text();
    if (raw.length > 1024) return denied();
    const input = JSON.parse(raw);
    if (cfg.pilot) {
      if (
        typeof input.appId !== "string" ||
        !findApp(input.appId) ||
        Object.keys(input).length !== 1
      )
        return denied();
    } else if (
      typeof input.itemId !== "string" ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(input.itemId)
    ) {
      return denied();
    }
    const result = await gateway(
      cfg,
      cfg.pilot
        ? { action: "create", appId: input.appId }
        : { action: "create", itemId: input.itemId },
      token,
      AbortSignal.timeout(18000),
    );
    if (!result.ok) {
      await result.body?.cancel().catch(() => undefined);
      if (result.status === 401)
        return Response.json(
          { code: "SIGN_IN_REQUIRED" },
          { status: 401, headers },
        );
      if (cfg.pilot) {
        if (result.status === 403 || result.status === 404)
          return Response.json(
            { code: "ACCESS_UNAVAILABLE" },
            { status: 404, headers },
          );
        return installationUnavailable();
      }
      return denied();
    }
    const data = await result.json();
    if (
      !isOpaqueToken(data.manifestTicket) ||
      !Number.isFinite(Date.parse(data.expiresAt)) ||
      Date.parse(data.expiresAt) <= Date.now()
    )
      return denied();
    return Response.json(
      {
        installUrl: makeInstallUrl(origin, data.manifestTicket),
        expiresAt: data.expiresAt,
      },
      { headers },
    );
  } catch {
    return installationUnavailable();
  }
}

export async function serveAsset(
  request: NextRequest,
  scope: "manifest" | "download",
) {
  const head = request.method === "HEAD";
  const cfg = config();
  if (!cfg) return installationUnavailable(head);
  const params = request.nextUrl.searchParams;
  const ticket = params.get("ticket");
  if ([...params.keys()].length !== 1 || !isOpaqueToken(ticket))
    return denied(head);
  try {
    const range = request.headers.get("range") ?? undefined;
    if (scope === "manifest" && range)
      return new Response(null, { status: 416, headers });
    if (
      range &&
      (range.length > 100 || !/^bytes=(?:\d+-\d*|-\d+)$/.test(range))
    )
      return new Response(null, { status: 416, headers });
    const result = await gateway(cfg, {
      action: scope,
      ticket,
      method: request.method,
      range,
    });
    if (scope === "manifest") {
      if (!result.ok) return denied(head);
      const data = await result.json();
      const origin = storeRequestOrigin(request, cfg.origin) ?? cfg.origin;
      const manifest = buildInstallManifest(
        data,
        makePackageUrl(origin, data.downloadTicket),
        origin,
      );
      return new Response(head ? null : manifest, {
        headers: {
          ...headers,
          "Content-Type": "text/xml; charset=utf-8",
          "Content-Disposition": 'inline; filename="manifest.plist"',
        },
      });
    }
    if (result.status === 416)
      return new Response(null, { status: 416, headers });
    if (
      (range && !head ? result.status !== 206 : result.status !== 200) ||
      !result.headers
        .get("content-type")
        ?.startsWith("application/octet-stream") ||
      (!head && !result.body)
    ) {
      await result.body?.cancel();
      return denied(head);
    }
    const out = new Headers(headers);
    out.set("Content-Type", "application/octet-stream");
    out.set("Content-Disposition", 'attachment; filename="tapli-app.ipa"');
    for (const key of ["content-length", "content-range", "accept-ranges"]) {
      const value = result.headers.get(key);
      if (value !== null) out.set(key, value);
    }
    if (head) await result.body?.cancel();
    return new Response(head ? null : result.body, {
      status: result.status,
      headers: out,
    });
  } catch {
    return installationUnavailable(head);
  }
}

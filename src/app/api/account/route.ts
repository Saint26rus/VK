import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createBuyerAuthenticator } from "@/server/buyer-auth";
import { storePostOrigin } from "@/server/store-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const sessionCookie = "__Host-tapli-buyer";
const headers = { "Cache-Control": "private, no-store" };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers });
}

function config() {
  const url = process.env.TAPLI_SUPABASE_URL;
  const key = process.env.TAPLI_SUPABASE_PUBLISHABLE_KEY;
  const origin = process.env.TAPLI_PUBLIC_ORIGIN;
  if (process.env.TAPLI_AUTH_ENABLED !== "true" || !url || !key || !origin)
    return null;
  try {
    const project = new URL(url);
    const site = new URL(origin);
    if (
      project.protocol !== "https:" ||
      project.origin !== url ||
      site.protocol !== "https:" ||
      site.origin !== origin ||
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)
    )
      return null;
    const signupEnabled = process.env.TAPLI_SIGNUP_ENABLED === "true";
    const pilotUserId = process.env.TAPLI_AUTH_PILOT_USER_ID || "";
    if (
      !signupEnabled &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        pilotUserId,
      )
    )
      return null;
    const trialEnabled = process.env.TAPLI_TRIAL_ENABLED === "true";
    const pilotEnabled = process.env.TAPLI_TEST_DOWNLOAD_ENABLED === "true";
    return {
      url,
      key,
      origin,
      signupEnabled,
      pilotUserId,
      trialEnabled,
      pilotEnabled,
    };
  } catch {
    return null;
  }
}

type Config = NonNullable<ReturnType<typeof config>>;

async function upstream(
  cfg: Config,
  path: string,
  token?: string,
  body?: unknown,
  prefer?: string,
) {
  return fetch(new URL(path, cfg.url), {
    method: body === undefined ? "GET" : "POST",
    headers: {
      apikey: cfg.key,
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(prefer ? { Prefer: prefer } : {}),
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
}

async function identity(cfg: Config, token: string) {
  const authenticate = createBuyerAuthenticator({
    projectUrl: cfg.url,
    publishableKey: cfg.key,
  });
  const userId = await authenticate(
    new Request(cfg.origin, {
      headers: { authorization: "Bearer " + token },
    }),
  );
  if (!userId) return null;
  if (!cfg.signupEnabled && userId !== cfg.pilotUserId) return null;
  return userId;
}

async function trialGateway(
  cfg: Config,
  token: string,
  action: "catalog" | "claim" | "download" | "pilot_status" | "pilot_download",
  body?: unknown,
  itemId?: string,
  method?: string,
  range?: string,
) {
  const url = new URL("/functions/v1/tapli-trial", cfg.url);
  url.searchParams.set("action", action);
  if (itemId) url.searchParams.set("item", itemId);
  return fetch(url, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: {
      apikey: cfg.key,
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      ...(range ? { Range: range } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    redirect: "error",
  });
}

async function downloadTrial(request: NextRequest, cfg: Config, token: string) {
  const itemId = request.nextUrl.searchParams.get("download") ?? "";
  if (!cfg.trialEnabled || !/^[0-9a-f-]{36}$/i.test(itemId))
    return json({ code: "DOWNLOAD_UNAVAILABLE" }, 404);
  if (!(await identity(cfg, token)))
    return json({ code: "SIGN_IN_REQUIRED" }, 401);
  const result = await trialGateway(
    cfg,
    token,
    "download",
    undefined,
    itemId,
    request.method,
    request.headers.get("range") ?? undefined,
  );
  if (result.status === 416)
    return new Response(null, { status: 416, headers });
  if (![200, 206].includes(result.status))
    return json({ code: "DOWNLOAD_UNAVAILABLE" }, 404);
  const out = new Headers(headers);
  out.set("Content-Type", "application/octet-stream");
  out.set("Content-Disposition", 'attachment; filename="tapli-app.ipa"');
  out.set("Referrer-Policy", "no-referrer");
  out.set("X-Content-Type-Options", "nosniff");
  for (const key of ["content-length", "content-range", "accept-ranges"]) {
    const value = result.headers.get(key);
    if (value !== null) out.set(key, value);
  }
  return new Response(request.method === "HEAD" ? null : result.body, {
    status: result.status,
    headers: out,
  });
}

export async function HEAD(request: NextRequest) {
  const cfg = config();
  const token = request.cookies.get(sessionCookie)?.value;
  if (!cfg || !token) return new Response(null, { status: 404, headers });
  try {
    const result = await downloadTrial(request, cfg, token);
    return new Response(null, {
      status: result.status,
      headers: result.headers,
    });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}

function clearSession(response: NextResponse) {
  response.cookies.set(sessionCookie, "", {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}

export async function GET(request: NextRequest) {
  const cfg = config();
  if (!cfg) return json({ code: "AUTH_DISABLED" }, 503);
  const token = request.cookies.get(sessionCookie)?.value;
  if (!token)
    return json(
      { code: "SIGN_IN_REQUIRED", signupEnabled: cfg.signupEnabled },
      401,
    );
  try {
    const userId = await identity(cfg, token);
    if (!userId)
      return clearSession(
        json(
          { code: "SIGN_IN_REQUIRED", signupEnabled: cfg.signupEnabled },
          401,
        ),
      );
    if (request.nextUrl.searchParams.has("test_download")) {
      if (
        !cfg.pilotEnabled ||
        request.nextUrl.searchParams.get("test_download") !== "1" ||
        request.nextUrl.searchParams.has("download")
      )
        return json({ code: "PILOT_UNAVAILABLE" }, 404);
      if (request.headers.has("range"))
        return new Response(null, { status: 416, headers });
      const result = await trialGateway(cfg, token, "pilot_download");
      // Gateways may omit Content-Length or use chunked transfer encoding.
      // Verify the actual bounded body and its expected digest instead.
      if (
        result.status !== 200 ||
        !result.headers.get("content-type")?.startsWith("text/plain") ||
        !result.body
      ) {
        await result.body?.cancel();
        return json({ code: "PILOT_UNAVAILABLE" }, 404);
      }
      const reader = result.body.getReader();
      const bytes = new Uint8Array(85);
      let offset = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (offset + value.length > bytes.length) {
            await reader.cancel();
            return json({ code: "PILOT_UNAVAILABLE" }, 503);
          }
          bytes.set(value, offset);
          offset += value.length;
        }
      } finally {
        reader.releaseLock();
      }
      if (
        offset !== bytes.length ||
        createHash("sha256").update(bytes).digest("hex") !==
          "a5534d7957b9e27384f76d609fb0dca645f2907766c24bec04209d6990682b66"
      )
        return json({ code: "PILOT_UNAVAILABLE" }, 503);
      return new Response(bytes, {
        headers: {
          ...headers,
          "Content-Type": "text/plain; charset=utf-8",
          "Content-Disposition": 'attachment; filename="tapli-test.txt"',
          "Content-Length": "85",
          "Referrer-Policy": "no-referrer",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    if (request.nextUrl.searchParams.has("download"))
      return await downloadTrial(request, cfg, token);
    const [profile, orders, trial, paidHistory] = await Promise.all([
      upstream(cfg, "/rest/v1/profiles?select=display_name", token),
      upstream(
        cfg,
        "/rest/v1/orders?select=id,kind,status,created_at,total_minor,currency,order_items!order_items_order_id_order_kind_fkey(id,app_name,fulfillment_status,installation_access(status,expires_at))&order=created_at.desc&limit=100",
        token,
      ),
      upstream(
        cfg,
        "/rest/v1/trial_claims?select=claimed_at,order_item_id,app_id",
        token,
      ),
      upstream(
        cfg,
        "/rest/v1/orders?select=id&paid_at=not.is.null&limit=1",
        token,
      ),
    ]);
    if (![profile, orders, trial, paidHistory].every((r) => r.ok))
      return json({ code: "ACCOUNT_UNAVAILABLE" }, 503);
    const claims = await trial.json();
    const purchases = await paidHistory.json();
    if (!Array.isArray(claims) || !Array.isArray(purchases))
      return json({ code: "ACCOUNT_UNAVAILABLE" }, 503);
    const trialEligible = claims.length === 0 && purchases.length === 0;
    let trialApps: { app_id: string; name: string; terms_version: string }[] =
      [];
    if (cfg.trialEnabled && trialEligible) {
      try {
        const result = await trialGateway(cfg, token, "catalog");
        if (result.ok) {
          const data = await result.json();
          if (Array.isArray(data.apps)) trialApps = data.apps;
        }
      } catch {
        // Do not block the rest of the account when trial service is unavailable.
      }
    }
    let pilotDownload = false;
    if (cfg.pilotEnabled) {
      try {
        const result = await trialGateway(cfg, token, "pilot_status");
        if (result.ok) pilotDownload = (await result.json()).enabled === true;
      } catch {
        // Fail closed; the account remains usable.
      }
    }
    let ownerPilotStatus: string | null = null;
    if (
      process.env.TAPLI_OWNER_OTA_ENABLED === "true" &&
      process.env.TAPLI_OTA_ENABLED !== "true" &&
      !cfg.trialEnabled
    ) {
      ownerPilotStatus = "CHECK_FAILED";
      try {
        const response = await upstream(
          cfg,
          "/functions/v1/tapli-owner-install",
          token,
          { action: "status", appId: "rutube" },
        );
        const data = await response.json();
        if (response.ok && data.enabled === true) {
          ownerPilotStatus = "READY";
        } else if (
          [
            "SIGN_IN_REQUIRED",
            "GRANT_UNAVAILABLE",
            "GRANT_CHECK_FAILED",
            "DRIVE_UNAVAILABLE",
            "INSTALLATION_NOT_CONFIGURED",
          ].includes(data.code)
        ) {
          ownerPilotStatus = data.code;
        }
      } catch {
        // Keep the account accessible if the diagnostic is unavailable.
      }
    }
    return json({
      ownerPilotStatus,
      pilotDownload,
      otaEnabled: cfg.trialEnabled && process.env.TAPLI_OTA_ENABLED === "true",
      paidOtaEnabled:
        process.env.TAPLI_OWNER_OTA_ENABLED !== "true" &&
        process.env.TAPLI_OTA_ENABLED === "true",
      trialEnabled: cfg.trialEnabled,
      trialEligible,
      trialApps,
      profile: await profile.json(),
      orders: await orders.json(),
      trial: claims,
    });
  } catch {
    return json({ code: "ACCOUNT_UNAVAILABLE" }, 503);
  }
}

export async function POST(request: NextRequest) {
  const cfg = config();
  if (!cfg) return json({ code: "AUTH_DISABLED" }, 503);
  const origin = storePostOrigin(request, cfg.origin);
  if (
    !origin ||
    !request.headers.get("content-type")?.startsWith("application/json")
  )
    return json({ code: "FORBIDDEN" }, 403);

  try {
    const raw = await request.text();
    if (raw.length > 4096) return json({ code: "INVALID_INPUT" }, 400);
    const input = JSON.parse(raw);
    if (input?.action === "logout") {
      const token = request.cookies.get(sessionCookie)?.value;
      if (token) {
        try {
          await upstream(cfg, "/auth/v1/logout?scope=local", token, {});
        } catch {
          // Local cookie is removed even if provider is unreachable.
        }
      }
      return clearSession(json({ ok: true }));
    }

    if (input?.action === "claim_trial") {
      const token = request.cookies.get(sessionCookie)?.value;
      if (!cfg.trialEnabled) return json({ code: "TRIAL_UNAVAILABLE" }, 503);
      if (!token || !(await identity(cfg, token)))
        return json({ code: "SIGN_IN_REQUIRED" }, 401);
      const result = await trialGateway(cfg, token, "claim", {
        appId: input.appId,
        termsVersion: input.termsVersion,
        accepted: input.accepted,
      });
      if (!result.ok) {
        const data = await result.json().catch(() => ({}));
        return json(
          {
            code:
              data.code === "TRIAL_ALREADY_CLAIMED"
                ? "TRIAL_ALREADY_CLAIMED"
                : "TRIAL_UNAVAILABLE",
          },
          409,
        );
      }
      return json({ ok: true });
    }

    const email = input?.email;
    const password = input?.password;
    if (
      !["signup", "login"].includes(input?.action) ||
      typeof email !== "string" ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof password !== "string" ||
      password.length < 8 ||
      password.length > 128
    )
      return json({ code: "INVALID_INPUT" }, 400);

    if (input.action === "signup") {
      if (!cfg.signupEnabled) return json({ code: "SIGNUP_CLOSED" }, 403);
      // PKCE prevents a session token from being returned in the URL fragment.
      // Confirmation is followed by a fresh password login, not code exchange.
      const challenge = createHash("sha256")
        .update(randomBytes(32).toString("base64url"))
        .digest("base64url");
      const redirect = encodeURIComponent(origin + "/account");
      const result = await upstream(
        cfg,
        "/auth/v1/signup?redirect_to=" + redirect,
        undefined,
        {
          email,
          password,
          code_challenge: challenge,
          code_challenge_method: "s256",
        },
      );
      if (result.status === 429) return json({ code: "RATE_LIMITED" }, 429);
      if (!result.ok) return json({ code: "SIGNUP_FAILED" }, 400);
      return json({ code: "CHECK_EMAIL" });
    }

    const result = await upstream(
      cfg,
      "/auth/v1/token?grant_type=password",
      undefined,
      { email, password },
    );
    if (result.status === 429) return json({ code: "RATE_LIMITED" }, 429);
    if (!result.ok) return json({ code: "LOGIN_FAILED" }, 401);
    const session = await result.json();
    const token = session.access_token;
    if (
      typeof token !== "string" ||
      token.length > 3500 ||
      !Number.isFinite(session.expires_in) ||
      session.expires_in <= 0 ||
      !session.user?.email_confirmed_at
    )
      return json({ code: "LOGIN_FAILED" }, 401);
    const userId = await identity(cfg, token);
    if (!userId) return json({ code: "LOGIN_FAILED" }, 401);
    const profile = await upstream(
      cfg,
      "/rest/v1/profiles?on_conflict=user_id",
      token,
      { user_id: userId },
      "resolution=ignore-duplicates,return=minimal",
    );
    if (!profile.ok) return json({ code: "ACCOUNT_UNAVAILABLE" }, 503);

    const response = json({ ok: true });
    response.cookies.set(sessionCookie, token, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: Math.min(Math.floor(session.expires_in), 3600),
    });
    return response;
  } catch {
    return json({ code: "ACCOUNT_UNAVAILABLE" }, 503);
  }
}

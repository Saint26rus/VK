import { createDriveReader, readDriveConfig, type DriveSource } from "./drive.ts";
import { readVerifiedPackage } from "./verified-package.ts";
import { checkedPackageResponse, parsePackageRange } from "./checked-package-response.ts";

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
};
const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers });
const denied = () => json({ code: "INSTALLATION_UNAVAILABLE" }, 404);
// Fixed event names only: never record tickets, URLs, credentials or user identifiers.
function note(event: string) { console.log("OWNER_OTA:" + event); }
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const enc = new TextEncoder();
const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
function ticket(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(value);
}
async function hash(value: string, scope: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",
    enc.encode("tapli-owner-install:" + scope + ":" + value))), b => b.toString(16).padStart(2, "0")).join("");
}
async function packageTicket(manifest: string) {
  return encode(new Uint8Array(await crypto.subtle.digest("SHA-256",
    enc.encode("tapli-owner-package-v1:" + manifest))));
}
let reader: ReturnType<typeof createDriveReader> | undefined;
Deno.serve(async (req) => {
  const base = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!base || !anon || !service)
    return json({ code: "INSTALLATION_NOT_CONFIGURED" }, 503);
  if (req.method !== "POST" || !req.headers.get("content-type")?.startsWith("application/json"))
    return denied();
  try {
    const raw = await req.text();
    if (raw.length > 2048) return denied();
    const input = JSON.parse(raw);
    const rpc = (name: string, args: Record<string, unknown>) =>
      fetch(base + "/rest/v1/rpc/" + name, {
        method: "POST", headers: { apikey: service, Authorization: "Bearer " + service,
          "Content-Type": "application/json" }, body: JSON.stringify(args),
        redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
      });
    if (input.action === "create" || input.action === "status") {
      const authorization = req.headers.get("authorization") || "";
      if (authorization.length > 8192 || !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(authorization) ||
          typeof input.appId !== "string" || !/^[a-z0-9-]{1,80}$/.test(input.appId)) return denied();
      const auth = await fetch(base + "/auth/v1/user", {
        headers: { apikey: anon, Authorization: authorization },
        redirect: "error", signal: AbortSignal.timeout(5000),
      });
      if (!auth.ok) return input.action === "status" ? json({ code: "SIGN_IN_REQUIRED" }, 401) : denied();
      const user = await auth.json();
      if (user.role !== "authenticated" || user.is_anonymous !== false ||
          typeof user.id !== "string" || !uuid.test(user.id) || !user.email_confirmed_at) return input.action === "status" ? json({ code: "SIGN_IN_REQUIRED" }, 401) : denied();
      const sourceResult = await rpc("tapli_owner_ota_app_source", { p_user_id: user.id, p_slug: input.appId });
      if (!sourceResult.ok) return input.action === "status" ? json({ code: "GRANT_CHECK_FAILED" }, 503) : denied();
      const sources = await sourceResult.json();
      if (!Array.isArray(sources) || sources.length !== 1) return input.action === "status" ? json({ code: "GRANT_UNAVAILABLE" }, 404) : denied();
      try {
        reader ??= createDriveReader(readDriveConfig(name => Deno.env.get(name)));
        if (!reader.valid(sources[0]) || !(await reader.available(sources[0])))
          return input.action === "status" ? json({ code: "DRIVE_UNAVAILABLE" }, 503) : denied();
      } catch {
        return input.action === "status" ? json({ code: "DRIVE_UNAVAILABLE" }, 503) : denied();
      }
      if (input.action === "status") return json({ enabled: true });
      const manifest = encode(crypto.getRandomValues(new Uint8Array(32)));
      const download = await packageTicket(manifest);
      const r = await rpc("tapli_owner_ota_app_create", { p_user_id: user.id, p_slug: input.appId,
        p_manifest_hash: await hash(manifest, "manifest"), p_download_hash: await hash(download, "download") });
      if (!r.ok) return denied();
      const rows = await r.json();
      if (!Array.isArray(rows) || rows.length !== 1 || !Number.isFinite(Date.parse(rows[0].expires_at))) return denied();
      note("SESSION_CREATED");
      return json({ manifestTicket: manifest, expiresAt: rows[0].expires_at });
    }
    const scope = input.action;
    if ((scope !== "manifest" && scope !== "download") || !ticket(input.ticket)) return denied();
    const r = await rpc("tapli_owner_ota_app_resolve", { p_scope: scope, p_token_hash: await hash(input.ticket, scope) });
    if (!r.ok) { note("ASSET_RESOLVE_FAILED"); return denied(); }
    const rows = await r.json();
    if (!Array.isArray(rows) || rows.length !== 1) { note("ASSET_NOT_AUTHORIZED"); return denied(); }
    reader ??= createDriveReader(readDriveConfig(name => Deno.env.get(name)));
    const source: DriveSource = rows[0];
    if (!reader.valid(source)) { note("SOURCE_INVALID"); return denied(); }
    if (scope === "manifest") {
      if (!(await reader.available(source))) { note("MANIFEST_SOURCE_UNAVAILABLE"); return denied(); }
      note("MANIFEST_READY");
      return json({ bundleIdentifier: rows[0].bundle_identifier, bundleVersion: rows[0].bundle_version,
        title: rows[0].title, downloadTicket: await packageTicket(input.ticket) });
    }
    if (input.method !== "GET" && input.method !== "HEAD") { note("PACKAGE_METHOD_INVALID"); return denied(); }
    note(input.method === "HEAD" ? "PACKAGE_HEAD" : input.range === undefined ? "PACKAGE_GET_FULL" : "PACKAGE_GET_RANGE");
    const range = input.range;
    if (range !== undefined && (typeof range !== "string" || range.length > 100 ||
        !/^bytes=(?:\d+-\d*|-\d+)$/.test(range))) { note("PACKAGE_RANGE_INVALID"); return new Response(null, {status:416,headers}); }
    if (input.method === "HEAD") {
      if (!(await reader.available(source))) { note("PACKAGE_HEAD_SOURCE_UNAVAILABLE"); return denied(); }
      note("PACKAGE_HEAD_READY");
      return new Response(null, {status:200, headers:{...headers,"Content-Type":"application/octet-stream",
        "Content-Length":String(source.byte_size),"Accept-Ranges":"bytes"}});
    }
    // Only the newly approved per-app path uses the bounded streaming transport.
    // Preserve the previously exercised RUTUBE full-file hash verification.
    const approvedPath = rows[0].slug !== "rutube";
    if (approvedPath && range !== undefined && !parsePackageRange(range, source.byte_size))
      return new Response(null, {status:416,headers});
    const storage = await reader.open(source, range);
    if (!storage) { note("PACKAGE_REVISION_UNAVAILABLE"); return denied(); }
    if (storage.status === 416) {
      note("PACKAGE_RANGE_UNSATISFIABLE");
      await storage.body?.cancel();
      return new Response(null,{status:416,headers});
    }
    if (approvedPath) {
      const expected = range === undefined
        ? {start: 0, end: source.byte_size - 1}
        : parsePackageRange(range, source.byte_size);
      const length = expected ? expected.end - expected.start + 1 : 0;
      const upstreamLength = storage.headers.get("content-length");
      const encoding = storage.headers.get("content-encoding");
      const rangeHeader = storage.headers.get("content-range");
      const rangeMatches = range === undefined ? rangeHeader === null
        : !!expected && rangeHeader === `bytes ${expected.start}-${expected.end}/${source.byte_size}`;
      const diagnostic = [
        storage.body ? "BODY_PRESENT" : "BODY_MISSING",
        storage.status === (range === undefined ? 200 : 206) ? "STATUS_MATCH" : "STATUS_MISMATCH_" + storage.status,
        upstreamLength === null ? "LENGTH_MISSING" : upstreamLength === String(length) ? "LENGTH_MATCH" : "LENGTH_MISMATCH",
        encoding === null || encoding === "identity" ? "ENCODING_OK" : "ENCODING_MISMATCH",
        rangeMatches ? "RANGE_MATCH" : "RANGE_MISMATCH"
      ].join(":");
      const response = await checkedPackageResponse(storage,source.byte_size,range,headers);
      if (!response) note("PACKAGE_STREAM_REJECTED:" + diagnostic);
      else note("PACKAGE_STREAM_ACCEPTED");
      return response ?? denied();
    }
    if (!range) {
      note("PACKAGE_FULL_VERIFY_START");
      const verified = await readVerifiedPackage(storage, source.byte_size, source.content_sha256);
      if (!verified.ok) { note(verified.reason); return denied(); }
      // A replacement session, expiry or revocation during buffering must
      // still prevent release of the completed body.
      const current = await rpc("tapli_owner_ota_app_resolve", {
        p_scope: "download", p_token_hash: await hash(input.ticket, "download")
      });
      if (!current.ok) { note("ASSET_RESOLVE_FAILED"); return denied(); }
      const fresh = await current.json();
      if (!Array.isArray(fresh) || fresh.length !== 1 ||
          fresh[0].file_id !== source.file_id || fresh[0].revision_id !== source.revision_id ||
          fresh[0].byte_size !== source.byte_size || fresh[0].content_sha256 !== source.content_sha256) {
        note("ASSET_NOT_AUTHORIZED"); return denied();
      }
      note("PACKAGE_FULL_HASH_VERIFIED");
      return new Response(verified.bytes, {status:200, headers:{
        ...headers, "Content-Type":"application/octet-stream",
        "Content-Length":String(source.byte_size), "Accept-Ranges":"bytes"
      }});
    }
    if (!storage.body || storage.status !== 206) {
      note(!storage.body ? "PACKAGE_BODY_MISSING" : "PACKAGE_UPSTREAM_STATUS_MISMATCH_" + storage.status);
      await storage.body?.cancel();
      return denied();
    }
    note("PACKAGE_RANGE_STREAM_START");
    const out = new Headers(headers);
    out.set("Content-Type","application/octet-stream");
    for (const k of ["content-length","content-range","accept-ranges"]) {
      const v = storage.headers.get(k);
      if (v !== null) out.set(k,v);
    }
    return new Response(storage.body,{status:storage.status,headers:out});
  } catch {
    note("REQUEST_EXCEPTION");
    return json({ code:"INSTALLATION_UNAVAILABLE" },503);
  }
});

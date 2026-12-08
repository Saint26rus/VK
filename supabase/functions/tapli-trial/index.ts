export {};
declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
};

// Authenticated browser download only. No signing bypass or installer manifest.
const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers });
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  const base = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!base || !anon || !service) return json({ code: "TRIAL_UNAVAILABLE" }, 503);
  const authorization = req.headers.get("authorization") || "";
  if (authorization.length > 8192 || !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(authorization))
    return json({ code: "SIGN_IN_REQUIRED" }, 401);
  try {
    const auth = await fetch(base + "/auth/v1/user", {
      headers: { apikey: anon, Authorization: authorization },
      redirect: "error", signal: AbortSignal.timeout(5000),
    });
    if (!auth.ok) return json({ code: "SIGN_IN_REQUIRED" }, 401);
    const user = await auth.json();
    if (user.role !== "authenticated" || user.is_anonymous !== false ||
        typeof user.id !== "string" || !uuid.test(user.id) || !user.email_confirmed_at)
      return json({ code: "SIGN_IN_REQUIRED" }, 401);
    const privileged = { apikey: service, Authorization: "Bearer " + service };
    const rpc = (name: string, args: Record<string, unknown>) =>
      fetch(base + "/rest/v1/rpc/" + name, {
        method: "POST",
        headers: { ...privileged, "Content-Type": "application/json" },
        body: JSON.stringify({ ...args, p_user_id: user.id }),
        redirect: "error", signal: AbortSignal.timeout(8000),
      });
    const u = new URL(req.url);
    const action = u.searchParams.get("action");
    if (action === "catalog" && req.method === "GET") {
      const r = await rpc("tapli_trial_catalog", {});
      if (!r.ok) return json({ code: "TRIAL_UNAVAILABLE" }, 503);
      return json({ apps: await r.json() });
    }
    if (action === "claim" && req.method === "POST") {
      if (!req.headers.get("content-type")?.startsWith("application/json") ||
          Number(req.headers.get("content-length") || 0) > 2048)
        return json({ code: "INVALID_INPUT" }, 400);
      const raw = await req.text();
      if (raw.length > 2048) return json({ code: "INVALID_INPUT" }, 400);
      const input = JSON.parse(raw);
      if (typeof input.appId !== "string" || !uuid.test(input.appId) ||
          typeof input.termsVersion !== "string" || input.termsVersion.length > 160 ||
          input.accepted !== true)
        return json({ code: "INVALID_INPUT" }, 400);
      const r = await rpc("tapli_claim_trial", {
        p_app_id: input.appId, p_terms_version: input.termsVersion,
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        if (err.message === "TRIAL_ALREADY_CLAIMED")
          return json({ code: "TRIAL_ALREADY_CLAIMED" }, 409);
        return json({ code: "TRIAL_UNAVAILABLE" }, 409);
      }
      const itemId = await r.json();
      if (typeof itemId !== "string" || !uuid.test(itemId))
        return json({ code: "TRIAL_UNAVAILABLE" }, 503);
      return json({ itemId });
    }
    if (action === "download" && (req.method === "GET" || req.method === "HEAD")) {
      const itemId = u.searchParams.get("item") || "";
      if (!uuid.test(itemId)) return json({ code: "DOWNLOAD_UNAVAILABLE" }, 404);
      const r = await rpc("tapli_trial_file", { p_order_item_id: itemId });
      if (!r.ok) return json({ code: "DOWNLOAD_UNAVAILABLE" }, 404);
      const rows = await r.json();
      if (!Array.isArray(rows) || rows.length !== 1)
        return json({ code: "DOWNLOAD_UNAVAILABLE" }, 404);
      const file = rows[0];
      if (typeof file.storage_bucket !== "string" || !/^[A-Za-z0-9_-]+$/.test(file.storage_bucket) ||
          typeof file.object_key !== "string" ||
          !file.object_key.split("/").every((s: string) => s && s !== "." && s !== "..") ||
          !Number.isSafeInteger(file.byte_size) || file.byte_size <= 0)
        return json({ code: "DOWNLOAD_UNAVAILABLE" }, 404);
      const path = [file.storage_bucket, ...file.object_key.split("/")].map(encodeURIComponent).join("/");
      const range = req.headers.get("range");
      if (range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range))
        return new Response(null, { status: 416, headers });
      // Reauthorization occurs on every HEAD, GET, and Range request.
      const storage = await fetch(base + "/storage/v1/object/authenticated/" + path, {
        method: req.method,
        headers: { ...privileged, ...(range ? { Range: range } : {}) },
        redirect: "error",
      });
      if (storage.status === 416) {
        await storage.body?.cancel();
        return new Response(null, { status: 416, headers });
      }
      if (![200, 206].includes(storage.status))
        return json({ code: "DOWNLOAD_UNAVAILABLE" }, 404);
      const out = new Headers(headers);
      out.set("Content-Type", "application/octet-stream");
      out.set("Content-Disposition", 'attachment; filename="tapli-app.ipa"');
      for (const k of ["content-length", "content-range", "accept-ranges"]) {
        const v = storage.headers.get(k);
        if (v !== null) out.set(k, v);
      }
      return new Response(req.method === "HEAD" ? null : storage.body, {
        status: storage.status, headers: out,
      });
    }
    return json({ code: "METHOD_NOT_ALLOWED" }, 405);
  } catch {
    return json({ code: "TRIAL_UNAVAILABLE" }, 503);
  }
});

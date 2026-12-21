import { createHash, randomBytes } from "node:crypto";
import { storePostOrigin } from "./store-origin.ts";

type RecoveryConfig = {
  projectUrl: string;
  publishableKey: string;
  origin: string;
  signupEnabled: boolean;
  pilotUserId?: string;
  fetcher?: typeof fetch;
  now?: () => number;
};

const verifierCookie = "__Host-tapli-recovery-verifier";
const resetCookie = "__Host-tapli-recovery";
const lifetimeMs = 15 * 60_000;
const maxPending = 128;
const privateHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};

class RecoveryError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status: number) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

function opaque(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9_-]{43}$/.test(value) &&
    Buffer.from(value, "base64url").toString("base64url") === value
  );
}

function cookie(request: Request, name: string) {
  const entries = (request.headers.get("cookie") || "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith(name + "="));
  // Ambiguous duplicate cookies must not select an arbitrary credential.
  return entries.length === 1 ? entries[0].slice(name.length + 1) : "";
}

function setCookie(name: string, value: string, seconds = 0) {
  return `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;
}

function json(data: unknown, status = 200, cookies: string[] = []) {
  const headers = new Headers(privateHeaders);
  headers.set("Content-Type", "application/json");
  for (const value of cookies) headers.append("Set-Cookie", value);
  return new Response(JSON.stringify(data), { status, headers });
}

async function boundedJson(request: Request) {
  if (!request.body) throw new RecoveryError("INVALID_INPUT", 400);
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 4096) {
        await reader.cancel();
        throw new RecoveryError("INVALID_INPUT", 400);
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof RecoveryError) throw error;
    throw new RecoveryError("INVALID_INPUT", 400);
  } finally {
    reader.releaseLock();
  }
}

export function createAccountRecovery(config: RecoveryConfig) {
  const project = new URL(config.projectUrl);
  const site = new URL(config.origin);
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (
    project.protocol !== "https:" ||
    project.origin !== config.projectUrl ||
    site.protocol !== "https:" ||
    site.origin !== config.origin ||
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(config.publishableKey) ||
    (!config.signupEnabled && !uuid.test(config.pilotUserId || ""))
  )
    throw new Error("Invalid account recovery configuration");

  const fetcher = config.fetcher ?? fetch;
  const now = config.now ?? Date.now;
  // Keep the provider access token on the server. The browser only gets a
  // short-lived, opaque, one-use handle, never an access/refresh token.
  const pending = new Map<string, { token: string; expiresAt: number }>();
  let exchanges = 0;

  function prune() {
    for (const [key, value] of pending)
      if (value.expiresAt <= now()) pending.delete(key);
  }

  async function provider(
    path: string,
    method: "GET" | "POST" | "PUT",
    body?: unknown,
    token?: string,
  ) {
    return fetcher(new URL(path, project), {
      method,
      headers: {
        apikey: config.publishableKey,
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
  }

  async function verifiedUser(token: string, expectedId?: string) {
    const result = await provider("/auth/v1/user", "GET", undefined, token);
    if (!result.ok) return false;
    const user = await result.json();
    return (
      typeof user?.id === "string" &&
      uuid.test(user.id) &&
      (!expectedId || user.id === expectedId) &&
      user.role === "authenticated" &&
      user.is_anonymous === false &&
      typeof user.email_confirmed_at === "string" &&
      !!user.email_confirmed_at &&
      (config.signupEnabled || user.id === config.pilotUserId)
    );
  }

  function clearCookies() {
    return [setCookie(verifierCookie, ""), setCookie(resetCookie, "")];
  }

  async function post(request: Request): Promise<Response> {
    const origin = storePostOrigin(request, config.origin);
    if (
      !origin ||
      !request.headers.get("content-type")?.startsWith("application/json")
    )
      return json({ code: "FORBIDDEN" }, 403);
    let action: unknown;
    try {
      const input = await boundedJson(request);
      action = input?.action;
      prune();

      if (action === "cancel") {
        pending.delete(cookie(request, resetCookie));
        return json({ ok: true }, 200, clearCookies());
      }

      if (action === "recover") {
        const email = input?.email;
        if (
          typeof email !== "string" ||
          email.length > 254 ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        )
          throw new RecoveryError("INVALID_EMAIL", 400);
        const verifier = randomBytes(32).toString("base64url");
        const challenge = createHash("sha256")
          .update(verifier)
          .digest("base64url");
        // Reuse the same exact, existing account callback as email confirmation.
        const redirect = encodeURIComponent(origin + "/account");
        const result = await provider(
          "/auth/v1/recover?redirect_to=" + redirect,
          "POST",
          { email, code_challenge: challenge, code_challenge_method: "s256" },
        );
        if (result.status === 429) throw new RecoveryError("RATE_LIMITED", 429);
        if (!result.ok) throw new RecoveryError("RECOVERY_UNAVAILABLE", 503);
        pending.delete(cookie(request, resetCookie));
        return json({ code: "RECOVERY_EMAIL_SENT" }, 200, [
          setCookie(verifierCookie, verifier, lifetimeMs / 1000),
          setCookie(resetCookie, ""),
        ]);
      }

      if (action === "exchange") {
        const verifier = cookie(request, verifierCookie);
        if (!opaque(verifier)) throw new RecoveryError("NO_RECOVERY_FLOW", 400);
        const code = input?.code;
        if (typeof code !== "string" || !/^[A-Za-z0-9._-]{16,512}$/.test(code))
          throw new RecoveryError("RECOVERY_EXPIRED", 400);
        if (pending.size + exchanges >= maxPending)
          throw new RecoveryError("RECOVERY_UNAVAILABLE", 503);
        exchanges++;
        try {
          const result = await provider(
            "/auth/v1/token?grant_type=pkce",
            "POST",
            { auth_code: code, code_verifier: verifier },
          );
          if (result.status === 429)
            throw new RecoveryError("RATE_LIMITED", 429);
          if (!result.ok) throw new RecoveryError("RECOVERY_EXPIRED", 400);
          const session = await result.json();
          const token = session?.access_token;
          if (
            typeof token !== "string" ||
            token.length > 3500 ||
            !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token) ||
            !Number.isFinite(session.expires_in) ||
            session.expires_in < 1 ||
            !uuid.test(session.user?.id || "") ||
            !session.user?.email_confirmed_at ||
            !(await verifiedUser(token, session.user?.id))
          )
            throw new RecoveryError("RECOVERY_EXPIRED", 400);
          prune();
          const seconds = Math.min(
            Math.floor(session.expires_in),
            lifetimeMs / 1000,
          );
          const id = randomBytes(32).toString("base64url");
          pending.delete(cookie(request, resetCookie));
          pending.set(id, { token, expiresAt: now() + seconds * 1000 });
          return json({ ready: true }, 200, [
            setCookie(verifierCookie, ""),
            setCookie(resetCookie, id, seconds),
          ]);
        } finally {
          exchanges--;
        }
      }

      if (action === "reset_password") {
        const password = input?.password;
        if (
          typeof password !== "string" ||
          password.length < 8 ||
          password.length > 128
        )
          throw new RecoveryError("INVALID_PASSWORD", 400);
        const id = cookie(request, resetCookie);
        const state = opaque(id) ? pending.get(id) : undefined;
        if (!state) throw new RecoveryError("RECOVERY_EXPIRED", 400);
        // Consume before any await: concurrent requests cannot reuse the handle.
        pending.delete(id);
        if (!(await verifiedUser(state.token)) || state.expiresAt <= now())
          throw new RecoveryError("RECOVERY_EXPIRED", 400);
        const result = await provider(
          "/auth/v1/user",
          "PUT",
          { password },
          state.token,
        );
        if (!result.ok) {
          // A definitive provider rejection did not change the password. Permit
          // correction; a timeout/network failure instead requires a new email.
          if (
            result.status >= 400 &&
            result.status < 500 &&
            state.expiresAt > now()
          )
            pending.set(id, state);
          throw new RecoveryError(
            result.status === 429 ? "RATE_LIMITED" : "PASSWORD_REJECTED",
            result.status === 429 ? 429 : 400,
          );
        }
        try {
          await provider(
            "/auth/v1/logout?scope=global",
            "POST",
            {},
            state.token,
          );
        } catch {
          // The password has changed. Local credentials are always removed.
        }
        return json({ code: "PASSWORD_UPDATED" }, 200, [
          ...clearCookies(),
          setCookie("__Host-tapli-buyer", ""),
        ]);
      }

      throw new RecoveryError("INVALID_INPUT", 400);
    } catch (error) {
      const code =
        error instanceof RecoveryError ? error.code : "RECOVERY_UNAVAILABLE";
      const status = error instanceof RecoveryError ? error.status : 503;
      const clear = action === "exchange" && code !== "NO_RECOVERY_FLOW";
      return json({ code }, status, clear ? clearCookies() : []);
    }
  }

  function get(request: Request) {
    prune();
    const id = cookie(request, resetCookie);
    const state = opaque(id) ? pending.get(id) : undefined;
    return json(
      { ready: !!state, enabled: true },
      200,
      !state && id ? [setCookie(resetCookie, "")] : [],
    );
  }

  return { get, post };
}

export type AccountRecovery = ReturnType<typeof createAccountRecovery>;

export function disabledRecovery() {
  return json({ code: "AUTH_DISABLED", enabled: false, ready: false }, 503);
}

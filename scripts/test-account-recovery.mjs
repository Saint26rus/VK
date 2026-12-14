import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { createAccountRecovery } from "../src/server/account-recovery.ts";

const origin = "https://tapli.example";
const userId = "00000000-0000-4000-8000-000000000001";
const token = "fixture.recovery.signature";
const code = "fixture-provider-single-use-code";
const confirmed = {
  id: userId,
  role: "authenticated",
  is_anonymous: false,
  email_confirmed_at: "2026-12-12T00:00:00Z",
};
const cookiePair = (response, name) =>
  response.headers
    .getSetCookie()
    .find((value) => value.startsWith(name + "="))
    .split(";")[0];

function fixture(options = {}) {
  let time = Date.now();
  const calls = [];
  const api = createAccountRecovery({
    origin,
    projectUrl: "https://auth.example",
    publishableKey: "sb_publishable_fixture",
    signupEnabled: true,
    now: () => time,
    ...options,
    fetcher: async (url, init) => {
      const path = new URL(url).pathname;
      const body = init.body ? JSON.parse(init.body) : undefined;
      calls.push({ url: String(url), init, body });
      assert.equal(new URL(url).origin, "https://auth.example");
      assert.equal(init.redirect, "error");
      assert.equal(init.cache, "no-store");
      assert.equal(init.headers.apikey, "sb_publishable_fixture");
      if (options.handler) {
        const response = await options.handler(path, init, body);
        if (response) return response;
      }
      if (path === "/auth/v1/recover") return Response.json({});
      if (path === "/auth/v1/token") {
        assert.equal(new URL(url).searchParams.get("grant_type"), "pkce");
        assert.equal(body.auth_code, code);
        return Response.json({
          access_token: token,
          expires_in: 3600,
          user: confirmed,
        });
      }
      if (path === "/auth/v1/user") {
        assert.equal(init.headers.Authorization, "Bearer " + token);
        return Response.json(confirmed);
      }
      if (path === "/auth/v1/logout")
        return new Response(null, { status: 204 });
      throw new Error("Unexpected provider path");
    },
  });
  function post(body, cookie = "", requestOrigin = origin) {
    return api.post(
      new Request(origin + "/api/account/recovery", {
        method: "POST",
        headers: {
          origin: requestOrigin,
          "Content-Type": "application/json",
          cookie,
        },
        body: JSON.stringify(body),
      }),
    );
  }
  async function prepare() {
    const sent = await post({ action: "recover", email: "buyer@example.com" });
    assert.equal(sent.status, 200);
    const verifier = cookiePair(sent, "__Host-tapli-recovery-verifier");
    const exchanged = await post({ action: "exchange", code }, verifier);
    assert.equal(exchanged.status, 200);
    const reset = cookiePair(exchanged, "__Host-tapli-recovery");
    return { sent, verifier, exchanged, reset };
  }
  return { api, post, prepare, calls, advance: (ms) => (time += ms) };
}

test("recovery keeps the PKCE callback on the initiating Tapli domain", async () => {
  const live = "https://tapliapp.ru";
  const render = "https://applo-store-demo.onrender.com";
  const f = fixture({ origin: render });
  const request = (origin) =>
    new Request(live + "/api/account/recovery", {
      method: "POST",
      headers: { origin, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "recover", email: "buyer@example.com" }),
    });
  assert.equal((await f.api.post(request(render))).status, 403);
  assert.equal(f.calls.length, 0);
  assert.equal((await f.api.post(request(live))).status, 200);
  assert.equal(
    new URL(f.calls[0].url).searchParams.get("redirect_to"),
    live + "/account",
  );
});

test("recovery binds PKCE to one browser, keeps provider tokens server-side and consumes reset once", async () => {
  const f = fixture();
  const { sent, verifier, exchanged, reset } = await f.prepare();
  const verifierValue = verifier.split("=")[1];
  assert.equal(
    f.calls[0].body.code_challenge,
    createHash("sha256").update(verifierValue).digest("base64url"),
  );
  assert.equal(f.calls[0].body.code_challenge_method, "s256");
  assert.equal(
    new URL(f.calls[0].url).searchParams.get("redirect_to"),
    origin + "/account",
  );
  assert.equal(f.calls[1].body.code_verifier, verifierValue);
  for (const response of [sent, exchanged]) {
    for (const cookie of response.headers.getSetCookie()) {
      assert.match(cookie, /HttpOnly; Secure; SameSite=Lax/);
      assert.match(cookie, /Path=\//);
      assert.ok(!cookie.includes(token));
      assert.ok(!cookie.includes("__Host-tapli-buyer"));
    }
    assert.match(response.headers.get("cache-control"), /no-store/);
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
    assert.ok(!(await response.clone().text()).includes(token));
  }
  const statusRequest = new Request(origin, { headers: { cookie: reset } });
  assert.equal((await f.api.get(statusRequest).json()).ready, true);
  const results = await Promise.all([
    f.post(
      { action: "reset_password", password: "new-fixture-password" },
      reset,
    ),
    f.post(
      { action: "reset_password", password: "new-fixture-password" },
      reset,
    ),
  ]);
  assert.deepEqual(
    results.map((response) => response.status).sort(),
    [200, 400],
  );
  assert.equal(f.calls.filter((call) => call.init.method === "PUT").length, 1);
  assert.equal((await f.api.get(statusRequest).json()).ready, false);
  const success = results.find((response) => response.status === 200);
  assert.equal((await success.json()).code, "PASSWORD_UPDATED");
  assert.ok(
    success.headers
      .getSetCookie()
      .some(
        (cookie) =>
          cookie.startsWith("__Host-tapli-buyer=;") &&
          cookie.includes("Max-Age=0"),
      ),
  );
  assert.equal(
    f.calls.at(-1).url,
    "https://auth.example/auth/v1/logout?scope=global",
  );
});

test("untrusted origins, oversize bodies, missing/duplicate cookies and malformed callbacks never reach provider", async () => {
  const f = fixture();
  assert.equal(
    (
      await f.post(
        { action: "recover", email: "buyer@example.com" },
        "",
        "https://evil.example",
      )
    ).status,
    403,
  );
  assert.equal((await f.post({ action: "recover", email: "bad" })).status, 400);
  assert.equal((await f.post({ action: "exchange", code })).status, 400);
  assert.equal(
    (
      await f.post(
        { action: "exchange", code: "../" },
        "__Host-tapli-recovery-verifier=" + "A".repeat(43),
      )
    ).status,
    400,
  );
  const duplicate = "__Host-tapli-recovery-verifier=" + "A".repeat(43);
  assert.equal(
    (await f.post({ action: "exchange", code }, duplicate + "; " + duplicate))
      .status,
    400,
  );
  assert.equal(
    (
      await f.post({
        action: "recover",
        email: "buyer@example.com",
        padding: "x".repeat(5000),
      })
    ).status,
    400,
  );
  assert.equal(f.calls.length, 0);
});

test("expired, cancelled and wrong-account recovery cannot change passwords", async () => {
  const f = fixture();
  const { reset } = await f.prepare();
  f.advance(15 * 60_000 + 1);
  assert.equal(
    (
      await f.post(
        { action: "reset_password", password: "fixture-password" },
        reset,
      )
    ).status,
    400,
  );
  assert.equal(f.calls.filter((call) => call.init.method === "PUT").length, 0);
  const next = await f.prepare();
  assert.equal((await f.post({ action: "cancel" }, next.reset)).status, 200);
  assert.equal(
    (
      await f.post(
        { action: "reset_password", password: "fixture-password" },
        next.reset,
      )
    ).status,
    400,
  );
  const pilot = fixture({
    signupEnabled: false,
    pilotUserId: "00000000-0000-4000-8000-000000000002",
  });
  const email = await pilot.post({
    action: "recover",
    email: "buyer@example.com",
  });
  const failed = await pilot.post(
    { action: "exchange", code },
    cookiePair(email, "__Host-tapli-recovery-verifier"),
  );
  assert.equal(failed.status, 400);
  assert.equal((await failed.json()).code, "RECOVERY_EXPIRED");
});

test("provider refusal permits a corrected password, rate limits and broken PKCE fail safely", async () => {
  let rejectPassword = true;
  const f = fixture({
    handler: async (path, init) => {
      if (path === "/auth/v1/user" && init.method === "PUT" && rejectPassword)
        return Response.json({}, { status: 422 });
    },
  });
  const { reset } = await f.prepare();
  assert.equal(
    (
      await f.post(
        { action: "reset_password", password: "new-fixture-password" },
        reset,
      )
    ).status,
    400,
  );
  rejectPassword = false;
  assert.equal(
    (
      await f.post(
        { action: "reset_password", password: "better-fixture-password" },
        reset,
      )
    ).status,
    200,
  );
  const rate = fixture({
    handler: async (path) =>
      path === "/auth/v1/recover"
        ? new Response(null, { status: 429 })
        : undefined,
  });
  assert.equal(
    (await rate.post({ action: "recover", email: "buyer@example.com" })).status,
    429,
  );
  const bad = fixture({
    handler: async (path) =>
      path === "/auth/v1/token"
        ? Response.json({
            access_token: token,
            expires_in: 3600,
            user: { ...confirmed, id: "malformed" },
          })
        : undefined,
  });
  const email = await bad.post({
    action: "recover",
    email: "buyer@example.com",
  });
  assert.equal(
    (
      await bad.post(
        { action: "exchange", code },
        cookiePair(email, "__Host-tapli-recovery-verifier"),
      )
    ).status,
    400,
  );
});

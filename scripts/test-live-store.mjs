// All upstream calls, including checkout, Drive, Auth and PostgREST, are simulated.
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";
import { handleCheckout } from "../supabase/functions/tapli-yookassa-store/store.ts";
import { LEGAL_VERSION } from "../src/lib/legal-version.ts";
import { storePostOrigin } from "../src/server/store-origin.ts";

const userId = "11111111-1111-4111-8111-111111111111";
const orderId = "22222222-2222-4222-8222-222222222222";
const paymentId = "33333333-3333-4333-8333-333333333333";
const otherId = "44444444-4444-4444-8444-444444444444";
const commandKey = "55555555-5555-4555-8555-555555555555";
const auth = "Bearer fixture.access.token";
const projectKey = "sb_publishable_fake_project";
const shop = "167890";
const key = "live_fixture_only_123";
const confirmationUrl =
  "https://yoomoney.ru/checkout/payments/v2/contract?orderId=fixture";
const api = "https://api.yookassa.ru/v3";
const project = "https://shop.example";
const source = {
  folder_id: "fixture-folder-123",
  file_id: "fixture-file-123",
  revision_id: "revision-1",
  content_sha256: "a".repeat(64),
  byte_size: 100,
};
const settings = {
  SUPABASE_URL: project,
  SUPABASE_SERVICE_ROLE_KEY: "fixture_service_role",
  SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: projectKey }),
  TAPLI_YOOKASSA_LIVE_SHOP_ID: shop,
  TAPLI_YOOKASSA_LIVE_SECRET_KEY: key,
  TAPLI_OTA_ENABLED: "true",
  TAPLI_INSTALL_HMAC_KEY: "c".repeat(64),
  TAPLI_DRIVE_FOLDER_ID: source.folder_id,
  TAPLI_DRIVE_CLIENT_EMAIL: "fixture@example.iam.gserviceaccount.com",
  TAPLI_DRIVE_PRIVATE_KEY: generateKeyPairSync("rsa", {
    modulusLength: 2048,
  }).privateKey.export({ type: "pkcs8", format: "pem" }),
};
const cart = {
  appIds: ["max"],
  totalMinor: 29900,
  idempotencyKey: commandKey,
  termsVersion: LEGAL_VERSION,
};
const status = { action: "status", orderId };
const notify = { action: "notify", paymentId };
const renderOrigin = "https://applo-store-demo.onrender.com";
const tapliOrigin = "https://tapliapp.ru";
const create = { action: "create", cart, origin: renderOrigin };
const sale = {
  orderId,
  paymentId,
  amountMinor: 29900,
  items: [{ description: "Услуга установки MAX", amountMinor: 29900 }],
  status: "pending_payment",
};
const payment = {
  id: paymentId,
  status: "pending",
  paid: false,
  test: false,
  metadata: { tapli_order_id: orderId },
  recipient: { account_id: shop },
  amount: { value: "299.00", currency: "RUB" },
  confirmation: { type: "redirect", confirmation_url: confirmationUrl },
};
const succeeded = { status: "succeeded", paid: true };

async function run(input, overrides = {}) {
  const calls = [];
  const env = { ...settings, ...overrides.env };
  const req = new Request(
    "https://shop.example/functions/v1/tapli-yookassa-store",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-tapli-client": projectKey,
        ...(input.action === "status" || input.action === "create"
          ? { authorization: auth }
          : {}),
        ...overrides.headers,
      },
      body: JSON.stringify(input),
    },
  );
  const unexpected = [];
  const fetcher = async (url, init = {}) => {
    const path = new URL(url);
    const name = path.pathname.split("/").at(-1);
    const args = typeof init.body === "string" ? JSON.parse(init.body) : null;
    calls.push({ url, init, args, name });
    if (url === api + "/me") {
      if (overrides.meError)
        return new Response(null, { status: overrides.meError });
      return Response.json({
        status: "enabled",
        account_id: shop,
        test: false,
        payment_methods: ["bank_card"],
        ...overrides.merchant,
      });
    }
    if (url === project + "/auth/v1/user")
      return Response.json({
        id: userId,
        role: "authenticated",
        email: "private@example.com",
        email_confirmed_at: "2026-01-01",
        is_anonymous: false,
        ...overrides.user,
      });
    if (url.startsWith(project + "/rest/v1/rpc/")) {
      switch (name) {
        case "tapli_sales_ready":
          return Response.json(overrides.ready ?? true);
        case "tapli_sale_lookup":
          return Response.json(
            args.p_order_id === otherId || args.p_payment_id === otherId
              ? null
              : sale,
          );
        case "tapli_sale_preflight":
          return Response.json(overrides.preflight ?? [source]);
        case "tapli_sale_reserve":
          if (overrides.unavailable) return new Response(null, { status: 409 });
          return Response.json({
            ...sale,
            paymentId: null,
            configHash: args.p_config_hash,
            sources: [source],
            ...overrides.reserve,
          });
        case "tapli_sale_apply":
          return Response.json({
            ...sale,
            status: {
              succeeded: "paid",
              pending: "pending_payment",
              canceled: "cancelled",
            }[args.p_status],
            ...overrides.applied,
          });
        case "tapli_sale_refund":
          return Response.json({
            ...sale,
            status:
              args.p_refunded_minor === sale.amountMinor
                ? "refunded"
                : "partially_refunded",
          });
      }
    }
    if (url === "https://oauth2.googleapis.com/token")
      return Response.json({
        access_token: "fixture-access",
        expires_in: 3600,
      });
    if (path.hostname === "www.googleapis.com") {
      if (path.searchParams.get("alt") === "media")
        return new Response(new Uint8Array([0]), {
          status: overrides.failedRange ? 200 : 206,
          headers: { "content-range": "bytes 0-0/100" },
        });
      if (name === source.revision_id)
        return Response.json({ id: name, keepForever: true, size: "100" });
      if (name === source.file_id)
        return Response.json({
          id: name,
          parents: [source.folder_id],
          trashed: false,
          size: "100",
          sha256Checksum: source.content_sha256,
          headRevisionId: source.revision_id,
          capabilities: { canDownload: true },
        });
    }
    if (url === api + "/payments")
      return Response.json({ ...payment, ...overrides.creation });
    if (url === api + "/payments/" + paymentId) {
      if (overrides.timeout) throw new Error(key);
      return Response.json({ ...payment, ...overrides.payment });
    }
    unexpected.push(url);
    throw new Error("UNEXPECTED_MOCK_CALL");
  };
  const response = await handleCheckout(req, (name) => env[name], fetcher);
  assert.deepEqual(unexpected, []);
  assert.match(response.headers.get("cache-control"), /no-store/);
  const raw = await response.text();
  for (const secret of [
    key,
    auth,
    projectKey,
    env.SUPABASE_SERVICE_ROLE_KEY,
    source.file_id,
    "private@example.com",
  ])
    assert.equal(raw.includes(secret), false);
  for (const { url, init } of calls) {
    assert.equal(init.redirect, "error");
    if (url.startsWith(api + "/"))
      assert.equal(
        init.headers.Authorization,
        "Basic " + btoa(shop + ":" + key),
      );
    if (url.startsWith(project + "/rest/"))
      assert.equal(init.headers.apikey, env.SUPABASE_SERVICE_ROLE_KEY);
  }
  return {
    http: response.status,
    body: JSON.parse(raw),
    calls,
    operations: calls.map((c) => c.name),
    writes: calls
      .filter((c) => ["tapli_sale_apply", "tapli_sale_refund"].includes(c.name))
      .map((c) => c.args),
  };
}

test("merchant readiness checks GET /me, exact shop and live mode, and NPD receipt compatibility", async () => {
  const readiness = { action: "readiness" };
  const ok = await run(readiness);
  assert.deepEqual(ok.operations, ["me", "tapli_sales_ready"]);
  assert.equal(ok.calls[0].init.method, "GET");
  assert.equal(ok.body.enabled, true);
  for (const [changes, code] of [
    [{ merchant: { test: true } }, "MERCHANT_MISMATCH"],
    [{ merchant: { account_id: "999" } }, "MERCHANT_MISMATCH"],
    [{ merchant: { status: "disabled" } }, "MERCHANT_UNAVAILABLE"],
    [{ merchant: { payment_methods: [] } }, "MERCHANT_UNAVAILABLE"],
    [
      { merchant: { fiscalization: { enabled: true } } },
      "RECEIPT_SETTINGS_MISMATCH",
    ],
    [{ meError: 401 }, "MERCHANT_REJECTED"],
    [{ meError: 503 }, "PROVIDER_UNAVAILABLE"],
    [{ ready: false }, "SALES_CLOSED"],
    [{ env: { TAPLI_OTA_ENABLED: "false" } }, "SALES_CLOSED"],
    [{ env: { TAPLI_INSTALL_HMAC_KEY: undefined } }, "SALES_CLOSED"],
    [{ env: { TAPLI_INSTALL_HMAC_KEY: "invalid" } }, "SALES_CLOSED"],
  ]) {
    const result = await run(readiness, changes);
    assert.equal(result.body.enabled, false);
    assert.equal(result.body.code, code);
    const closed = await run(create, changes);
    assert.equal(closed.http, 503);
    assert.ok(!closed.operations.includes("payments"));
  }
  for (const invalid of ["", "test_fixture_only_123"]) {
    const result = await run(readiness, {
      env: { TAPLI_YOOKASSA_LIVE_SECRET_KEY: invalid },
    });
    assert.equal(result.body.enabled, false);
    assert.equal(result.body.code, "MERCHANT_NOT_CONFIGURED");
    assert.ok(!result.operations.includes("me"));
  }
});

test("buyer status requires a verified session and a server-owned order", async () => {
  assert.equal(
    (
      await run(status, {
        headers: { "x-tapli-client": "sb_publishable_unknown" },
      })
    ).http,
    403,
  );
  for (const changes of [
    { headers: { authorization: "" } },
    { user: { is_anonymous: true } },
    { user: { email_confirmed_at: null } },
  ]) {
    const result = await run(status, changes);
    assert.equal(result.http, 401);
    assert.ok(!result.operations.includes("tapli_sale_lookup"));
  }
  const foreign = await run({ ...status, orderId: otherId, userId: otherId });
  assert.equal(foreign.http, 404);
  assert.deepEqual(foreign.calls.at(-1).args, {
    p_user_id: userId,
    p_order_id: otherId,
    p_payment_id: null,
  });
  const paid = await run(status, { payment: succeeded, ready: false });
  assert.equal(paid.body.status, "paid");
  assert.equal(paid.body.confirmationUrl, null);
  assert.deepEqual(paid.writes, [
    { p_order_id: orderId, p_payment_id: paymentId, p_status: "succeeded" },
  ]);
  const canceled = await run(status, { payment: { status: "canceled" } });
  assert.equal(canceled.body.status, "cancelled");
  assert.equal(canceled.writes[0].p_status, "canceled");
  const waiting = await run(status, {
    payment: { status: "waiting_for_capture", paid: true },
  });
  assert.equal(waiting.body.status, "pending_payment");
  assert.equal(waiting.writes[0].p_status, "pending");
});

test("the two aliases accept only same-origin POSTs, including behind the Render proxy", () => {
  const post = (url, headers, configured = renderOrigin) =>
    storePostOrigin(
      new Request(url + "/api/checkout", { method: "POST", headers }),
      configured,
    );
  for (const origin of [tapliOrigin, renderOrigin]) {
    const alias = origin === tapliOrigin ? renderOrigin : tapliOrigin;
    const host = new URL(origin).host;
    assert.equal(post(origin, { origin }, alias), origin);
    assert.equal(
      post("https://0.0.0.0:10000", { host, origin }, alias),
      origin,
    );
    assert.equal(post(alias, { origin }), null);
    assert.equal(post(alias, { host, origin }), null);
    assert.equal(
      post(origin, { origin, "sec-fetch-site": "cross-site" }),
      null,
    );
    assert.equal(post(origin, { origin }, project), null);
    assert.equal(post(origin, {}), null);
    assert.equal(post(origin, { origin: "null" }), null);
    assert.equal(post(project, { origin, "x-forwarded-host": host }), null);
  }
  assert.equal(post(project, { origin: project }, project), project);
});

test("checkout returns to the exact storefront and rejects arbitrary redirect targets before reservation", async () => {
  for (const origin of [
    undefined,
    null,
    [tapliOrigin],
    "https://tapliapp.ru.evil.example",
    "https://tapliapp.ru@evil.example",
    "http://tapliapp.ru",
    "https://tapliapp.ru:8090",
    "https://tapliapp.ru/checkout",
  ]) {
    const result = await run({ ...create, origin });
    assert.equal(result.http, 400);
    assert.deepEqual(result.operations, []);
  }
  const fingerprints = new Set();
  for (const origin of [tapliOrigin, renderOrigin]) {
    const result = await run({ ...create, origin });
    assert.equal(result.http, 200);
    const reservation = result.calls.find(
      (c) => c.name === "tapli_sale_reserve",
    );
    fingerprints.add(reservation.args.p_config_hash);
    const payment = result.calls.find((c) => c.name === "payments");
    assert.equal(
      payment.args.confirmation.return_url,
      origin + "/checkout?order=" + orderId,
    );
  }
  assert.equal(fingerprints.size, 2);
});

test("invalid carts, changed reservations or inaccessible IPA revisions cannot start a payment", async () => {
  const invalid = await run({ ...create, cart: { ...cart, paid: true } });
  assert.equal(invalid.http, 400);
  for (const changes of [
    { unavailable: true },
    { reserve: { amountMinor: 29899 } },
    { reserve: { configHash: "other" } },
    { failedRange: true },
  ]) {
    const result = await run(create, changes);
    assert.equal(result.http, 409);
    assert.ok(!result.operations.includes("payments"));
  }
});

test("failed Drive preflight never commits a pending sale or charges the buyer", async () => {
  for (const changes of [
    { failedRange: true },
    { preflight: [{ ...source, revision_id: "changed" }] },
    { preflight: [{ ...source, content_sha256: "b".repeat(64) }] },
    { preflight: [source, source] },
    { env: { TAPLI_DRIVE_FOLDER_ID: undefined } },
  ]) {
    const result = await run(create, changes);
    assert.ok([409, 502].includes(result.http));
    assert.ok(result.operations.includes("tapli_sale_preflight"));
    assert.ok(!result.operations.includes("tapli_sale_reserve"));
    assert.ok(!result.operations.includes("payments"));
    assert.deepEqual(result.writes, []);
  }
});

test("creation uses the pinned file, stable provider key, binding and verified provider status", async () => {
  const first = await run(create);
  assert.equal(first.http, 200);
  assert.equal(first.body.confirmationUrl, confirmationUrl);
  assert.equal(first.body.status, "pending_payment");
  assert.deepEqual(first.operations.slice(-6), [
    "revision-1",
    "tapli_sale_reserve",
    "payments",
    "tapli_sale_apply",
    paymentId,
    "tapli_sale_apply",
  ]);
  assert.deepEqual(first.calls.at(-5).args.p_sources, [source]);
  const command = first.calls.at(-4);
  assert.equal(command.init.headers["Idempotence-Key"], orderId);
  assert.deepEqual(command.args.amount, payment.amount);
  assert.equal("receipt" in command.args, false);
  assert.equal(
    command.args.confirmation.return_url,
    "https://applo-store-demo.onrender.com/checkout?order=" + orderId,
  );
  const second = await run(create, {
    reserve: { paymentId },
    payment: succeeded,
  });
  assert.equal(second.calls.at(-4).init.body, command.init.body);
  assert.equal(second.body.confirmationUrl, null);
  assert.equal(second.body.status, "paid");
  const redirected = await run(create, {
    creation: {
      confirmation: {
        type: "redirect",
        confirmation_url: "https://other.example/pay",
      },
    },
  });
  assert.equal(redirected.http, 502);
  assert.equal(redirected.body.confirmationUrl, undefined);
  assert.deepEqual(redirected.writes, []);
  const mismatch = await run(create, { applied: { paymentId: otherId } });
  assert.equal(mismatch.http, 502);
  assert.equal(mismatch.body.confirmationUrl, undefined);
});

test("a forged success cannot replace provider GET or the local binding", async () => {
  const unknown = await run({ ...notify, paymentId: otherId });
  assert.deepEqual(unknown.operations, ["tapli_sale_lookup"]);
  const forged = await run({
    ...notify,
    paid: true,
    status: "succeeded",
    amountMinor: 1,
    orderId: otherId,
  });
  assert.equal(forged.http, 503);
  assert.deepEqual(forged.writes, [
    { p_order_id: orderId, p_payment_id: paymentId, p_status: "pending" },
  ]);
  for (const changes of [
    { timeout: true },
    { payment: { id: otherId } },
    { payment: { test: true } },
    { payment: { recipient: { account_id: "999" } } },
    { payment: { amount: { value: "0.01", currency: "RUB" } } },
    { payment: { metadata: { tapli_order_id: otherId } } },
  ]) {
    const result = await run(notify, changes);
    assert.equal(result.http, 502);
    assert.deepEqual(result.writes, []);
  }
  const verified = await run(notify, { payment: succeeded });
  assert.deepEqual(verified.body, { ok: true });
  assert.equal(verified.writes[0].p_status, "succeeded");
});

test("refund is based on the verified cumulative amount, never grants paid access", async () => {
  const event = { ...notify, refund: true };
  const missing = await run(event, { payment: succeeded });
  assert.equal(missing.http, 503);
  const result = await run(event, {
    payment: {
      ...succeeded,
      refunded_amount: { currency: "RUB", value: "12.34" },
    },
  });
  assert.deepEqual(result.body, { ok: true });
  assert.deepEqual(result.writes, [
    { p_order_id: orderId, p_payment_id: paymentId, p_refunded_minor: 1234 },
  ]);
});

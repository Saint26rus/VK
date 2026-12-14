import assert from "node:assert/strict";
import { createYooKassa, YooKassaError } from "../src/server/yookassa.ts";
import { liveAccount } from "../src/server/yookassa-readiness.ts";

const orderId = "00000000-0000-4000-8000-000000000001";
const paymentId = "22e12f66-000f-5000-8000-18db351245c7";
const refundId = "216749f7-0016-50be-b000-078d43a63ae4";
const idempotencyKey = "fixture-stable-order-command-1";
const order = {
  orderId,
  amountMinor: 49800,
  customerEmail: "buyer@example.com",
  items: [
    { description: "Услуга установки Snapchat", amountMinor: 19900 },
    { description: "Услуга установки ВКонтакте", amountMinor: 29900 },
  ],
};
const binding = { orderId, amountMinor: order.amountMinor, paymentId };
const settings = {
  shopId: "123456",
  secretKey: "fixture_provider_secret",
  mode: "test",
  publicOrigin: "https://tapli.example",
  fiscal: {
    taxSystemCode: 2,
    vatCode: 1,
    paymentMode: "full_payment",
    paymentSubject: "service",
  },
};
const payment = (changes = {}) => ({
  id: paymentId,
  status: "pending",
  paid: false,
  amount: { value: "498.00", currency: "RUB" },
  metadata: { tapli_order_id: orderId },
  recipient: { account_id: settings.shopId },
  test: true,
  confirmation: {
    type: "redirect",
    confirmation_url:
      "https://yoomoney.ru/checkout/payments/v2/contract?orderId=fixture",
  },
  ...changes,
});
let calls = [];
let response = () => Response.json(payment());
const provider = createYooKassa({
  ...settings,
  fetcher: async (url, init) => {
    calls.push({ url: String(url), init });
    assert.ok(String(url).startsWith("https://api.yookassa.ru/v3/"));
    assert.equal(
      init.headers.Authorization,
      "Basic " +
        Buffer.from(settings.shopId + ":" + settings.secretKey).toString(
          "base64",
        ),
    );
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    return response(String(url), init);
  },
});
let checks = 0;
async function rejects(fn, code = "PAYMENT_PROVIDER_INVALID_RESPONSE") {
  await assert.rejects(fn, (error) => {
    assert.ok(error instanceof YooKassaError);
    assert.equal(error.code, code);
    assert.ok(!error.message.includes(settings.secretKey));
    return true;
  });
  checks++;
}

const created = await provider.createPayment(order, idempotencyKey);
assert.equal(created.id, paymentId);
assert.equal(created.confirmationUrl, payment().confirmation.confirmation_url);
assert.equal("settled" in created, false);
assert.equal("paid" in created, false);
assert.equal(calls[0].url, "https://api.yookassa.ru/v3/payments");
assert.equal(calls[0].init.headers["Idempotence-Key"], idempotencyKey);
const command = JSON.parse(calls[0].init.body);
assert.equal(command.amount.value, "498.00");
assert.equal(
  command.confirmation.return_url,
  "https://tapli.example/account?payment=return",
);
assert.deepEqual(command.metadata, { tapli_order_id: orderId });
assert.equal(command.receipt.customer.email, order.customerEmail);
assert.equal(command.receipt.tax_system_code, settings.fiscal.taxSystemCode);
assert.equal(command.receipt.items[0].payment_subject, "service");
await provider.createPayment(order, idempotencyKey);
assert.equal(calls[1].init.body, calls[0].init.body);
assert.equal(calls[1].init.headers["Idempotence-Key"], idempotencyKey);
checks++;

for (const changed of [
  { id: refundId },
  { amount: { value: "0.01", currency: "RUB" } },
  { amount: { value: "498.00", currency: "USD" } },
  { amount: { value: 498, currency: "RUB" } },
  { metadata: { tapli_order_id: refundId } },
  { recipient: { account_id: "999999" } },
  { test: false },
  { status: "succeeded", paid: false },
  { status: ["succeeded"], paid: true },
  { status: "unknown" },
]) {
  response = () => Response.json(payment(changed));
  await rejects(() => provider.getPayment(binding));
}
for (const badUrl of [
  "https://yoomoney.ru.evil.example/pay",
  "http://yoomoney.ru/pay",
  "https://user:pass@yoomoney.ru/pay",
  "https://yoomoney.ru:8443/pay",
  "https://evil.example/pay",
]) {
  response = () =>
    Response.json(
      payment({ confirmation: { type: "redirect", confirmation_url: badUrl } }),
    );
  await rejects(() => provider.createPayment(order, idempotencyKey));
}
const beforeInvalid = calls.length;
for (const input of [
  { ...order, amountMinor: 1.5 },
  { ...order, amountMinor: 0 },
  { ...order, amountMinor: 49801 },
  { ...order, orderId: "client-order" },
  { ...order, customerEmail: "missing-at" },
  { ...order, items: [] },
  { ...order, items: [{ description: "x", amountMinor: -1 }] },
]) {
  await assert.rejects(() => provider.createPayment(input, idempotencyKey));
  checks++;
}
await rejects(
  () => provider.createPayment(order, "short"),
  "PAYMENT_INVALID_IDEMPOTENCY_KEY",
);
await rejects(
  () => provider.getPayment({ ...binding, paymentId: "../../escape" }),
  "PAYMENT_INVALID_ID",
);
assert.equal(calls.length, beforeInvalid);

response = () => Response.json(payment({ status: "succeeded", paid: true }));
assert.equal((await provider.getPayment(binding)).settled, true);
assert.equal(calls.at(-1).init.body, undefined);
assert.equal(calls.at(-1).init.headers["Idempotence-Key"], undefined);
checks++;

// A forged success body cannot change pending provider state or its amount.
response = () => Response.json(payment());
const forged = await provider.verifyNotification(
  {
    type: "notification",
    event: "payment.succeeded",
    object: {
      id: paymentId,
      status: "succeeded",
      paid: true,
      amount: { value: "0.00", currency: "RUB" },
    },
  },
  binding,
);
assert.equal(forged.current.settled, false);
assert.equal(forged.current.amountMinor, order.amountMinor);
checks++;
const beforeEvent = calls.length;
await rejects(
  () =>
    provider.verifyNotification(
      {
        type: "notification",
        event: "payment.succeeded",
        object: { id: refundId },
      },
      binding,
    ),
  "PAYMENT_INVALID_EVENT",
);
await rejects(
  () =>
    provider.verifyNotification(
      {
        type: "notification",
        event: "refund.succeeded",
        object: { id: refundId },
      },
      binding,
    ),
  "PAYMENT_INVALID_EVENT",
);
assert.equal(calls.length, beforeEvent);

const refundMinor = 19900;
response = (url) =>
  url.includes("/refunds")
    ? Response.json({
        id: refundId,
        payment_id: paymentId,
        status: "succeeded",
        amount: { value: "199.00", currency: "RUB" },
      })
    : Response.json(payment({ status: "succeeded", paid: true }));
const refund = await provider.createRefund(
  binding,
  {
    amountMinor: refundMinor,
    customerEmail: order.customerEmail,
    items: [order.items[0]],
  },
  "fixture-stable-refund-command-1",
);
assert.deepEqual(refund, { id: refundId });
const refundCommand = JSON.parse(calls.at(-1).init.body);
assert.equal(refundCommand.payment_id, paymentId);
assert.equal(refundCommand.receipt.items.length, 1);
assert.equal(
  (
    await provider.verifyNotification(
      {
        type: "notification",
        event: "refund.succeeded",
        object: { id: refundId, amount: { value: "1000.00" } },
      },
      binding,
      { id: refundId, amountMinor: refundMinor },
    )
  ).current.amountMinor,
  refundMinor,
);
checks++;
response = (url) =>
  url.includes("/refunds")
    ? Response.json({
        id: refundId,
        payment_id: refundId,
        status: "succeeded",
        amount: { value: "199.00", currency: "RUB" },
      })
    : Response.json(payment({ status: "succeeded", paid: true }));
await rejects(() => provider.getRefund(binding, refundId, refundMinor));
const beforeOverrefund = calls.length;
await rejects(
  () =>
    provider.createRefund(
      binding,
      {
        amountMinor: order.amountMinor + 1,
        customerEmail: order.customerEmail,
        items: [],
      },
      idempotencyKey,
    ),
  "PAYMENT_INVALID_AMOUNT",
);
assert.equal(calls.length, beforeOverrefund);

// NPD receipts are issued by the seller, outside of the provider request.
const npdCalls = [];
const npdConfig = {
  ...settings,
  fiscal: { kind: "npd_manual" },
  returnToCheckout: true,
  mode: "live",
  secretKey: "live_fixture_only_123",
  fetcher: async (url, init) => {
    npdCalls.push({ url, init });
    return response(String(url), init);
  },
};
const npd = createYooKassa(npdConfig);
const noEmail = { ...order, customerEmail: "" };
response = () => Response.json(payment({ test: false }));
await npd.createPayment(noEmail, idempotencyKey);
const npdBody = JSON.parse(npdCalls[0].init.body);
assert.equal("receipt" in npdBody, false);
assert.equal(
  npdBody.confirmation.return_url,
  settings.publicOrigin + "/checkout?order=" + orderId,
);
assert.equal(npdBody.amount.value, "498.00");
assert.deepEqual(npdBody.metadata, command.metadata);
await npd.createPayment(order, idempotencyKey);
assert.equal(npdCalls[0].init.body, npdCalls[1].init.body);
assert.equal(npdCalls[0].init.headers["Idempotence-Key"], idempotencyKey);
checks++;
for (const changed of [
  { items: [] },
  { items: [order.items[0]] },
  { items: [{ description: "", amountMinor: order.amountMinor }] },
  { amountMinor: order.amountMinor + 1 },
  { orderId: "../invalid" },
]) {
  await rejects(
    () => npd.createPayment({ ...noEmail, ...changed }, idempotencyKey),
    "PAYMENT_INVALID_ORDER",
  );
}
assert.equal(npdCalls.length, 2);
for (const changed of [
  { mode: "test" },
  { secretKey: "test_fixture_only_123" },
  { secretKey: "fixture_only_no_mode" },
  { returnToCheckout: "false" },
  { fiscal: { ...settings.fiscal, kind: "unknown" } },
]) {
  assert.throws(() => createYooKassa({ ...npdConfig, ...changed }), {
    code: "PAYMENT_INVALID_CONFIGURATION",
  });
  checks++;
}
const npdTest = createYooKassa({
  ...npdConfig,
  mode: "test",
  secretKey: "test_fixture_only_123",
});
await rejects(() => npdTest.getPayment(binding));
response = () => Response.json(payment());
await rejects(() => npd.getPayment(binding));
assert.equal((await npdTest.getPayment(binding)).refundedMinor, 0);
checks++;

const npdRefund = {
  amountMinor: refundMinor,
  customerEmail: "",
  items: [order.items[0]],
};
const liveCaptured = (refunded_amount) =>
  payment({ test: false, status: "succeeded", paid: true, refunded_amount });
for (const refunded of [
  null,
  { value: "-1.00", currency: "RUB" },
  { value: "498.01", currency: "RUB" },
  { value: "1.001", currency: "RUB" },
  { value: "1.00", currency: "USD" },
  { value: 1, currency: "RUB" },
  { value: "1e2", currency: "RUB" },
]) {
  response = () => Response.json(liveCaptured(refunded));
  await rejects(() => npd.getPayment(binding));
}
for (const [value, expected] of [
  ["0.00", 0],
  ["0.01", 1],
  ["199.00", 19900],
  ["498.00", 49800],
]) {
  response = () => Response.json(liveCaptured({ value, currency: "RUB" }));
  const { current } = await npd.verifyNotification(
    {
      type: "notification",
      event: "payment.succeeded",
      object: { id: paymentId },
    },
    binding,
  );
  assert.equal(current.refundedMinor, expected);
  assert.equal(current.settled, expected === 0);
  checks++;
}
await rejects(
  () => npd.createRefund(binding, npdRefund, idempotencyKey),
  "PAYMENT_INVALID_AMOUNT",
);
response = (url) =>
  url.includes("/refunds")
    ? Response.json({
        id: refundId,
        payment_id: paymentId,
        amount: { value: "199.00", currency: "RUB" },
        status: "succeeded",
      })
    : Response.json(liveCaptured({ value: "199.00", currency: "RUB" }));
assert.equal(
  (await npd.getRefund(binding, refundId, refundMinor)).status,
  "succeeded",
);
await npd.createRefund(binding, npdRefund, "fixture-stable-refund-command-2");
assert.equal("receipt" in JSON.parse(npdCalls.at(-1).init.body), false);
checks++;

for (const result of [
  () => new Response(null, { status: 401 }),
  () => new Response(null, { status: 500 }),
  () => {
    throw new Error("fixture-provider-secret-error");
  },
]) {
  response = result;
  await rejects(
    () => provider.getPayment(binding),
    "PAYMENT_PROVIDER_UNAVAILABLE",
  );
}
for (const result of [
  () => new Response("broken JSON"),
  () => Response.json(null),
  () => new Response(" ".repeat(65 * 1024)),
]) {
  response = result;
  await rejects(() => provider.getPayment(binding));
}
for (const changed of [
  { shopId: "not-a-merchant" },
  { mode: "guess" },
  { publicOrigin: "https://tapli.example/path" },
  { publicOrigin: "http://tapli.example" },
  { fiscal: { ...settings.fiscal, taxSystemCode: 0 } },
  { fiscal: { ...settings.fiscal, vatCode: 0 } },
]) {
  assert.throws(() => createYooKassa({ ...settings, ...changed }));
  checks++;
}
assert.equal(
  liveAccount(() => undefined),
  null,
);
assert.equal(
  liveAccount((key) =>
    key.includes("SECRET") ? "test_not_valid_for_production" : "456123",
  ),
  null,
);
assert.equal(
  liveAccount((key) =>
    key.includes("SECRET") ? "live_invalid_shop_fixture" : "abc",
  ),
  null,
);
assert.ok(
  liveAccount((key) =>
    key.includes("SECRET") ? "live_credential_fixture" : "456123",
  ),
);
checks += 4;
console.log(
  `PASS: YooKassa transport, server binding, notification/refund reconciliation and closed launch gate (${checks} checks)`,
);

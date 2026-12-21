// Server-only payment transport. This module never writes orders or grants access.
// A durable checkout transaction must supply its own trusted order snapshot and key.
const endpoint = "https://api.yookassa.ru/v3";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const objectId =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxAmount = 100_000_000;

export type YooKassaConfig = {
  shopId: string;
  secretKey: string;
  mode: "test" | "live";
  publicOrigin: string;
  returnToCheckout?: boolean;
  fiscal:
    | {
        kind?: "54fz";
        // These values come from the merchant's confirmed fiscal setup, never defaults.
        taxSystemCode: number;
        vatCode: number;
        paymentMode: "full_payment" | "full_prepayment";
        paymentSubject: "service";
      }
    | { kind: "npd_manual" };
  fetcher?: typeof fetch;
};

export type PaymentOrder = {
  orderId: string;
  amountMinor: number;
  customerEmail: string;
  items: { description: string; amountMinor: number }[];
};
export type PaymentBinding = Pick<PaymentOrder, "orderId" | "amountMinor"> & {
  paymentId: string;
};
type PaymentStatus =
  "pending" | "waiting_for_capture" | "succeeded" | "canceled";
type RefundStatus = "pending" | "succeeded" | "canceled";
type RecordValue = Record<string, unknown>;

export class YooKassaError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = "YooKassaError";
    this.code = code;
  }
}
function reject(code = "PAYMENT_PROVIDER_INVALID_RESPONSE"): never {
  throw new YooKassaError(code);
}
function record(value: unknown): RecordValue {
  if (!value || typeof value !== "object" || Array.isArray(value)) reject();
  return value as RecordValue;
}
function amount(minor: number) {
  if (!Number.isSafeInteger(minor) || minor <= 0 || minor > maxAmount)
    reject("PAYMENT_INVALID_AMOUNT");
  return (minor / 100).toFixed(2);
}
function matchesAmount(value: unknown, minor: number) {
  const actual = record(value);
  if (actual.currency !== "RUB" || actual.value !== amount(minor)) reject();
}
function refundedAmount(value: unknown, paidMinor: number) {
  if (value === undefined) return 0;
  const actual = record(value);
  if (
    actual.currency !== "RUB" ||
    typeof actual.value !== "string" ||
    !/^(?:0|[1-9]\d{0,6})\.\d{2}$/.test(actual.value)
  )
    reject();
  const minor = Number(actual.value.replace(".", ""));
  if (minor > paidMinor) reject();
  return minor;
}
function id(value: string) {
  if (!objectId.test(value)) reject("PAYMENT_INVALID_ID");
  return value;
}
function key(value: string) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(value))
    reject("PAYMENT_INVALID_IDEMPOTENCY_KEY");
  return value;
}
function orderBinding(order: Pick<PaymentOrder, "orderId" | "amountMinor">) {
  if (!uuid.test(order.orderId)) reject("PAYMENT_INVALID_ORDER");
  amount(order.amountMinor);
}
function publicOrigin(value: string) {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    reject("PAYMENT_INVALID_CONFIGURATION");
  }
  if (
    parsed.protocol !== "https:" ||
    parsed.origin !== value ||
    parsed.username ||
    parsed.password
  )
    reject("PAYMENT_INVALID_CONFIGURATION");
  return parsed.origin;
}
function confirmation(value: unknown) {
  const cfg = record(value);
  if (cfg.type !== "redirect" || typeof cfg.confirmation_url !== "string")
    reject();
  let url: URL;
  try {
    url = new URL(cfg.confirmation_url);
  } catch {
    reject();
  }
  // The documented hosted checkout origin. Unexpected providers fail closed.
  if (
    url.protocol !== "https:" ||
    url.hostname !== "yoomoney.ru" ||
    url.username ||
    url.password ||
    url.port ||
    url.hash
  )
    reject();
  return url.href;
}

export function createYooKassa(config: YooKassaConfig) {
  if (
    "document" in globalThis ||
    ("window" in globalThis && !("Deno" in globalThis))
  )
    reject("PAYMENT_SERVER_ONLY");
  const { fiscal, returnToCheckout, shopId, secretKey, mode } = config;
  if (
    typeof shopId !== "string" ||
    !/^[1-9][0-9]{0,19}$/.test(shopId) ||
    typeof secretKey !== "string" ||
    !/^[A-Za-z0-9_-]{16,256}$/.test(secretKey) ||
    !["test", "live"].includes(mode) ||
    (returnToCheckout !== undefined && typeof returnToCheckout !== "boolean") ||
    !fiscal
  )
    reject("PAYMENT_INVALID_CONFIGURATION");
  if (fiscal.kind === "npd_manual") {
    if (!secretKey.startsWith(mode + "_"))
      reject("PAYMENT_INVALID_CONFIGURATION");
  } else if (
    (fiscal.kind !== undefined && fiscal.kind !== "54fz") ||
    !Number.isInteger(fiscal.taxSystemCode) ||
    fiscal.taxSystemCode < 1 ||
    fiscal.taxSystemCode > 6 ||
    !Number.isInteger(fiscal.vatCode) ||
    fiscal.vatCode < 1 ||
    fiscal.vatCode > 12 ||
    !["full_payment", "full_prepayment"].includes(fiscal.paymentMode) ||
    fiscal.paymentSubject !== "service"
  )
    reject("PAYMENT_INVALID_CONFIGURATION");
  const origin = publicOrigin(config.publicOrigin);
  const fetcher = config.fetcher ?? fetch;
  const authorization = "Basic " + btoa(shopId + ":" + secretKey);

  async function request(
    path: string,
    body?: unknown,
    idempotencyKey?: string,
  ) {
    let result: Response;
    try {
      result = await fetcher(endpoint + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          Authorization: authorization,
          Accept: "application/json",
          "Content-Type": "application/json",
          ...(idempotencyKey ? { "Idempotence-Key": key(idempotencyKey) } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      if (error instanceof YooKassaError) throw error;
      // Do not leak credentials, request bodies, or provider error objects.
      reject("PAYMENT_PROVIDER_UNAVAILABLE");
    }
    if (!result.ok) {
      await result.body?.cancel();
      reject("PAYMENT_PROVIDER_UNAVAILABLE");
    }
    // Provider JSON includes card metadata; only bounded, validated fields leave here.
    const reader = result.body?.getReader();
    if (!reader) reject();
    let text = "";
    let bytes = 0;
    const decoder = new TextDecoder("utf-8", { fatal: true });
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > 64 * 1024) {
          await reader.cancel();
          reject();
        }
        text += decoder.decode(part.value, { stream: true });
      }
      text += decoder.decode();
      return record(JSON.parse(text));
    } catch (error) {
      if (error instanceof YooKassaError) throw error;
      reject();
    } finally {
      reader.releaseLock();
    }
  }

  function receipt(order: PaymentOrder) {
    orderBinding(order);
    if (
      !Array.isArray(order.items) ||
      !order.items.length ||
      order.items.length > 44
    )
      reject("PAYMENT_INVALID_ORDER");
    let total = 0;
    for (const item of order.items) {
      if (
        typeof item?.description !== "string" ||
        !item.description.trim() ||
        item.description.length > 128 ||
        /[\u0000-\u001f\u007f]/.test(item.description)
      )
        reject("PAYMENT_INVALID_ORDER");
      amount(item.amountMinor);
      total += item.amountMinor;
    }
    if (total !== order.amountMinor) reject("PAYMENT_INVALID_ORDER");
    // The merchant issues NPD receipts separately in «Мой налог».
    if (fiscal.kind === "npd_manual") return undefined;
    if (
      typeof order.customerEmail !== "string" ||
      !/^[^\s@]{1,64}@[^\s@.]+(?:\.[^\s@.]+)+$/.test(order.customerEmail) ||
      order.customerEmail.length > 254
    )
      reject("PAYMENT_INVALID_ORDER");
    return {
      customer: { email: order.customerEmail },
      tax_system_code: fiscal.taxSystemCode,
      items: order.items.map((item) => ({
        description: item.description,
        quantity: "1.000",
        amount: { value: amount(item.amountMinor), currency: "RUB" },
        vat_code: fiscal.vatCode,
        payment_mode: fiscal.paymentMode,
        payment_subject: fiscal.paymentSubject,
      })),
    };
  }

  function payment(value: unknown, order: PaymentBinding) {
    orderBinding(order);
    const actual = record(value);
    if (
      actual.id !== id(order.paymentId) ||
      record(actual.metadata).tapli_order_id !== order.orderId ||
      record(actual.recipient).account_id !== shopId ||
      actual.test !== (mode === "test") ||
      typeof actual.paid !== "boolean" ||
      typeof actual.status !== "string" ||
      !["pending", "waiting_for_capture", "succeeded", "canceled"].includes(
        actual.status,
      ) ||
      (actual.status === "succeeded" && actual.paid !== true)
    )
      reject();
    matchesAmount(actual.amount, order.amountMinor);
    const refundedMinor = refundedAmount(
      actual.refunded_amount,
      order.amountMinor,
    );
    if (refundedMinor > 0 && actual.status !== "succeeded") reject();
    return {
      id: order.paymentId,
      orderId: order.orderId,
      amountMinor: order.amountMinor,
      refundedMinor,
      currency: "RUB" as const,
      status: actual.status as PaymentStatus,
      paid: actual.paid,
      settled:
        actual.status === "succeeded" &&
        actual.paid === true &&
        refundedMinor === 0,
      test: actual.test as boolean,
    };
  }

  async function getPayment(order: PaymentBinding) {
    orderBinding(order);
    return payment(await request("/payments/" + id(order.paymentId)), order);
  }

  async function createPayment(order: PaymentOrder, idempotencyKey: string) {
    const fiscalReceipt = receipt(order);
    key(idempotencyKey);
    const response = await request(
      "/payments",
      {
        amount: { value: amount(order.amountMinor), currency: "RUB" },
        capture: true,
        confirmation: {
          type: "redirect",
          return_url: returnToCheckout
            ? origin + "/checkout?order=" + order.orderId
            : origin + "/account?payment=return",
        },
        description: "Тапли · Заказ " + order.orderId,
        metadata: { tapli_order_id: order.orderId },
        receipt: fiscalReceipt,
      },
      idempotencyKey,
    );
    if (typeof response.id !== "string") reject();
    const binding = { ...order, paymentId: id(response.id) };
    const checked = payment(response, binding);
    // A create response does not authorize fulfillment. Always reconcile via GET.
    return {
      id: checked.id,
      status: checked.status,
      confirmationUrl:
        checked.status === "pending"
          ? confirmation(response.confirmation)
          : null,
    };
  }

  async function getRefund(
    order: PaymentBinding,
    refundId: string,
    refundMinor: number,
  ) {
    amount(refundMinor);
    if (refundMinor > order.amountMinor) reject("PAYMENT_INVALID_AMOUNT");
    // Confirms merchant, order, currency and test/live mode for the parent payment.
    const parent = await getPayment(order);
    // Reading a refund remains possible after the parent has been refunded.
    if (parent.status !== "succeeded" || !parent.paid)
      reject("PAYMENT_NOT_SETTLED");
    const actual = await request("/refunds/" + id(refundId));
    if (
      actual.id !== refundId ||
      actual.payment_id !== order.paymentId ||
      !["pending", "succeeded", "canceled"].includes(String(actual.status))
    )
      reject();
    matchesAmount(actual.amount, refundMinor);
    return {
      id: refundId,
      paymentId: order.paymentId,
      amountMinor: refundMinor,
      status: actual.status as RefundStatus,
    };
  }

  async function createRefund(
    order: PaymentBinding,
    refund: Pick<PaymentOrder, "amountMinor" | "customerEmail" | "items">,
    idempotencyKey: string,
  ) {
    key(idempotencyKey);
    if (refund.amountMinor > order.amountMinor)
      reject("PAYMENT_INVALID_AMOUNT");
    const fiscalReceipt = receipt({ ...refund, orderId: order.orderId });
    const parent = await getPayment(order);
    if (parent.status !== "succeeded" || !parent.paid)
      reject("PAYMENT_NOT_SETTLED");
    if (refund.amountMinor > parent.amountMinor - parent.refundedMinor)
      reject("PAYMENT_INVALID_AMOUNT");
    const response = await request(
      "/refunds",
      {
        payment_id: order.paymentId,
        amount: { value: amount(refund.amountMinor), currency: "RUB" },
        receipt: fiscalReceipt,
      },
      idempotencyKey,
    );
    if (
      typeof response.id !== "string" ||
      response.payment_id !== order.paymentId ||
      !["pending", "succeeded", "canceled"].includes(String(response.status))
    )
      reject();
    // Just an accepted command; confirmation is a separate GET, not a local success.
    id(response.id);
    matchesAmount(response.amount, refund.amountMinor);
    return { id: response.id };
  }

  async function verifyNotification(
    body: unknown,
    order: PaymentBinding,
    // A refund reference must be loaded from the server ledger, never the webhook.
    refund?: { id: string; amountMinor: number },
  ) {
    const notification = record(body);
    const object = record(notification.object);
    if (notification.type !== "notification") reject("PAYMENT_INVALID_EVENT");
    if (
      notification.event === "payment.succeeded" ||
      notification.event === "payment.canceled" ||
      notification.event === "payment.waiting_for_capture"
    ) {
      if (object.id !== order.paymentId) reject("PAYMENT_INVALID_EVENT");
      const current = await getPayment(order);
      return { kind: "payment" as const, current };
    }
    if (notification.event === "refund.succeeded" && refund) {
      if (object.id !== refund.id) reject("PAYMENT_INVALID_EVENT");
      const current = await getRefund(order, refund.id, refund.amountMinor);
      return { kind: "refund" as const, current };
    }
    reject("PAYMENT_INVALID_EVENT");
  }

  return {
    createPayment,
    getPayment,
    createRefund,
    getRefund,
    verifyNotification,
  };
}

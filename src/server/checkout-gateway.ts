import type { NextRequest } from "next/server";
import { findApp } from "@/lib/catalog";
import { LEGAL_VERSION } from "@/lib/legal-version";
import { isLiveStoreOrigin, storePostOrigin } from "./store-origin";
import {
  cartCommand,
  checkoutUuid,
  readJson,
  notificationId,
} from "./checkout-input";

const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex",
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers });
const error = (code: string, status: number) => reply({ code }, status);

function config() {
  const base = process.env.TAPLI_SUPABASE_URL;
  const key = process.env.TAPLI_SUPABASE_PUBLISHABLE_KEY;
  const origin = process.env.TAPLI_PUBLIC_ORIGIN;
  if (
    !base ||
    !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(base) ||
    !key ||
    !/^sb_publishable_[a-zA-Z0-9_-]+$/.test(key) ||
    !isLiveStoreOrigin(origin)
  )
    return null;
  const sales =
    process.env.TAPLI_SALES_ENABLED === "true" &&
    process.env.TAPLI_AUTH_ENABLED === "true" &&
    process.env.TAPLI_SIGNUP_ENABLED === "true" &&
    process.env.TAPLI_OTA_ENABLED === "true" &&
    process.env.TAPLI_OWNER_OTA_ENABLED !== "true";
  return {
    endpoint: base + "/functions/v1/tapli-yookassa-store",
    origin,
    key,
    sales,
  };
}
type Config = NonNullable<ReturnType<typeof config>>;

async function relay(
  cfg: Config,
  body: Record<string, unknown>,
  token?: string,
) {
  const response = await fetch(cfg.endpoint, {
    method: "POST",
    headers: {
      apikey: cfg.key,
      "x-tapli-client": cfg.key,
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(body.action === "create" ? 27000 : 12000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    return { status: response.status, data: null };
  }
  const data = await response.json();
  if (!data || typeof data !== "object") throw new Error("INVALID_RESPONSE");
  return { status: 200, data };
}

const closed = {
  enabled: false,
  provider: "yookassa",
  providerConfigured: false,
  pipelineConnected: false,
  code: "CHECKOUT_NOT_CONFIGURED",
};
let cached: { until: number; promise: Promise<typeof closed> } | undefined;
async function readiness(cfg: Config) {
  if (cached && cached.until > Date.now()) return cached.promise;
  const promise = (async () => {
    try {
      const { data } = await relay(cfg, { action: "readiness" });
      if (data?.provider !== "yookassa" || data.pipelineConnected !== true)
        return closed;
      const verified = data.providerConfigured === true;
      const enabled =
        cfg.sales && verified && data.enabled === true && data.code === "READY";
      return {
        ...closed,
        providerConfigured: verified,
        pipelineConnected: true,
        enabled,
        code: enabled
          ? "READY"
          : verified
            ? "SALES_CLOSED"
            : "MERCHANT_UNVERIFIED",
      };
    } catch {
      return closed;
    }
  })();
  cached = { until: Date.now() + 30000, promise };
  return promise;
}

async function order(
  cfg: Config,
  request: NextRequest,
  body: Record<string, unknown>,
) {
  const token = request.cookies.get("__Host-tapli-buyer")?.value;
  if (!token || token.length > 8192 || !/^[-\w]+\.[-\w]+\.[-\w]+$/.test(token))
    return error("SIGN_IN_REQUIRED", 401);
  try {
    const { data, status } = await relay(cfg, body, token);
    if (status === 401) return error("SIGN_IN_REQUIRED", 401);
    if (status === 404) return error("ORDER_NOT_FOUND", 404);
    if (status === 409) return error("CART_UNAVAILABLE", 409);
    if (status === 503) return error("CHECKOUT_NOT_CONFIGURED", 503);
    if (
      !data ||
      typeof data.orderId !== "string" ||
      !checkoutUuid.test(data.orderId) ||
      (body.action === "status" && data.orderId !== body.orderId) ||
      ![
        "pending_payment",
        "paid",
        "cancelled",
        "partially_refunded",
        "refunded",
      ].includes(data.status)
    )
      return error("CHECKOUT_UNAVAILABLE", 502);
    let confirmationUrl = null;
    if (
      body.action === "create" &&
      data.status === "pending_payment" &&
      data.confirmationUrl
    ) {
      const url = new URL(data.confirmationUrl);
      if (
        url.origin !== "https://yoomoney.ru" ||
        url.username ||
        url.password ||
        url.hash
      )
        throw new Error("INVALID_REDIRECT");
      confirmationUrl = url.href;
    }
    return reply({
      orderId: data.orderId,
      status: data.status,
      requiresAttention: data.requiresAttention === true,
      confirmationUrl,
    });
  } catch {
    return error("CHECKOUT_UNAVAILABLE", 502);
  }
}

export async function getCheckout(request: NextRequest) {
  const cfg = config();
  const params = request.nextUrl.searchParams;
  if (!params.size) return reply(cfg ? await readiness(cfg) : closed);
  const orderId = params.get("order");
  if (!orderId || params.size !== 1 || !checkoutUuid.test(orderId))
    return error("BAD_REQUEST", 400);
  if (!cfg) return error("CHECKOUT_NOT_CONFIGURED", 503);
  // Returning from the hosted page can only trigger a buyer-bound provider GET.
  return order(cfg, request, { action: "status", orderId });
}

export async function postCheckout(request: NextRequest) {
  const cfg = config();
  if (!cfg?.sales) return error("CHECKOUT_NOT_CONFIGURED", 503);
  const origin = storePostOrigin(request, cfg.origin);
  if (!origin) return error("FORBIDDEN", 403);
  const cart = cartCommand(await readJson(request, 6144));
  if (!cart) return error("BAD_REQUEST", 400);
  const items = cart.appIds.map(findApp);
  if (
    items.some((app) => !app) ||
    cart.termsVersion !== LEGAL_VERSION ||
    items.reduce((sum, app) => sum + (app?.price ?? 0) * 100, 0) !==
      cart.totalMinor
  )
    return error("CART_UNAVAILABLE", 409);
  return order(cfg, request, { action: "create", cart, origin });
}

export async function webhook(request: Request) {
  const cfg = config();
  if (!cfg) return error("CHECKOUT_NOT_CONFIGURED", 503);
  const input = await readJson(request, 32768);
  const paymentId = notificationId(input);
  if (!paymentId) return error("INVALID_EVENT", 400);
  try {
    const { data } = await relay(cfg, {
      action: "notify",
      paymentId,
      refund: (input as { event: string }).event === "refund.succeeded",
    });
    if (data?.ok === true) return reply({ ok: true });
  } catch {}
  return error("RETRY_NOTIFICATION", 503);
}

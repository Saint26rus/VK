import {
  createYooKassa,
  type PaymentOrder,
} from "../../../src/server/yookassa.ts";
import {
  liveAccount,
  verifyMerchant,
} from "../../../src/server/yookassa-readiness.ts";
import {
  cartCommand,
  checkoutUuid,
  readJson,
} from "../../../src/server/checkout-input.ts";
import {
  isLiveStoreOrigin,
  primaryStoreOrigin,
} from "../../../src/server/store-origin.ts";
import {
  createDriveReader,
  readDriveConfig,
  type DriveSource,
} from "../tapli-install/drive.ts";

const options = { cache: "no-store", redirect: "error" } as const;
type Env = (key: string) => string | undefined;
type Sale = Omit<PaymentOrder, "customerEmail"> & {
  paymentId: string | null;
  configHash: string;
  status: string;
  requiresAttention?: boolean;
  sources?: DriveSource[];
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
const error = (code: string, status: number) => reply({ code }, status);

async function checkSources(
  sources: DriveSource[],
  env: Env,
  fetcher: typeof fetch,
) {
  const drive = createDriveReader(readDriveConfig(env), fetcher);
  if (!sources.every((s) => s && drive.valid(s))) return false;
  // Prime the shared Drive token once, then bound concurrency for large carts.
  if (!(await drive.available(sources[0]))) return false;
  for (let i = 1; i < sources.length; i += 4) {
    const batch = await Promise.all(
      sources.slice(i, i + 4).map(drive.available),
    );
    if (!batch.every(Boolean)) return false;
  }
  return true;
}

async function fingerprint(input: string) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input),
  );
  return Array.from(new Uint8Array(hash), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
}

export async function handleCheckout(
  request: Request,
  env: Env,
  fetcher: typeof fetch = fetch,
) {
  if (request.method !== "POST") return error("METHOD_NOT_ALLOWED", 405);
  // This public project key identifies the relay. It never authenticates the
  // buyer. Identity is verified with Auth for every buyer operation below.
  try {
    const projectKey = request.headers.get("x-tapli-client");
    const keys = JSON.parse(env("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
    if (
      !projectKey ||
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(projectKey) ||
      !Object.values(keys).includes(projectKey)
    )
      return error("FORBIDDEN", 403);
    const input = (await readJson(request, 8192)) as Record<
      string,
      unknown
    > | null;
    if (
      !input ||
      !["readiness", "notify", "status", "create"].includes(
        String(input.action),
      )
    )
      return error("BAD_REQUEST", 400);
    const base = env("SUPABASE_URL"),
      service = env("SUPABASE_SERVICE_ROLE_KEY");
    if (!base || !service) return error("SERVICE_UNAVAILABLE", 503);

    async function rpc<T>(
      method: string,
      args: Record<string, unknown>,
    ): Promise<T> {
      const response = await fetcher(base + "/rest/v1/rpc/" + method, {
        ...options,
        method: "POST",
        headers: {
          apikey: service!,
          Authorization: "Bearer " + service,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(
          ["tapli_sale_preflight", "tapli_sale_reserve"].includes(method) &&
            [400, 409].includes(response.status)
            ? "RESERVATION_REJECTED"
            : "DATABASE_ERROR",
        );
      }
      return (await response.json()) as T;
    }
    const account = liveAccount(env);
    const creating = input.action === "create";
    // The Edge function is also directly reachable. Re-check the domain here
    // and bind it to the reservation fingerprint for idempotent retries.
    const site = creating ? input.origin : primaryStoreOrigin;
    if (!isLiveStoreOrigin(site)) return error("BAD_REQUEST", 400);
    if (input.action === "readiness" || creating) {
      const state = account
        ? await verifyMerchant(account, fetcher)
        : "MERCHANT_NOT_CONFIGURED";
      const providerConfigured = state === "VERIFIED";
      const ready = await rpc<boolean>("tapli_sales_ready", {});
      const enabled =
        providerConfigured &&
        ready === true &&
        env("TAPLI_OTA_ENABLED") === "true" &&
        /^[a-f0-9]{64}$/.test(env("TAPLI_INSTALL_HMAC_KEY") ?? "");
      if (!creating)
        return reply({
          provider: "yookassa",
          providerConfigured,
          pipelineConnected: true,
          enabled,
          code: !providerConfigured
            ? state
            : enabled
              ? "READY"
              : "SALES_CLOSED",
        });
      if (!enabled) return error("CHECKOUT_NOT_CONFIGURED", 503);
    }
    if (!account) return error("CHECKOUT_NOT_CONFIGURED", 503);
    const provider = createYooKassa({
      ...account,
      mode: "live",
      publicOrigin: site,
      fiscal: { kind: "npd_manual" },
      returnToCheckout: true,
      fetcher,
    });

    const notify = input.action === "notify";
    let sale: Sale | null;
    let confirmationUrl: string | null = null;
    if (notify) {
      // The untrusted event can name only a payment already bound by this server.
      if (
        typeof input.paymentId !== "string" ||
        !checkoutUuid.test(input.paymentId)
      )
        return error("BAD_REQUEST", 400);
      sale = await rpc<Sale | null>("tapli_sale_lookup", {
        p_user_id: null,
        p_order_id: null,
        p_payment_id: input.paymentId,
      });
      if (!sale || sale.paymentId !== input.paymentId)
        return reply({ ok: true });
    } else {
      const token = request.headers.get("authorization") || "";
      if (
        token.length > 8192 ||
        !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)
      )
        return error("SIGN_IN_REQUIRED", 401);
      const auth = await fetcher(base + "/auth/v1/user", {
        ...options,
        headers: { apikey: projectKey, Authorization: token },
        signal: AbortSignal.timeout(5000),
      });
      if (!auth.ok) {
        await auth.body?.cancel();
        return error("SIGN_IN_REQUIRED", 401);
      }
      const user = await auth.json();
      if (
        user?.role !== "authenticated" ||
        user.is_anonymous !== false ||
        !checkoutUuid.test(user.id) ||
        !user.email_confirmed_at ||
        !user.email
      )
        return error("SIGN_IN_REQUIRED", 401);
      if (creating) {
        const cmd = cartCommand(input.cart);
        if (!cmd) return error("BAD_REQUEST", 400);
        const configHash = await fingerprint(
          JSON.stringify([
            site,
            account.shopId,
            "npd_manual",
            user.id,
            user.email,
            "v1",
          ]),
        );
        const args = {
          p_user_id: user.id,
          p_slugs: cmd.appIds,
          p_total_minor: cmd.totalMinor,
          p_key: cmd.idempotencyKey,
          p_terms: cmd.termsVersion,
          p_config_hash: configHash,
        };
        // Only a finished order returns an empty list. The reservation RPC
        // compares the complete, freshly checked source snapshot under lock.
        const sources = await rpc<DriveSource[]>("tapli_sale_preflight", args);
        if (
          !Array.isArray(sources) ||
          (sources.length > 0 &&
            (sources.length !== cmd.appIds.length ||
              !(await checkSources(sources, env, fetcher))))
        )
          return error("CART_UNAVAILABLE", 409);
        sale = await rpc<Sale>("tapli_sale_reserve", {
          ...args,
          p_sources: sources,
        });
        if (
          !sale ||
          sale.configHash !== configHash ||
          sale.amountMinor !== cmd.totalMinor ||
          sale.items.length !== cmd.appIds.length
        )
          return error("CART_UNAVAILABLE", 409);
        if (sale.status === "pending_payment") {
          if (sources.length !== sale.items.length)
            return error("CART_UNAVAILABLE", 409);
          // The DB order ID, not a browser command ID, determines the provider
          // idempotency key. A repeat reconstructs the original hosted URL.
          const made = await provider.createPayment(
            {
              orderId: sale.orderId,
              items: sale.items,
              amountMinor: sale.amountMinor,
              customerEmail: "",
            },
            sale.orderId,
          );
          if (sale.paymentId && made.id !== sale.paymentId)
            throw new Error("BINDING_MISMATCH");
          const bound = await rpc<Sale>("tapli_sale_apply", {
            p_order_id: sale.orderId,
            p_payment_id: made.id,
            p_status: "pending",
          });
          if (bound?.orderId !== sale.orderId || bound.paymentId !== made.id)
            throw new Error("BINDING_MISMATCH");
          sale = bound;
          confirmationUrl = made.confirmationUrl;
        }
      } else {
        if (
          input.action !== "status" ||
          typeof input.orderId !== "string" ||
          !checkoutUuid.test(input.orderId)
        )
          return error("BAD_REQUEST", 400);
        sale = await rpc<Sale | null>("tapli_sale_lookup", {
          p_user_id: user.id,
          p_order_id: input.orderId,
          p_payment_id: null,
        });
        if (!sale || sale.orderId !== input.orderId)
          return error("ORDER_NOT_FOUND", 404);
      }
    }
    if (sale.paymentId) {
      const current = await provider.getPayment({
        orderId: sale.orderId,
        paymentId: sale.paymentId,
        amountMinor: sale.amountMinor,
      });
      if (notify && input.refund === true && !current.refundedMinor)
        return error("RETRY_NOTIFICATION", 503);
      const binding = {
        p_order_id: sale.orderId,
        p_payment_id: sale.paymentId,
      };
      const next =
        current.refundedMinor > 0
          ? await rpc<Sale>("tapli_sale_refund", {
              ...binding,
              p_refunded_minor: current.refundedMinor,
            })
          : await rpc<Sale>("tapli_sale_apply", {
              ...binding,
              p_status:
                current.status === "waiting_for_capture"
                  ? "pending"
                  : current.status,
            });
      if (
        !next ||
        next.orderId !== sale.orderId ||
        (!current.refundedMinor && next.paymentId !== sale.paymentId)
      )
        throw new Error("BINDING_MISMATCH");
      if (notify && current.status === "pending")
        return error("RETRY_NOTIFICATION", 503);
      sale = next;
    }
    if (notify) return reply({ ok: true });
    return reply({
      orderId: sale.orderId,
      status: sale.status,
      requiresAttention: sale.requiresAttention === true,
      confirmationUrl:
        sale.status === "pending_payment" ? confirmationUrl : null,
    });
  } catch (e) {
    if (e instanceof Error && e.message === "RESERVATION_REJECTED")
      return error("CART_UNAVAILABLE", 409);
    return error("CHECKOUT_UNAVAILABLE", 502);
  }
}

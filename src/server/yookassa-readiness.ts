// Configuration presence is not permission to accept money. The order transaction,
// customer fulfillment and event ledger must be connected before opening checkout.
const required = [
  "TAPLI_YOOKASSA_SHOP_ID",
  "TAPLI_YOOKASSA_SECRET_KEY",
  "TAPLI_YOOKASSA_MODE",
  "TAPLI_YOOKASSA_RECEIPT_MODE",
  "TAPLI_PUBLIC_ORIGIN",
] as const;
const fiscal = [
  "TAPLI_YOOKASSA_TAX_SYSTEM_CODE",
  "TAPLI_YOOKASSA_VAT_CODE",
  "TAPLI_YOOKASSA_PAYMENT_MODE",
] as const;

export function yookassaReadiness(env: NodeJS.ProcessEnv = process.env) {
  const receiptMode = env.TAPLI_YOOKASSA_RECEIPT_MODE?.trim();
  const names =
    receiptMode === "yookassa_54fz" ? [...required, ...fiscal] : required;
  const missing = names.filter((name) => !env[name]?.trim());
  const receiptConfigured =
    receiptMode === "yookassa_54fz" ||
    (receiptMode === "npd_my_tax" &&
      fiscal.every((name) => !env[name]?.trim()));
  return {
    enabled: false as const,
    provider: "yookassa" as const,
    providerConfigured: missing.length === 0 && receiptConfigured,
    pipelineConnected: false as const,
    code: "SALES_PIPELINE_NOT_CONNECTED" as const,
    missing,
  };
}

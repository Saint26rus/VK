// Configuration presence is not permission to accept money. The order transaction,
// customer fulfillment and event ledger must be connected before opening checkout.
const required = [
  "TAPLI_YOOKASSA_SHOP_ID",
  "TAPLI_YOOKASSA_SECRET_KEY",
  "TAPLI_YOOKASSA_MODE",
  "TAPLI_PUBLIC_ORIGIN",
] as const;

export function yookassaReadiness(env: NodeJS.ProcessEnv = process.env) {
  const receiptMode = env.TAPLI_YOOKASSA_RECEIPT_MODE;
  const missing: string[] = required.filter((name) => !env[name]?.trim());
  if (receiptMode !== "npd_manual" && receiptMode !== "54fz") {
    missing.push("TAPLI_YOOKASSA_RECEIPT_MODE");
  }
  if (receiptMode === "54fz") {
    for (const name of [
      "TAPLI_YOOKASSA_TAX_SYSTEM_CODE",
      "TAPLI_YOOKASSA_VAT_CODE",
      "TAPLI_YOOKASSA_PAYMENT_MODE",
    ]) {
      if (!env[name]?.trim()) missing.push(name);
    }
  }
  return {
    enabled: false as const,
    provider: "yookassa" as const,
    providerConfigured: missing.length === 0,
    pipelineConnected: false as const,
    code: "SALES_PIPELINE_NOT_CONNECTED" as const,
    missing,
  };
}

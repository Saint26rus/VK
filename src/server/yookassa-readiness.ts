// Credentials never leave the payment function. Probe only the merchant's
// settings, never a customer or a payment, and expose a closed set of states.
export type LiveAccount = { shopId: string; secretKey: string };

export function liveAccount(
  read: (key: string) => string | undefined,
): LiveAccount | null {
  const shopId = read("TAPLI_YOOKASSA_LIVE_SHOP_ID")?.trim();
  const secretKey = read("TAPLI_YOOKASSA_LIVE_SECRET_KEY")?.trim();
  if (
    !shopId ||
    !secretKey ||
    !/^[1-9]\d{0,19}$/.test(shopId) ||
    !/^live_[a-zA-Z0-9_-]{11,251}$/.test(secretKey)
  )
    return null;
  return { shopId, secretKey };
}

export async function verifyMerchant(
  account: LiveAccount,
  fetcher: typeof fetch = fetch,
) {
  try {
    const response = await fetcher("https://api.yookassa.ru/v3/me", {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization:
          "Basic " + btoa(account.shopId + ":" + account.secretKey),
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return response.status === 401 || response.status === 403
        ? "MERCHANT_REJECTED"
        : "PROVIDER_UNAVAILABLE";
    }
    const settings = await response.json();
    if (settings?.test !== false || settings.account_id !== account.shopId)
      return "MERCHANT_MISMATCH";
    if (
      settings.status !== "enabled" ||
      !Array.isArray(settings.payment_methods) ||
      !settings.payment_methods.length
    )
      return "MERCHANT_UNAVAILABLE";
    // This store issues its own professional-income-tax receipts in My Tax.
    if (
      settings.fiscalization?.enabled === true ||
      settings.fiscalization_enabled === true
    )
      return "RECEIPT_SETTINGS_MISMATCH";
    return "VERIFIED";
  } catch {
    return "PROVIDER_UNAVAILABLE";
  }
}

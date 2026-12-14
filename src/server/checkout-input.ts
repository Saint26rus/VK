export const checkoutUuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function cartCommand(input: unknown) {
  if (!input || typeof input !== "object" || Object.keys(input).length !== 4)
    return null;
  const { appIds, idempotencyKey, termsVersion, totalMinor } = input as Record<
    string,
    unknown
  >;
  if (
    !Array.isArray(appIds) ||
    appIds.length < 1 ||
    appIds.length > 44 ||
    !appIds.every(
      (id) => typeof id === "string" && /^[a-z0-9-]{1,90}$/.test(id),
    ) ||
    new Set(appIds).size !== appIds.length ||
    typeof idempotencyKey !== "string" ||
    !checkoutUuid.test(idempotencyKey) ||
    typeof termsVersion !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(termsVersion) ||
    typeof totalMinor !== "number" ||
    !Number.isSafeInteger(totalMinor) ||
    totalMinor < 1 ||
    totalMinor > 100000000
  )
    return null;
  return {
    appIds: [...appIds].sort() as string[],
    idempotencyKey,
    termsVersion,
    totalMinor,
  };
}

export async function readJson(
  request: Request,
  limit: number,
): Promise<unknown> {
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
      "application/json" ||
    Number(request.headers.get("content-length")) > limit
  )
    return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  try {
    const decoder = new TextDecoder("utf8", { fatal: true });
    let raw = "";
    let length = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      length += part.value.byteLength;
      if (length > limit) {
        await reader.cancel();
        return null;
      }
      raw += decoder.decode(part.value, { stream: true });
    }
    return JSON.parse(raw + decoder.decode());
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export function notificationId(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const { type, event, object } = value as Record<string, unknown>;
  if (type !== "notification" || !object || typeof object !== "object")
    return null;
  const { id, payment_id } = object as Record<string, unknown>;
  if (typeof id !== "string" || !checkoutUuid.test(id)) return null;
  if (
    event === "refund.succeeded" &&
    typeof payment_id === "string" &&
    checkoutUuid.test(payment_id)
  )
    return payment_id;
  if (
    event === "payment.succeeded" ||
    event === "payment.canceled" ||
    event === "payment.waiting_for_capture"
  )
    return id;
  return null;
}

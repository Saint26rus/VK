export type OwnerInstallStatus =
  | { enabled: true }
  | {
      enabled: false;
      reason:
        "SIGN_IN_REQUIRED" | "ACCESS_UNAVAILABLE" | "TEMPORARY_UNAVAILABLE";
    };

const unavailable: OwnerInstallStatus = {
  enabled: false,
  reason: "TEMPORARY_UNAVAILABLE",
};

async function readStatusBody(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Missing status response");
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 4096) {
        await reader.cancel();
        throw new Error("Invalid status response");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

/** A status check never creates a grant or an installation session. Only a
 * small, safe reason is returned; upstream bodies and exceptions stay private.
 */
export async function getOwnerInstallStatus({
  hasSession,
  getStatus,
}: {
  hasSession: boolean;
  getStatus(): Promise<Response>;
}): Promise<OwnerInstallStatus> {
  if (!hasSession) return { enabled: false, reason: "SIGN_IN_REQUIRED" };
  try {
    const response = await getStatus();
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 401)
        return { enabled: false, reason: "SIGN_IN_REQUIRED" };
      if (response.status === 403 || response.status === 404)
        return { enabled: false, reason: "ACCESS_UNAVAILABLE" };
      return unavailable;
    }
    const data = await readStatusBody(response);
    if (
      typeof data !== "object" ||
      data === null ||
      Array.isArray(data) ||
      !("enabled" in data) ||
      typeof data.enabled !== "boolean"
    )
      return unavailable;
    return data.enabled
      ? { enabled: true }
      : { enabled: false, reason: "ACCESS_UNAVAILABLE" };
  } catch {
    return unavailable;
  }
}

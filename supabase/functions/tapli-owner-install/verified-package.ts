// Bounded owner-pilot download. The approved revision is inspected by the
// caller; a missing Content-Length is allowed only after hashing all bytes.
const maxPilotBytes = 64 * 1024 * 1024;

type VerifiedPackage =
  | { ok: true; bytes: Uint8Array<ArrayBuffer> }
  | { ok: false; reason: string };

export async function readVerifiedPackage(
  response: Response,
  expectedSize: number,
  expectedSha256: string,
): Promise<VerifiedPackage> {
  const fail = (reason: string): VerifiedPackage => ({ ok: false, reason });
  const length = response.headers.get("content-length");
  if (
    !Number.isSafeInteger(expectedSize) ||
    expectedSize < 1 ||
    expectedSize > maxPilotBytes ||
    !/^[a-f0-9]{64}$/.test(expectedSha256) ||
    response.status !== 200 ||
    !response.body ||
    response.headers.has("content-range") ||
    (length !== null && length !== String(expectedSize))
  ) {
    await response.body?.cancel();
    return fail("PACKAGE_METADATA_INVALID");
  }

  const bytes = new Uint8Array(expectedSize);
  const reader = response.body.getReader();
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.length > bytes.length - offset) {
        await reader.cancel();
        return fail("PACKAGE_BODY_TOO_LARGE");
      }
      bytes.set(value, offset);
      offset += value.length;
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    return fail("PACKAGE_READ_FAILED");
  } finally {
    reader.releaseLock();
  }
  if (offset !== bytes.length) return fail("PACKAGE_BODY_TRUNCATED");

  const actual = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
  if (actual !== expectedSha256) return fail("PACKAGE_HASH_MISMATCH");
  return { ok: true, bytes };
}

// Streaming response for an already authorized, inspected, immutable Drive revision.
// The Drive reader verifies head revision, pinned revision, file size and SHA-256
// metadata before opening it. This module checks HTTP framing and byte counts;
// it does not claim to verify the cryptographic signature or hash streamed bytes.
type Interval = { start: number; end: number };

export function parsePackageRange(value: string, size: number): Interval | null {
  if (!Number.isSafeInteger(size) || size <= 0 || value.length > 100)
    return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) return null;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return null;
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
      start < 0 || start >= size || end < start) return null;
  return { start, end: Math.min(end, size - 1) };
}

export async function checkedPackageResponse(
  storage: Response,
  size: number,
  range: string | undefined,
  headers: Record<string, string>,
): Promise<Response | null> {
  const fail = async () => {
    await storage.body?.cancel().catch(() => undefined);
    return null;
  };
  if (!Number.isSafeInteger(size) || size <= 0) return fail();
  const interval = range === undefined ? { start: 0, end: size - 1 }
    : parsePackageRange(range, size);
  if (!interval) return fail();
  const length = interval.end - interval.start + 1;
  const expectedRange = `bytes ${interval.start}-${interval.end}/${size}`;
  if (!storage.body || storage.status !== (range === undefined ? 200 : 206) ||
      (storage.headers.has("content-encoding") && storage.headers.get("content-encoding") !== "identity") ||
      // A pinned revision can use chunked transfer without Content-Length.
      // Its expected size comes from inspected metadata; reject contradictions.
      (storage.headers.has("content-length") &&
        storage.headers.get("content-length") !== String(length)) ||
      (range === undefined ? storage.headers.has("content-range") :
        storage.headers.get("content-range") !== expectedRange)) return fail();

  // Pull from the upstream stream only when the downstream consumer is ready.
  // Never allocate a buffer of package size, and abort on short/oversized bodies.
  const reader = storage.body.getReader();
  let received = 0;
  let closed = false;
  function release() {
    if (!closed) {
      closed = true;
      reader.releaseLock();
    }
  }
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          release();
          if (received !== length) controller.error(new Error("PACKAGE_TRUNCATED"));
          else controller.close();
          return;
        }
        if (value.byteLength > length - received) {
          await reader.cancel().catch(() => undefined);
          release();
          controller.error(new Error("PACKAGE_TOO_LARGE"));
          return;
        }
        received += value.byteLength;
        controller.enqueue(value);
      } catch (error) {
        release();
        controller.error(error);
      }
    },
    async cancel(reason) {
      if (!closed) {
        try { await reader.cancel(reason); } finally { release(); }
      }
    },
  });
  const out = new Headers(headers);
  out.set("Content-Type", "application/octet-stream");
  out.set("Content-Length", String(length));
  out.set("Accept-Ranges", "bytes");
  if (range !== undefined) out.set("Content-Range", expectedRange);
  return new Response(stream, { status: range === undefined ? 200 : 206, headers: out });
}

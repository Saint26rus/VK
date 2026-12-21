export interface OwnerTestPayload {
  v: 1;
  purpose: "owner-installation-test";
  appId: string;
  bundleIdentifier: string;
  bundleVersion: string;
  manifestUrl: string;
  issuedAt: number;
  expiresAt: number;
}

const MAX_LIFETIME = 30 * 60 * 1000;
const fields = [
  "v",
  "purpose",
  "appId",
  "bundleIdentifier",
  "bundleVersion",
  "manifestUrl",
  "issuedAt",
  "expiresAt",
];

function decode(value: string, maximum: number): Uint8Array | null {
  if (!value || value.length > maximum || !/^[A-Za-z0-9_-]+$/.test(value))
    return null;
  try {
    const raw = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
    const canonical = btoa(raw)
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
    if (canonical !== value) return null;
    return Uint8Array.from(raw, (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
}

/** An owner diagnostic link, separate from customer authorization/entitlements.
 * Its signed payload travels only in the fragment, never in the page request.
 * The provider still enforces the actual lifetime of manifest/package URLs.
 */
export async function verifyOwnerTestLink(
  fragment: string,
  expectedAppId: string,
  publicJwk: JsonWebKey,
  now: number = Date.now(),
): Promise<OwnerTestPayload | null> {
  try {
    if (typeof fragment !== "string" || fragment.length > 12000) return null;
    const params = new URLSearchParams(fragment.replace(/^#/, ""));
    if ([...params.keys()].length !== 1 || !params.has("test")) return null;
    const parts = params.get("test")!.split(".");
    if (parts.length !== 2) return null;
    const bytes = decode(parts[0], 11000);
    const signature = decode(parts[1], 86);
    if (!bytes || !signature || signature.length !== 64) return null;
    if (
      publicJwk.kty !== "EC" ||
      publicJwk.crv !== "P-256" ||
      publicJwk.d !== undefined ||
      !publicJwk.x ||
      !publicJwk.y
    )
      return null;
    const key = await crypto.subtle.importKey(
      "jwk",
      publicJwk,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    if (
      !(await crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        key,
        signature as Uint8Array<ArrayBuffer>,
        bytes as Uint8Array<ArrayBuffer>,
      ))
    )
      return null;
    const data: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    const payload = data as Record<string, unknown>;
    if (
      Object.keys(payload).length !== fields.length ||
      Object.keys(payload).some((field) => !fields.includes(field)) ||
      payload.v !== 1 ||
      payload.purpose !== "owner-installation-test" ||
      payload.appId !== expectedAppId ||
      !/^[a-z0-9-]{1,60}$/.test(expectedAppId) ||
      typeof payload.bundleIdentifier !== "string" ||
      payload.bundleIdentifier.length > 255 ||
      !/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(payload.bundleIdentifier) ||
      typeof payload.bundleVersion !== "string" ||
      !payload.bundleVersion.trim() ||
      payload.bundleVersion.length > 64 ||
      /[\u0000-\u001f\u007f]/.test(payload.bundleVersion) ||
      typeof payload.manifestUrl !== "string" ||
      payload.manifestUrl.length > 4096 ||
      typeof payload.issuedAt !== "number" ||
      typeof payload.expiresAt !== "number" ||
      !Number.isSafeInteger(payload.issuedAt) ||
      !Number.isSafeInteger(payload.expiresAt) ||
      !Number.isSafeInteger(now) ||
      payload.issuedAt > now ||
      payload.expiresAt <= now ||
      payload.expiresAt <= payload.issuedAt ||
      payload.expiresAt - payload.issuedAt > MAX_LIFETIME
    )
      return null;
    const url = new URL(payload.manifestUrl);
    const providerExpiry = Date.parse(url.searchParams.get("se") || "");
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.hash ||
      !/^[a-z0-9-]+\.oaiusercontent\.com$/i.test(url.hostname) ||
      !/^\/files\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\/raw$/i.test(
        url.pathname,
      ) ||
      url.searchParams.getAll("se").length !== 1 ||
      !url.searchParams.get("sig") ||
      !Number.isFinite(providerExpiry) ||
      providerExpiry < payload.expiresAt
    )
      return null;
    return payload as unknown as OwnerTestPayload;
  } catch {
    // Never log a fragment, provider URL, signature or parser exception.
    return null;
  }
}

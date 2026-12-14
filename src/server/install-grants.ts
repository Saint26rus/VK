import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

export const MAX_INSTALL_SESSION_MS = 30 * 60 * 1000;
export type InstallScope = "manifest" | "download";
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function isOpaqueToken(value: unknown): value is string {
  return (
    typeof value === "string" &&
    tokenPattern.test(value) &&
    Buffer.from(value, "base64url").length === 32 &&
    Buffer.from(value, "base64url").toString("base64url") === value
  );
}

export function createManifestToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashInstallToken(token: string, scope: InstallScope): string {
  if (!isOpaqueToken(token) || (scope !== "manifest" && scope !== "download")) {
    throw new Error("Invalid installation credential");
  }
  return createHash("sha256")
    .update(`tapli-install:${scope}:`, "utf8")
    .update(token, "utf8")
    .digest("hex");
}

export interface InstallBinding {
  sessionId: string;
  userId: string;
  orderItemId: string;
  artifactId: string;
  keyVersion: string;
}

/** Recover the download credential without storing it in plaintext in the DB.
 * Key selection and all binding data must come from the trusted server session.
 */
export function deriveDownloadToken(
  manifestToken: string,
  binding: InstallBinding,
  key: Uint8Array,
): string {
  if (
    !isOpaqueToken(manifestToken) ||
    !binding ||
    typeof binding !== "object" ||
    !(key instanceof Uint8Array) ||
    key.byteLength < 32 ||
    ![
      binding.sessionId,
      binding.userId,
      binding.orderItemId,
      binding.artifactId,
    ].every((value) => typeof value === "string" && uuidPattern.test(value)) ||
    typeof binding.keyVersion !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/.test(binding.keyVersion)
  ) {
    throw new Error("Invalid installation binding");
  }
  const message = JSON.stringify([
    "tapli-install-download-v1",
    binding.sessionId,
    binding.userId,
    binding.orderItemId,
    binding.artifactId,
    binding.keyVersion,
    manifestToken,
  ]);
  return createHmac("sha256", key).update(message, "utf8").digest("base64url");
}

export interface InstallSession {
  id: string;
  userId: string;
  orderItemId: string;
  artifactId: string;
  manifestTokenHash: string;
  downloadTokenHash: string;
  issuedAt: number;
  expiresAt: number;
  revokedAt: number | null;
}
export interface InstallEntitlement {
  userId: string;
  orderItemId: string;
  appId: string;
  artifactId: string;
  kind: "purchase" | "trial";
  orderStatus: string;
  paidAt: number | null;
  trialClaimValid: boolean;
  fulfillmentStatus: string;
  accessStatus: string;
  accessIssuedAt: number;
  accessExpiresAt: number;
}
export interface InstallArtifact {
  id: string;
  appId: string;
  isAvailable: boolean;
  isDemo: boolean;
  verifiedAt: number | null;
  signingExpiresAt: number | null;
}

const timestamp = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** Policy only: no downloads, no one-use counter, no assertion of device identity.
 * Installer GET/HEAD/Range retries use the same session until expiry or revocation.
 * Fetch fresh DB state for every request. Never pass browser-provided claims here.
 */
export function canFetchInstallAsset({
  token,
  scope,
  session,
  entitlement,
  artifact,
  now,
}: {
  token: string;
  scope: InstallScope;
  session: InstallSession | null;
  entitlement: InstallEntitlement | null;
  artifact: InstallArtifact | null;
  now: number;
}): boolean {
  if (
    !session ||
    !entitlement ||
    !artifact ||
    !timestamp(now) ||
    !isOpaqueToken(token) ||
    (scope !== "manifest" && scope !== "download")
  )
    return false;
  if (
    ![
      session.id,
      session.userId,
      session.orderItemId,
      session.artifactId,
      entitlement.userId,
      entitlement.orderItemId,
      entitlement.appId,
      entitlement.artifactId,
      artifact.id,
      artifact.appId,
    ].every((value) => typeof value === "string" && uuidPattern.test(value))
  )
    return false;
  if (
    session.userId !== entitlement.userId ||
    session.orderItemId !== entitlement.orderItemId ||
    session.artifactId !== artifact.id ||
    entitlement.artifactId !== artifact.id ||
    entitlement.appId !== artifact.appId ||
    session.revokedAt !== null
  )
    return false;
  if (
    ![
      session.issuedAt,
      session.expiresAt,
      entitlement.accessIssuedAt,
      entitlement.accessExpiresAt,
      artifact.verifiedAt,
      artifact.signingExpiresAt,
    ].every(timestamp)
  )
    return false;
  if (
    session.issuedAt > now ||
    session.expiresAt <= now ||
    session.expiresAt - session.issuedAt > MAX_INSTALL_SESSION_MS ||
    session.expiresAt > entitlement.accessExpiresAt ||
    session.expiresAt > artifact.signingExpiresAt! ||
    entitlement.accessIssuedAt > now ||
    entitlement.accessExpiresAt <= now ||
    artifact.verifiedAt! > now ||
    artifact.signingExpiresAt! <= now
  )
    return false;
  if (
    entitlement.fulfillmentStatus !== "available" ||
    entitlement.accessStatus !== "active" ||
    artifact.isAvailable !== true ||
    artifact.isDemo !== false
  )
    return false;
  const purchase =
    entitlement.kind === "purchase" &&
    ["paid", "partially_refunded"].includes(entitlement.orderStatus) &&
    timestamp(entitlement.paidAt) &&
    entitlement.paidAt <= now;
  const trial =
    entitlement.kind === "trial" &&
    entitlement.orderStatus === "fulfilled" &&
    entitlement.paidAt === null &&
    entitlement.trialClaimValid === true;
  if (!purchase && !trial) return false;
  const storedHash =
    scope === "manifest"
      ? session.manifestTokenHash
      : session.downloadTokenHash;
  if (typeof storedHash !== "string" || !/^[0-9a-f]{64}$/.test(storedHash))
    return false;
  const calculatedHash = hashInstallToken(token, scope);
  return timingSafeEqual(
    Buffer.from(storedHash, "hex"),
    Buffer.from(calculatedHash, "hex"),
  );
}

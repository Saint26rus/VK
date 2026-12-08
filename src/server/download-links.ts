import { randomUUID } from "node:crypto";
import {
  canFetchInstallAsset,
  createManifestToken,
  deriveDownloadToken,
  hashInstallToken,
  isOpaqueToken,
  MAX_INSTALL_SESSION_MS,
  type InstallArtifact,
  type InstallEntitlement,
  type InstallScope,
  type InstallSession,
} from "./install-grants.ts";
import {
  buildInstallManifest,
  makeInstallUrl,
  makePackageUrl,
  type ManifestApp,
} from "./install-manifest.ts";

export type BoundItem = {
  entitlement: InstallEntitlement;
  artifact: InstallArtifact;
  app: ManifestApp;
};
type SessionRow = InstallSession & { keyVersion: string };
export type CurrentSession = BoundItem & { session: SessionRow };

export interface DeliveryRepository {
  /** Read just the pinned version for this authenticated owner and order item. */
  readItem(userId: string, orderItemId: string): Promise<BoundItem | null>;
  /** Must atomically recheck payment/trial, owner, artifact, expiry and revocation. */
  insertIfStillAuthorized(session: SessionRow): Promise<boolean>;
  /** Must read current order/access/artifact and the session together. */
  readByHash(scope: InstallScope, hash: string): Promise<CurrentSession | null>;
}

export interface DeliveryOptions {
  repository: DeliveryRepository;
  /** Exact trusted origin from deployment config, never from the Host header. */
  publicOrigin: string;
  currentKeyVersion: string;
  getKey(version: string): Uint8Array | undefined;
  now?(): number;
}

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function createDownloadLinks(options: DeliveryOptions) {
  const { repository, publicOrigin, currentKeyVersion, getKey } = options;
  // Validate configured origin at startup, before any session can be written.
  makeInstallUrl(publicOrigin, createManifestToken());
  if (!getKey(currentKeyVersion) || getKey(currentKeyVersion)!.byteLength < 32)
    throw new Error("Missing installation key");
  const now = options.now ?? Date.now;

  return {
    /** userId must come from the server-verified session, never the request body. */
    async issue(userId: string, orderItemId: string) {
      if (!uuid.test(userId) || !uuid.test(orderItemId)) return null;
      const item = await repository.readItem(userId, orderItemId);
      if (
        !item ||
        item.entitlement.userId !== userId ||
        item.entitlement.orderItemId !== orderItemId ||
        item.artifact.signingExpiresAt === null
      )
        return null;
      const issuedAt = now();
      const sessionId = randomUUID();
      const manifestTicket = createManifestToken();
      const key = getKey(currentKeyVersion);
      if (!key || key.byteLength < 32)
        throw new Error("Missing installation key");
      const artifactId = item.artifact.id;
      const downloadTicket = deriveDownloadToken(
        manifestTicket,
        {
          sessionId,
          userId,
          orderItemId,
          artifactId,
          keyVersion: currentKeyVersion,
        },
        key,
      );
      const session: SessionRow = {
        id: sessionId,
        userId,
        orderItemId,
        artifactId,
        keyVersion: currentKeyVersion,
        manifestTokenHash: hashInstallToken(manifestTicket, "manifest"),
        downloadTokenHash: hashInstallToken(downloadTicket, "download"),
        issuedAt,
        expiresAt: Math.min(
          issuedAt + MAX_INSTALL_SESSION_MS,
          item.artifact.signingExpiresAt,
          item.entitlement.accessExpiresAt,
        ),
        revokedAt: null,
      };
      if (
        !canFetchInstallAsset({
          token: manifestTicket,
          scope: "manifest",
          session,
          entitlement: item.entitlement,
          artifact: item.artifact,
          now: issuedAt,
        })
      )
        return null;
      const downloadUrl = makePackageUrl(publicOrigin, downloadTicket);
      // Do not mint unusable links for a malformed build record.
      buildInstallManifest(item.app, downloadUrl, publicOrigin);
      if (!(await repository.insertIfStillAuthorized(session))) return null;
      return {
        downloadUrl,
        installUrl: makeInstallUrl(publicOrigin, manifestTicket),
        expiresAt: session.expiresAt,
      };
    },

    async manifest(ticket: string) {
      if (!isOpaqueToken(ticket)) return null;
      const item = await repository.readByHash(
        "manifest",
        hashInstallToken(ticket, "manifest"),
      );
      if (
        !item ||
        !canFetchInstallAsset({
          ...item,
          token: ticket,
          scope: "manifest",
          now: now(),
        })
      )
        return null;
      const { session } = item;
      const key = getKey(session.keyVersion);
      if (!key || key.byteLength < 32) return null;
      const downloadTicket = deriveDownloadToken(
        ticket,
        {
          sessionId: session.id,
          userId: session.userId,
          orderItemId: session.orderItemId,
          artifactId: session.artifactId,
          keyVersion: session.keyVersion,
        },
        key,
      );
      if (
        !canFetchInstallAsset({
          ...item,
          token: downloadTicket,
          scope: "download",
          now: now(),
        })
      )
        return null;
      return buildInstallManifest(
        item.app,
        makePackageUrl(publicOrigin, downloadTicket),
        publicOrigin,
      );
    },

    /** Pass only this freshly authorized pinned artifact to the private storage adapter. */
    async authorizePackage(ticket: string) {
      if (!isOpaqueToken(ticket)) return null;
      const item = await repository.readByHash(
        "download",
        hashInstallToken(ticket, "download"),
      );
      return item &&
        canFetchInstallAsset({
          ...item,
          token: ticket,
          scope: "download",
          now: now(),
        })
        ? { artifactId: item.artifact.id }
        : null;
    },
  };
}

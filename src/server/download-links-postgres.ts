import type {
  BoundItem,
  CurrentSession,
  DeliveryRepository,
} from "./download-links.ts";

export interface PrivateDeliverySql {
  // The trusted connection must be on the server and use the reviewed private_delivery role.
  query<Row>(text: string, values: unknown[]): Promise<{ rows: Row[] }>;
}

type DbTime = string | Date;
type ItemRow = {
  user_id: string;
  order_item_id: string;
  artifact_id: string;
  app_id: string;
  kind: "trial" | "purchase";
  status: string;
  paid_at: DbTime | null;
  fulfillment_status: string;
  access_status: string;
  access_issued_at: DbTime;
  access_expires_at: DbTime;
  signing_valid_until: DbTime;
  verified_at: DbTime;
  bundle_identifier: string;
  bundle_version: string;
  app_name: string;
};
type SessionRow = ItemRow & {
  session_id: string;
  key_version: string;
  manifest_token_hash: string;
  download_token_hash: string;
  issued_at: DbTime;
  expires_at: DbTime;
  revoked_at: DbTime | null;
};

const millis = (time: DbTime) =>
  time instanceof Date ? time.getTime() : Date.parse(time);
const fields = `b.user_id,b.order_item_id,b.artifact_id,i.app_id,o.kind,o.status,o.paid_at,
  i.fulfillment_status,a.status as access_status,a.issued_at as access_issued_at,
  a.expires_at as access_expires_at,f.signing_valid_until,
  greatest(f.signature_verified_at,f.installation_verified_at) as verified_at,
  f.bundle_identifier,f.bundle_version,i.app_name`;
const joins = `join public.order_items i on i.id=b.order_item_id
  join public.orders o on o.id=i.order_id and o.user_id=b.user_id
  join public.installation_access a on a.order_item_id=i.id
  join private_delivery.artifacts f on f.id=b.artifact_id`;

function toBound(row: ItemRow): BoundItem {
  return {
    entitlement: {
      userId: row.user_id,
      orderItemId: row.order_item_id,
      appId: row.app_id,
      artifactId: row.artifact_id,
      kind: row.kind,
      orderStatus: row.status,
      paidAt: row.paid_at === null ? null : millis(row.paid_at),
      // A row is returned only after the SQL gate checks the active trial claim.
      trialClaimValid: row.kind === "trial",
      fulfillmentStatus: row.fulfillment_status,
      accessStatus: row.access_status,
      accessIssuedAt: millis(row.access_issued_at),
      accessExpiresAt: millis(row.access_expires_at),
    },
    artifact: {
      id: row.artifact_id,
      appId: row.app_id,
      isAvailable: true,
      isDemo: false,
      verifiedAt: millis(row.verified_at),
      signingExpiresAt: millis(row.signing_valid_until),
    },
    app: {
      title: row.app_name,
      bundleIdentifier: row.bundle_identifier,
      bundleVersion: row.bundle_version,
    },
  };
}

export function postgresDownloadLinks(
  sql: PrivateDeliverySql,
): DeliveryRepository {
  return {
    async readItem(userId, orderItemId) {
      const { rows } = await sql.query<ItemRow>(
        `select ${fields}
        from private_delivery.entitlement_artifacts b ${joins}
        cross join lateral private_delivery.current_entitlement(b.user_id,b.order_item_id,b.artifact_id) e
        where b.user_id=$1 and b.order_item_id=$2`,
        [userId, orderItemId],
      );
      return rows[0] ? toBound(rows[0]) : null;
    },
    async insertIfStillAuthorized(s) {
      try {
        const { rows } = await sql.query<{ id: string }>(
          `insert into private_delivery.install_sessions
          (id,user_id,order_item_id,artifact_id,key_version,manifest_token_hash,download_token_hash,issued_at,expires_at)
          select $1,b.user_id,b.order_item_id,b.artifact_id,$5,$6,$7,$8,$9
          from private_delivery.entitlement_artifacts b
          cross join lateral private_delivery.current_entitlement(b.user_id,b.order_item_id,b.artifact_id) e
          where b.user_id=$2 and b.order_item_id=$3 and b.artifact_id=$4
            and $9::timestamptz <= e.access_expires_at and $9::timestamptz <= e.signing_valid_until
          returning id`,
          [
            s.id,
            s.userId,
            s.orderItemId,
            s.artifactId,
            s.keyVersion,
            s.manifestTokenHash,
            s.downloadTokenHash,
            new Date(s.issuedAt),
            new Date(s.expiresAt),
          ],
        );
        return rows.length === 1;
      } catch (error) {
        if (
          error instanceof Error &&
          [
            "DELIVERY_ENTITLEMENT_OR_ARTIFACT_NOT_READY",
            "INSTALL_SESSION_LIFETIME_INVALID",
          ].includes(error.message)
        )
          return false;
        throw error;
      }
    },
    async readByHash(scope, hash): Promise<CurrentSession | null> {
      // Only a fixed column name is selected; user inputs remain SQL parameters.
      if (scope !== "manifest" && scope !== "download") return null;
      const column =
        scope === "manifest" ? "manifest_token_hash" : "download_token_hash";
      const { rows } = await sql.query<SessionRow>(
        `select ${fields}, s.id as session_id,
        s.key_version,s.manifest_token_hash,s.download_token_hash,s.issued_at,s.expires_at,s.revoked_at
        from private_delivery.install_sessions s
        join private_delivery.entitlement_artifacts b on b.order_item_id=s.order_item_id
          and b.user_id=s.user_id and b.artifact_id=s.artifact_id
        ${joins}
        cross join lateral private_delivery.authorized_session(s.id,$2,$1) e
        where s.${column}=$1`,
        [hash, scope],
      );
      const row = rows[0];
      if (!row) return null;
      return {
        ...toBound(row),
        session: {
          id: row.session_id,
          userId: row.user_id,
          orderItemId: row.order_item_id,
          artifactId: row.artifact_id,
          keyVersion: row.key_version,
          manifestTokenHash: row.manifest_token_hash,
          downloadTokenHash: row.download_token_hash,
          issuedAt: millis(row.issued_at),
          expiresAt: millis(row.expires_at),
          revokedAt: row.revoked_at === null ? null : millis(row.revoked_at),
        },
      };
    },
  };
}

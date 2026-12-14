// Read only server-side secrets. A JSON credential, if supplied, takes precedence.
export function readDriveConfig(env: (name: string) => string | undefined): DriveConfig {
  const folderId = env("TAPLI_DRIVE_FOLDER_ID");
  const raw = env("TAPLI_DRIVE_SERVICE_ACCOUNT_JSON");
  let clientEmail = env("TAPLI_DRIVE_CLIENT_EMAIL");
  let privateKey = env("TAPLI_DRIVE_PRIVATE_KEY");
  if (raw !== undefined) {
    if (raw.length > 20000) throw new Error("DRIVE_SERVICE_ACCOUNT_JSON_INVALID");
    let credential;
    try {
      credential = JSON.parse(raw.trim().replace(/^\uFEFF/, ""));
    } catch {
      throw new Error("DRIVE_SERVICE_ACCOUNT_JSON_INVALID");
    }
    if (!credential || credential.type !== "service_account" ||
        typeof credential.client_email !== "string" ||
        typeof credential.private_key !== "string" ||
        credential.token_uri !== "https://oauth2.googleapis.com/token")
      throw new Error("DRIVE_SERVICE_ACCOUNT_JSON_INVALID");
    clientEmail = credential.client_email;
    privateKey = credential.private_key;
    const configuredEmail = env("TAPLI_DRIVE_CLIENT_EMAIL");
    if (configuredEmail && configuredEmail !== clientEmail)
      throw new Error("DRIVE_CLIENT_EMAIL_MISMATCH");
  }
  if (!folderId || !clientEmail || !privateKey)
    throw new Error("DRIVE_CONFIG_MISSING");
  return { folderId, clientEmail, privateKey };
}

// Server-only Drive reader. No public links, user OAuth tokens or mutable-head fallback.
export type DriveConfig = { folderId: string; clientEmail: string; privateKey: string };
export type DriveSource = {
  folder_id: string;
  file_id: string;
  revision_id: string;
  byte_size: number;
  content_sha256: string;
};
const id = /^[A-Za-z0-9_-]{10,200}$/;
const revision = /^[A-Za-z0-9_-]{1,200}$/;
const encoder = new TextEncoder();
const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");

export function createDriveReader(config: DriveConfig, fetcher: typeof fetch = fetch) {
  if (!id.test(config.folderId) ||
      !/^[^\s@]+@[^\s@]+\.iam\.gserviceaccount\.com$/.test(config.clientEmail))
    throw new Error("DRIVE_CONFIG_INVALID");
  let cached: { token: string; expires: number } | undefined;
  async function accessToken() {
    if (cached && cached.expires > Date.now() + 60_000) return cached.token;
    const pem = config.privateKey.replace(/\\n/g, "\n").trim();
    if (!pem.startsWith("-----BEGIN PRIVATE KEY-----") || !pem.endsWith("-----END PRIVATE KEY-----"))
      throw new Error("DRIVE_CONFIG_INVALID");
    const raw = Uint8Array.from(atob(pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "")), c => c.charCodeAt(0));
    const key = await crypto.subtle.importKey("pkcs8", raw, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
    const now = Math.floor(Date.now() / 1000);
    const audience = "https://oauth2.googleapis.com/token";
    const encode = (v: unknown) => base64url(encoder.encode(JSON.stringify(v)));
    const message = encode({ alg: "RS256", typ: "JWT" }) + "." + encode({
      iss: config.clientEmail, scope: "https://www.googleapis.com/auth/drive.readonly",
      aud: audience, iat: now, exp: now + 3600,
    });
    const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, encoder.encode(message));
    const response = await fetcher(audience, {
      method: "POST",
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: message + "." + base64url(new Uint8Array(signature)) }),
      redirect: "error", signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error("DRIVE_AUTH_UNAVAILABLE");
    const data = await response.json();
    if (typeof data.access_token !== "string" || !data.access_token ||
        !Number.isFinite(data.expires_in) || data.expires_in <= 0)
      throw new Error("DRIVE_AUTH_UNAVAILABLE");
    cached = { token: data.access_token, expires: Date.now() + Math.min(data.expires_in, 3600) * 1000 };
    return cached.token;
  }
  function valid(source: DriveSource) {
    return source.folder_id === config.folderId && id.test(source.file_id) &&
      revision.test(source.revision_id) && /^[a-f0-9]{64}$/.test(source.content_sha256) &&
      Number.isSafeInteger(source.byte_size) && source.byte_size > 0;
  }
  const fileUrl = (source: DriveSource) => "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(source.file_id);
  const revisionUrl = (source: DriveSource) => fileUrl(source) + "/revisions/" + encodeURIComponent(source.revision_id);
  async function get(url: string, range?: string, timeout = 8000) {
    return fetcher(url, {
      headers: { Authorization: "Bearer " + await accessToken(), ...(range ? { Range: range } : {}) },
      redirect: "error", signal: AbortSignal.timeout(timeout), cache: "no-store",
    });
  }
  async function inspect(source: DriveSource) {
    if (!valid(source)) return false;
    const meta = await get(fileUrl(source) + "?fields=id,parents,trashed,size,sha256Checksum,headRevisionId,capabilities(canDownload)");
    if (!meta.ok) return false;
    const file = await meta.json();
    if (file.id !== source.file_id || file.trashed !== false ||
        !Array.isArray(file.parents) || !file.parents.includes(config.folderId) ||
        file.capabilities?.canDownload !== true ||
        file.headRevisionId !== source.revision_id ||
        file.size !== String(source.byte_size) ||
        file.sha256Checksum !== source.content_sha256) return false;
    const r = await get(revisionUrl(source) + "?fields=id,keepForever,size");
    if (!r.ok) return false;
    const rev = await r.json();
    return rev.id === source.revision_id && rev.keepForever === true && rev.size === String(source.byte_size);
  }
  async function open(source: DriveSource, range?: string) {
    if (!(await inspect(source))) return null;
    // The pinned revision, never files.get?alt=media. Replacing the head fails closed.
    return get(revisionUrl(source) + "?alt=media", range, 120_000);
  }
  async function available(source: DriveSource) {
    const r = await open(source, "bytes=0-0");
    if (!r) return false;
    const ok = r.status === 206 && r.headers.get("content-range") === "bytes 0-0/" + source.byte_size;
    await r.body?.cancel();
    return ok;
  }
  // Only for the isolated text diagnostic, never for approved app binaries.
  async function readPilotText(source: {
    folder_id: string; file_id: string; content_sha256: string;
  }) {
    if (source.folder_id !== config.folderId || !id.test(source.file_id) ||
        !/^[a-f0-9]{64}$/.test(source.content_sha256)) return null;
    const url = "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(source.file_id);
    const meta = await get(url + "?fields=id,parents,trashed,size,sha256Checksum,mimeType,capabilities(canDownload)");
    if (!meta.ok) return null;
    const file = await meta.json();
    if (file.id !== source.file_id || file.trashed !== false ||
        !Array.isArray(file.parents) || !file.parents.includes(config.folderId) ||
        file.mimeType !== "text/plain" || file.size !== "85" ||
        file.sha256Checksum !== source.content_sha256 ||
        file.capabilities?.canDownload !== true) return null;
    const response = await get(url + "?alt=media");
    if (response.status !== 200 || response.headers.get("content-length") !== "85" || !response.body) {
      await response.body?.cancel();
      return null;
    }
    const reader = response.body.getReader();
    const bytes = new Uint8Array(85);
    let offset = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (offset + value.length > bytes.length) {
          await reader.cancel();
          return null;
        }
        bytes.set(value, offset);
        offset += value.length;
      }
    } finally { reader.releaseLock(); }
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("");
    return offset === bytes.length && hash === source.content_sha256 ? bytes : null;
  }
  return { valid, inspect, open, available, readPilotText };
}

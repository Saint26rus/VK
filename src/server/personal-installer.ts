import type { NextRequest } from "next/server";
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  statfs,
  open,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { LEGAL_VERSION } from "../lib/legal-version.ts";
import { createBuyerAuthenticator } from "./buyer-auth.ts";
import {
  readPersonalIpaMetadata,
  type PersonalIpaMetadata,
} from "./personal-ipa-metadata.ts";

export const PERSONAL_INSTALL_LIMITS = {
  maxFileBytes: 1_000_000_000,
  chunkBytes: 8 * 1024 * 1024,
  retentionMinutes: 60,
  ticketMinutes: 15,
  termsVersion: LEGAL_VERSION,
} as const;
const MAX_RESERVED = 2_000_000_000;
const HEADROOM = 256 * 1024 * 1024;
const MAX_UPLOADS = 32;
const MAX_TRANSFERS = 8;
const MAX_QUEUED = 64;
const OWNER = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const ID = /^[a-f0-9]{32}$/;
const TICKET = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
const commonHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};
type State = {
  id: string;
  owner: string;
  fileName: string;
  size: number;
  received: number;
  createdAt: number;
  expiresAt: number;
  status: "uploading" | "ready";
  metadata?: PersonalIpaMetadata;
  manifestTicket?: string;
  ticketExpiresAt?: number;
  consent: { version: string; acceptedAt: number };
};
export type PersonalUpload = {
  id: string;
  fileName: string;
  size: number;
  received: number;
  status: "uploading" | "ready";
  expiresAt: string;
  metadata?: PersonalIpaMetadata;
  installUrl?: string;
  ticketExpiresAt?: string;
};
export class PersonalInstallerError extends Error {
  code: string;
  status: number;
  constructor(code: string, status = 400) {
    super(code);
    this.code = code;
    this.status = status;
  }
}
function fail(code: string, status = 400): never {
  throw new PersonalInstallerError(code, status);
}
const digest = (value: string) => createHash("sha256").update(value).digest();
const packageTicket = (manifest: string) =>
  createHash("sha256")
    .update("tapli-personal-package-v1:" + manifest)
    .digest("base64url");
const ticketMatches = (a: string, b: string) =>
  timingSafeEqual(digest(a), digest(b));
const lockKey = Symbol.for("tapli.personal-installer.locks");
type LockState = { promise: Promise<unknown>; queued: number };
type LockGlobal = typeof globalThis & { [lockKey]?: Map<string, LockState> };
const locks = ((globalThis as LockGlobal)[lockKey] ??= new Map());
const transferKey = Symbol.for("tapli.personal-installer.transfers");
type TransferGlobal = typeof globalThis & {
  [transferKey]?: Map<string, number>;
};
const transfers = ((globalThis as TransferGlobal)[transferKey] ??= new Map());

function serialize<T>(key: string, action: () => Promise<T>): Promise<T> {
  const previous = locks.get(key);
  if ((previous?.queued ?? 0) >= MAX_QUEUED)
    return Promise.reject(new PersonalInstallerError("BUSY", 429));
  const state: LockState = {
    promise: Promise.resolve(),
    queued: (previous?.queued ?? 0) + 1,
  };
  const next = (previous?.promise ?? Promise.resolve())
    .catch(() => undefined)
    .then(action);
  state.promise = next.catch(() => undefined);
  locks.set(key, state);
  void next
    .finally(() => {
      const current = locks.get(key);
      if (current === state) locks.delete(key);
      else if (current) current.queued--;
    })
    .catch(() => undefined);
  return next;
}
function readDeadline<T>(milliseconds: number, code: string) {
  let timeout: ReturnType<typeof setTimeout>;
  const promise = new Promise<T>((_, reject) => {
    timeout = setTimeout(
      () => reject(new PersonalInstallerError(code, 408)),
      milliseconds,
    );
    timeout.unref?.();
  });
  return { promise, clear: () => clearTimeout(timeout!) };
}

function safeOrigin(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.origin !== value ||
    url.username ||
    url.password
  )
    throw new Error("Invalid installer origin");
  return value;
}
function manifestUrl(origin: string, ticket: string) {
  return origin + "/api/installer/manifest.plist?ticket=" + ticket;
}
function installUrl(origin: string, ticket: string) {
  return (
    "itms-services://?action=download-manifest&url=" +
    encodeURIComponent(manifestUrl(origin, ticket))
  );
}
function fileName(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length > 180 ||
    !/\.ipa$/i.test(value) ||
    /[\\/\u0000-\u001f\u007f]/.test(value) ||
    value.startsWith(".")
  )
    fail("INVALID_FILE");
  return value.normalize("NFC");
}
function validState(value: unknown): value is State {
  if (!value || typeof value !== "object") return false;
  const s = value as State;
  return (
    ID.test(s.id) &&
    typeof s.owner === "string" &&
    /^[a-f0-9-]{36}$/i.test(s.owner) &&
    typeof s.fileName === "string" &&
    s.fileName.length <= 180 &&
    Number.isSafeInteger(s.size) &&
    s.size > 21 &&
    s.size <= PERSONAL_INSTALL_LIMITS.maxFileBytes &&
    Number.isSafeInteger(s.received) &&
    s.received >= 0 &&
    s.received <= s.size &&
    Number.isSafeInteger(s.createdAt) &&
    Number.isSafeInteger(s.expiresAt) &&
    s.expiresAt > s.createdAt &&
    ["uploading", "ready"].includes(s.status) &&
    // Keep existing temporary uploads readable until their original expiry.
    // start() requires the current version for every new upload.
    (s.consent?.version === LEGAL_VERSION ||
      s.consent?.version === "2026-12-11") &&
    (s.manifestTicket === undefined || TICKET.test(s.manifestTicket)) &&
    (s.ticketExpiresAt === undefined || Number.isSafeInteger(s.ticketExpiresAt))
  );
}

/** Private, temporary single-instance spool. Never writes under public/. */
export function createPersonalInstaller(options: {
  directory: string;
  origin: string;
  readMetadata?: (path: string) => Promise<PersonalIpaMetadata>;
  readTimeoutMs?: number;
  now?: () => number;
  availableBytes?: () => Promise<number>;
}) {
  const directory = resolve(options.directory);
  const publicDirectory = join(process.cwd(), "public");
  if (
    directory === resolve(sep) ||
    directory === process.cwd() ||
    directory === publicDirectory ||
    directory.startsWith(publicDirectory + sep)
  )
    throw new Error("Installer storage must be private");
  const origin = safeOrigin(options.origin);
  const now = options.now ?? Date.now;
  const readMetadata = options.readMetadata ?? readPersonalIpaMetadata;
  const dataPath = (id: string) => join(directory, id + ".ipa");
  const statePath = (id: string) => join(directory, id + ".json");
  async function save(s: State) {
    const temporary =
      statePath(s.id) + "." + randomBytes(8).toString("hex") + ".tmp";
    const handle = await open(temporary, "wx", 0o600);
    try {
      await handle.writeFile(JSON.stringify(s));
      await handle.close();
      await rename(temporary, statePath(s.id));
    } catch (error) {
      await handle.close().catch(() => undefined);
      await rm(temporary, { force: true });
      throw error;
    }
  }
  async function erase(s: State) {
    await rm(statePath(s.id), { force: true });
    await rm(dataPath(s.id), { force: true });
  }
  async function states() {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const rows: State[] = [];
    const names = await readdir(directory);
    for (const name of names) {
      if (!/^[a-f0-9]{32}\.json$/.test(name)) continue;
      try {
        const path = join(directory, name);
        if ((await stat(path)).size > 8192) continue;
        const s: unknown = JSON.parse(await readFile(path, "utf8"));
        if (!validState(s) || name !== s.id + ".json") continue;
        if (s.expiresAt <= now()) {
          await erase(s);
          continue;
        }
        const info = await stat(dataPath(s.id)).catch(() => null);
        if (!info || !info.isFile() || info.size !== s.received) {
          await erase(s);
          continue;
        }
        rows.push(s);
      } catch {
        /* Corrupt/foreign files are never interpreted as an installation. */
      }
    }
    // A restart may leave a file between its data write and atomic state save.
    // Only our exact generated names are eligible; unknown files are untouched.
    const liveIds = new Set(rows.map((s) => s.id));
    for (const name of names) {
      const match =
        /^([a-f0-9]{32})(?:\.ipa|\.json|\.json\.[a-f0-9]{16}\.tmp|\.chunk\.[a-f0-9]{16}\.tmp)$/.exec(
          name,
        );
      if (!match || liveIds.has(match[1])) continue;
      try {
        const path = join(directory, name);
        const info = await stat(path);
        if (
          info.isFile() &&
          info.mtimeMs + PERSONAL_INSTALL_LIMITS.retentionMinutes * 60_000 <=
            now()
        )
          await rm(path, { force: true });
      } catch {
        /* Concurrent removal is harmless. */
      }
    }
    return rows;
  }
  function locked<T>(action: (rows: State[]) => Promise<T>): Promise<T> {
    return serialize(directory, async () => action(await states()));
  }
  function publicState(s: State): PersonalUpload {
    const active =
      s.manifestTicket && s.ticketExpiresAt && s.ticketExpiresAt > now();
    return {
      id: s.id,
      fileName: s.fileName,
      size: s.size,
      received: s.received,
      status: s.status,
      expiresAt: new Date(s.expiresAt).toISOString(),
      ...(s.metadata ? { metadata: s.metadata } : {}),
      ...(active
        ? {
            installUrl: installUrl(origin, s.manifestTicket!),
            ticketExpiresAt: new Date(s.ticketExpiresAt!).toISOString(),
          }
        : {}),
    };
  }
  function owned(rows: State[], owner: string, id: string) {
    if (!ID.test(id)) return fail("UPLOAD_NOT_FOUND", 404);
    return (
      rows.find((s) => s.id === id && s.owner === owner) ??
      fail("UPLOAD_NOT_FOUND", 404)
    );
  }
  return {
    status(owner: string) {
      return locked(async (rows) => {
        const s = rows.find((row) => row.owner === owner);
        return s ? publicState(s) : null;
      });
    },
    start(
      owner: string,
      input: {
        fileName: unknown;
        size: unknown;
        accepted: unknown;
        termsVersion: unknown;
        replace?: unknown;
      },
    ) {
      return locked(async (rows) => {
        if (!OWNER.test(owner)) fail("SIGN_IN_REQUIRED", 401);
        const name = fileName(input.fileName);
        if (
          !Number.isSafeInteger(input.size) ||
          (input.size as number) < 22 ||
          (input.size as number) > PERSONAL_INSTALL_LIMITS.maxFileBytes
        )
          fail("FILE_TOO_LARGE", 413);
        if (
          input.accepted !== true ||
          input.termsVersion !== PERSONAL_INSTALL_LIMITS.termsVersion
        )
          fail("TERMS_REQUIRED");
        const old = rows.find((s) => s.owner === owner);
        if (old && input.replace !== true) fail("UPLOAD_EXISTS", 409);
        const others = rows.filter((s) => s !== old);
        if (others.length >= MAX_UPLOADS) fail("STORAGE_BUSY", 507);
        const size = input.size as number;
        if (others.reduce((sum, s) => sum + s.size, 0) + size > MAX_RESERVED)
          fail("STORAGE_BUSY", 507);
        const available = options.availableBytes
          ? await options.availableBytes()
          : await statfs(directory).then((s) => s.bsize * s.bavail);
        const outstanding = others.reduce(
          (sum, s) => sum + s.size - s.received,
          0,
        );
        if (available + (old?.received ?? 0) < size + outstanding + HEADROOM)
          fail("STORAGE_BUSY", 507);
        const createdAt = now();
        const s: State = {
          id: randomBytes(16).toString("hex"),
          owner,
          fileName: name,
          size,
          received: 0,
          createdAt,
          expiresAt:
            createdAt + PERSONAL_INSTALL_LIMITS.retentionMinutes * 60_000,
          status: "uploading",
          consent: {
            version: PERSONAL_INSTALL_LIMITS.termsVersion,
            acceptedAt: createdAt,
          },
        };
        const handle = await open(dataPath(s.id), "wx", 0o600);
        await handle.close();
        try {
          await save(s);
        } catch (error) {
          await rm(dataPath(s.id), { force: true });
          throw error;
        }
        if (old) await erase(old);
        return publicState(s);
      });
    },
    append(
      owner: string,
      id: string,
      offset: number,
      body: ReadableStream<Uint8Array> | null,
      declaredLength: number | null,
    ) {
      if (!ID.test(id))
        return Promise.reject(
          new PersonalInstallerError("UPLOAD_NOT_FOUND", 404),
        );
      // Reject a concurrent chunk rather than queuing an unread HTTP body.
      const key = directory + ":chunk:" + id;
      if (locks.has(key))
        return Promise.reject(new PersonalInstallerError("BUSY", 409));
      return serialize(key, async () => {
        const initial = await locked(async (rows) => ({
          ...owned(rows, owner, id),
        }));
        if (
          initial.status !== "uploading" ||
          !Number.isSafeInteger(offset) ||
          offset !== initial.received
        )
          fail("OFFSET_MISMATCH", 409);
        const expected = Math.min(
          PERSONAL_INSTALL_LIMITS.chunkBytes,
          initial.size - initial.received,
        );
        if (
          !body ||
          expected <= 0 ||
          (declaredLength !== null && declaredLength !== expected)
        )
          fail("INVALID_CHUNK");
        if ((transfers.get(directory) ?? 0) >= MAX_TRANSFERS) fail("BUSY", 429);
        transfers.set(directory, (transfers.get(directory) ?? 0) + 1);
        const temporary = join(
          directory,
          id + ".chunk." + randomBytes(8).toString("hex") + ".tmp",
        );
        let handle;
        let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
        const deadline = readDeadline<ReadableStreamReadResult<Uint8Array>>(
          options.readTimeoutMs ?? 90_000,
          "UPLOAD_TIMEOUT",
        );
        try {
          handle = await open(temporary, "wx", 0o600);
          reader = body!.getReader();
          let length = 0;
          while (true) {
            const result = await Promise.race([
              reader.read(),
              deadline.promise,
            ]);
            if (result.done) break;
            if (
              !(result.value instanceof Uint8Array) ||
              result.value.length > expected - length
            )
              fail("INVALID_CHUNK");
            let written = 0;
            while (written < result.value.length) {
              const resultWrite = await handle.write(
                result.value,
                written,
                result.value.length - written,
                length + written,
              );
              if (!resultWrite.bytesWritten) fail("STORAGE_BUSY", 507);
              written += resultWrite.bytesWritten;
            }
            length += result.value.length;
          }
          if (length !== expected) fail("INVALID_CHUNK");
          await handle.close();
          handle = undefined;
          return await locked(async (rows) => {
            const s = owned(rows, owner, id);
            if (s.status !== "uploading" || s.received !== offset)
              fail("OFFSET_MISMATCH", 409);
            const bytes = await readFile(temporary); // At most one bounded 8 MiB chunk under the commit lock.
            if (bytes.length !== expected) fail("INVALID_CHUNK");
            const destination = await open(dataPath(id), "r+");
            try {
              let written = 0;
              while (written < bytes.length) {
                const result = await destination.write(
                  bytes,
                  written,
                  bytes.length - written,
                  offset + written,
                );
                if (!result.bytesWritten) fail("STORAGE_BUSY", 507);
                written += result.bytesWritten;
              }
              s.received += expected;
              try {
                await save(s);
              } catch (error) {
                s.received -= expected;
                throw error;
              }
              return publicState(s);
            } catch (error) {
              await destination.truncate(offset);
              throw error;
            } finally {
              await destination.close();
            }
          });
        } finally {
          deadline.clear();
          if (reader) {
            void reader.cancel().catch(() => undefined);
            reader.releaseLock();
          }
          await handle?.close().catch(() => undefined);
          await rm(temporary, { force: true });
          const count = (transfers.get(directory) ?? 1) - 1;
          if (count) transfers.set(directory, count);
          else transfers.delete(directory);
        }
      });
    },
    prepare(owner: string, id: string) {
      return locked(async (rows) => {
        const s = owned(rows, owner, id);
        if (s.received !== s.size) fail("UPLOAD_INCOMPLETE", 409);
        if (!s.metadata) {
          try {
            s.metadata = await readMetadata(dataPath(s.id));
          } catch {
            fail("IPA_INVALID", 422);
          }
        }
        if (s.expiresAt <= now()) {
          await erase(s);
          fail("UPLOAD_NOT_FOUND", 404);
        }
        s.status = "ready";
        s.manifestTicket = randomBytes(32).toString("base64url");
        s.ticketExpiresAt = Math.min(
          s.expiresAt,
          now() + PERSONAL_INSTALL_LIMITS.ticketMinutes * 60_000,
        );
        await save(s);
        return publicState(s);
      });
    },
    remove(owner: string, id: string) {
      return locked(async (rows) => {
        await erase(owned(rows, owner, id));
      });
    },
    asset(scope: "manifest" | "package", ticket: string) {
      return locked(async (rows) => {
        if (!TICKET.test(ticket)) return null;
        const s = rows.find(
          (row) =>
            row.status === "ready" &&
            row.manifestTicket &&
            row.metadata &&
            row.ticketExpiresAt &&
            row.ticketExpiresAt > now() &&
            ticketMatches(
              ticket,
              scope === "manifest"
                ? row.manifestTicket
                : packageTicket(row.manifestTicket),
            ),
        );
        if (!s?.metadata || !s.manifestTicket) return null;
        return {
          path: dataPath(s.id),
          size: s.size,
          metadata: s.metadata,
          packageUrl:
            origin +
            "/api/installer/package.ipa?ticket=" +
            packageTicket(s.manifestTicket),
        };
      });
    },
  };
}

function config() {
  if (
    process.env.TAPLI_PERSONAL_INSTALL_ENABLED !== "true" ||
    process.env.TAPLI_AUTH_ENABLED !== "true"
  )
    return null;
  const projectUrl = process.env.TAPLI_SUPABASE_URL;
  const publishableKey = process.env.TAPLI_SUPABASE_PUBLISHABLE_KEY;
  const origin = process.env.TAPLI_PUBLIC_ORIGIN;
  if (!projectUrl || !publishableKey || !origin) return null;
  try {
    safeOrigin(origin);
    return {
      origin,
      authenticate: createBuyerAuthenticator({ projectUrl, publishableKey }),
      core: createPersonalInstaller({
        origin,
        directory:
          process.env.TAPLI_INSTALLER_DIRECTORY ||
          join(tmpdir(), "tapli-private-installer"),
      }),
    };
  } catch {
    return null;
  }
}
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: commonHeaders });
async function actor(
  request: NextRequest,
  cfg: NonNullable<ReturnType<typeof config>>,
) {
  const token = request.cookies.get("__Host-tapli-buyer")?.value;
  const user = token
    ? await cfg.authenticate(
        new Request(cfg.origin, {
          headers: { authorization: "Bearer " + token },
        }),
      )
    : null;
  if (!user) fail("SIGN_IN_REQUIRED", 401);
  if (
    process.env.TAPLI_SIGNUP_ENABLED !== "true" &&
    user !== process.env.TAPLI_AUTH_PILOT_USER_ID
  )
    fail("ACCESS_UNAVAILABLE", 403);
  return user;
}
async function guarded(
  request: NextRequest,
  action: (
    cfg: NonNullable<ReturnType<typeof config>>,
    owner: string,
  ) => Promise<Response>,
) {
  const cfg = config();
  if (!cfg) return json({ code: "INSTALLER_UNAVAILABLE" }, 503);
  if (request.method !== "GET" && request.headers.get("origin") !== cfg.origin)
    return json({ code: "INVALID_REQUEST" }, 403);
  try {
    return await action(cfg, await actor(request, cfg));
  } catch (error) {
    if (error instanceof PersonalInstallerError)
      return json({ code: error.code }, error.status);
    return json({ code: "INSTALLER_UNAVAILABLE" }, 503);
  }
}
async function inputJson(request: NextRequest) {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    fail("INVALID_REQUEST");
  const reader = request.body?.getReader();
  if (!reader) return fail("INVALID_REQUEST");
  let length = 0;
  const pieces: Uint8Array[] = [];
  const deadline = readDeadline<ReadableStreamReadResult<Uint8Array>>(
    10000,
    "UPLOAD_TIMEOUT",
  );
  try {
    while (true) {
      const { done, value } = await Promise.race([
        reader.read(),
        deadline.promise,
      ]);
      if (done) break;
      length += value.length;
      if (length > 2048) fail("INVALID_REQUEST", 413);
      pieces.push(value);
    }
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    deadline.clear();
    reader.releaseLock();
  }
  try {
    const value = JSON.parse(Buffer.concat(pieces).toString("utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value))
      fail("INVALID_REQUEST");
    return value;
  } catch {
    return fail("INVALID_REQUEST");
  }
}
export async function personalInstallerStatus(request: NextRequest) {
  const cfg = config();
  if (!cfg)
    return json({
      enabled: false,
      authenticated: false,
      ...PERSONAL_INSTALL_LIMITS,
    });
  try {
    const owner = await actor(request, cfg);
    return json({
      enabled: true,
      authenticated: true,
      ...PERSONAL_INSTALL_LIMITS,
      upload: await cfg.core.status(owner),
    });
  } catch (error) {
    if (error instanceof PersonalInstallerError && error.status === 401)
      return json({
        enabled: true,
        authenticated: false,
        ...PERSONAL_INSTALL_LIMITS,
      });
    if (error instanceof PersonalInstallerError)
      return json({ code: error.code }, error.status);
    return json({ code: "INSTALLER_UNAVAILABLE" }, 503);
  }
}
export async function personalInstallerStart(request: NextRequest) {
  return guarded(request, async (cfg, owner) =>
    json(
      { upload: await cfg.core.start(owner, await inputJson(request)) },
      201,
    ),
  );
}
export async function personalInstallerUpload(
  request: NextRequest,
  id: string,
) {
  return guarded(request, async (cfg, owner) => {
    if (request.headers.get("content-type") !== "application/octet-stream")
      fail("INVALID_CHUNK");
    const offset = request.headers.get("upload-offset");
    const length = request.headers.get("content-length");
    if (
      !offset ||
      !/^(?:0|[1-9]\d{0,9})$/.test(offset) ||
      (length !== null && !/^[1-9]\d{0,8}$/.test(length))
    )
      fail("INVALID_CHUNK");
    return json({
      upload: await cfg.core.append(
        owner,
        id,
        Number(offset),
        request.body,
        length === null ? null : Number(length),
      ),
    });
  });
}
export async function personalInstallerPrepare(
  request: NextRequest,
  id: string,
) {
  return guarded(request, async (cfg, owner) => {
    const input = await inputJson(request);
    if (Object.keys(input).length) fail("INVALID_REQUEST");
    return json({ upload: await cfg.core.prepare(owner, id) });
  });
}
export async function personalInstallerDelete(
  request: NextRequest,
  id: string,
) {
  return guarded(request, async (cfg, owner) => {
    await cfg.core.remove(owner, id);
    return json({ deleted: true });
  });
}
function xml(value: string) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > 2048 ||
    /[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(
      value,
    )
  )
    throw new Error("Invalid IPA metadata");
  return value.replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[c]!,
  );
}
export function personalManifest(
  metadata: PersonalIpaMetadata,
  packageUrl: string,
  origin: string,
) {
  const url = new URL(packageUrl);
  if (
    url.origin !== safeOrigin(origin) ||
    url.username ||
    url.password ||
    url.pathname !== "/api/installer/package.ipa" ||
    url.hash ||
    [...url.searchParams.keys()].length !== 1 ||
    !TICKET.test(url.searchParams.get("ticket") ?? "")
  )
    throw new Error("Invalid package endpoint");
  if (
    typeof metadata.bundleIdentifier !== "string" ||
    typeof metadata.bundleVersion !== "string" ||
    typeof metadata.title !== "string" ||
    !/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(metadata.bundleIdentifier) ||
    metadata.bundleIdentifier.length > 255 ||
    metadata.bundleVersion.length > 64 ||
    metadata.title.length > 160
  )
    throw new Error("Invalid IPA metadata");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>items</key><array><dict><key>assets</key><array><dict><key>kind</key><string>software-package</string><key>url</key><string>${xml(packageUrl)}</string></dict></array><key>metadata</key><dict><key>bundle-identifier</key><string>${xml(metadata.bundleIdentifier)}</string><key>bundle-version</key><string>${xml(metadata.bundleVersion)}</string><key>kind</key><string>software</string><key>title</key><string>${xml(metadata.title)}</string></dict></dict></array></dict></plist>`;
}
export function personalPackageRange(value: string | null, size: number) {
  if (!value) return { start: 0, end: size - 1, partial: false };
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2]) || value.length > 100) return null;
  const first = match[1] ? Number(match[1]) : null;
  const last = match[2] ? Number(match[2]) : null;
  if (
    (first !== null && !Number.isSafeInteger(first)) ||
    (last !== null && !Number.isSafeInteger(last))
  )
    return null;
  const start = first ?? Math.max(0, size - (last ?? 0));
  const end =
    first === null || last === null ? size - 1 : Math.min(size - 1, last);
  if (
    start >= size ||
    start < 0 ||
    end < start ||
    (first === null && last === 0)
  )
    return null;
  return { start, end, partial: true };
}
export async function personalInstallerAsset(
  request: NextRequest,
  scope: "manifest" | "package",
) {
  const cfg = config();
  const denied = () =>
    new Response(null, { status: 404, headers: commonHeaders });
  if (!cfg) return denied();
  const params = request.nextUrl.searchParams;
  if ([...params.keys()].length !== 1 || !params.has("ticket")) return denied();
  try {
    const asset = await cfg.core.asset(scope, params.get("ticket")!);
    if (!asset) return denied();
    if (scope === "manifest") {
      if (request.headers.has("range"))
        return new Response(null, { status: 416, headers: commonHeaders });
      return new Response(
        request.method === "HEAD"
          ? null
          : personalManifest(asset.metadata, asset.packageUrl, cfg.origin),
        {
          headers: {
            ...commonHeaders,
            "Content-Type": "application/xml; charset=utf-8",
          },
        },
      );
    }
    const range = personalPackageRange(
      request.headers.get("range"),
      asset.size,
    );
    if (!range)
      return new Response(null, {
        status: 416,
        headers: { ...commonHeaders, "Content-Range": "bytes */" + asset.size },
      });
    const headers = {
      ...commonHeaders,
      "Content-Type": "application/octet-stream",
      "Accept-Ranges": "bytes",
      "Content-Length": String(range.end - range.start + 1),
      ...(range.partial
        ? { "Content-Range": `bytes ${range.start}-${range.end}/${asset.size}` }
        : {}),
    };
    if (request.method === "HEAD")
      return new Response(null, { status: range.partial ? 206 : 200, headers });
    // Open a descriptor before returning: expiry cleanup may unlink the private path.
    const handle = await open(asset.path, "r");
    const stream = createReadStream(asset.path, {
      fd: handle.fd,
      autoClose: false,
      start: range.start,
      end: range.end,
    });
    const close = () => {
      void handle.close().catch(() => undefined);
    };
    stream.once("close", close);
    stream.once("end", close);
    stream.once("error", close);
    return new Response(Readable.toWeb(stream) as ReadableStream, {
      status: range.partial ? 206 : 200,
      headers,
    });
  } catch {
    return denied();
  }
}

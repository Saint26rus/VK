import assert from "node:assert/strict";
import test from "node:test";
import {
  mkdtemp,
  readdir,
  readFile,
  readlink,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createPersonalInstaller,
  PERSONAL_INSTALL_LIMITS as limits,
  personalManifest,
  personalPackageRange,
  personalInstallerStart,
  personalInstallerStatus,
  personalInstallerUpload,
  personalInstallerDelete,
  personalInstallerAsset,
} from "../src/server/personal-installer.ts";

const origin = "https://shop.example";
const owner = "10000000-0000-4000-8000-000000000001";
const other = "20000000-0000-4000-8000-000000000002";
const metadata = {
  title: "My <App> & example",
  bundleIdentifier: "com.example.mine",
  bundleVersion: "901",
  version: "9.0",
  minimumIos: "15.5",
};
const input = (size = 32, fileName = "Example.ipa") => ({
  fileName,
  size,
  accepted: true,
  termsVersion: limits.termsVersion,
});
const bytes = (length = 32, fill = 7) => new Uint8Array(length).fill(fill);
const stream = (value) => new Blob([value]).stream();
const code = (expected) => (error) => error?.code === expected;
async function fixture(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), "tapli-personal-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return {
    directory,
    core: createPersonalInstaller({
      origin,
      directory,
      availableBytes: async () => 10_000_000_000,
      readMetadata: async () => metadata,
      ...options,
    }),
  };
}
function manifestTicket(upload) {
  return new URL(
    new URL(upload.installUrl).searchParams.get("url"),
  ).searchParams.get("ticket");
}
async function ready(core, actor = owner, value = bytes()) {
  const upload = await core.start(actor, input(value.length));
  for (let offset = 0; offset < value.length; offset += limits.chunkBytes) {
    const part = value.subarray(
      offset,
      Math.min(offset + limits.chunkBytes, value.length),
    );
    await core.append(actor, upload.id, offset, stream(part), part.length);
  }
  return core.prepare(actor, upload.id);
}

test("personal IPA upload is private, chunked, scoped and removed on demand", async (t) => {
  const { directory, core } = await fixture(t);
  const value = bytes(limits.chunkBytes + 137);
  const upload = await ready(core, owner, value);
  assert.match(upload.id, /^[a-f0-9]{32}$/);
  assert.equal(upload.status, "ready");
  assert.equal(upload.received, value.length);
  assert.deepEqual(upload.metadata, metadata);
  assert.equal("owner" in upload, false);
  assert.equal("path" in upload, false);
  const manifest = await core.asset("manifest", manifestTicket(upload));
  assert.ok(manifest);
  assert.equal((await stat(manifest.path)).mode & 0o777, 0o600);
  assert.equal((await stat(directory)).mode & 0o777, 0o700);
  assert.deepEqual(new Uint8Array(await readFile(manifest.path)), value);
  const packageKey = new URL(manifest.packageUrl).searchParams.get("ticket");
  assert.notEqual(packageKey, manifestTicket(upload));
  assert.equal(await core.asset("package", manifestTicket(upload)), null);
  assert.equal(await core.asset("manifest", packageKey), null);
  assert.ok(await core.asset("package", packageKey));
  const xml = personalManifest(manifest.metadata, manifest.packageUrl, origin);
  assert.match(xml, /My &lt;App&gt; &amp; example/);
  assert.match(xml, /<string>901<\/string>/);
  assert.match(xml, /\/api\/installer\/package\.ipa\?ticket=/);
  assert.equal(xml.includes(directory), false);
  await core.remove(owner, upload.id);
  assert.equal(await core.asset("manifest", manifestTicket(upload)), null);
  assert.equal(await core.asset("package", packageKey), null);
  assert.deepEqual(await readdir(directory), []);
});

test("updated terms preserve the deadline of an existing transfer but require new consent for a new upload", async (t) => {
  const { core, directory } = await fixture(t);
  const previous = "2026-12-11";
  const upload = await core.start(owner, input());
  const path = join(directory, upload.id + ".json");
  const saved = JSON.parse(await readFile(path, "utf8"));
  assert.equal(saved.consent.version, limits.termsVersion);
  saved.consent.version = previous;
  await writeFile(path, JSON.stringify(saved));
  assert.equal((await core.status(owner)).expiresAt, upload.expiresAt);
  await assert.rejects(
    core.start(other, { ...input(), termsVersion: previous }),
    code("TERMS_REQUIRED"),
  );
  await core.remove(owner, upload.id);
});

test("one account cannot inspect, append, prepare or delete another account's IPA", async (t) => {
  const { core } = await fixture(t);
  const upload = await core.start(owner, input());
  assert.equal(await core.status(other), null);
  await assert.rejects(
    core.append(other, upload.id, 0, stream(bytes()), 32),
    code("UPLOAD_NOT_FOUND"),
  );
  await assert.rejects(
    core.prepare(other, upload.id),
    code("UPLOAD_NOT_FOUND"),
  );
  await assert.rejects(core.remove(other, upload.id), code("UPLOAD_NOT_FOUND"));
  assert.equal((await core.status(owner)).id, upload.id);
  for (const id of ["../secret", upload.id + "/", "a".repeat(43), ""])
    await assert.rejects(core.remove(owner, id), code("UPLOAD_NOT_FOUND"));
});

test("only valid IPA names, bounded sizes and current explicit consent start a transfer", async (t) => {
  const { core } = await fixture(t);
  for (const name of [
    "../app.ipa",
    "path\\app.ipa",
    ".app.ipa",
    "app.zip",
    "app\u0000.ipa",
    "x".repeat(180) + ".ipa",
  ])
    await assert.rejects(
      core.start(owner, input(32, name)),
      code("INVALID_FILE"),
    );
  for (const size of [
    0,
    21,
    -1,
    1.1,
    Number.MAX_SAFE_INTEGER,
    limits.maxFileBytes + 1,
    "32",
  ])
    await assert.rejects(
      core.start(owner, input(size)),
      code("FILE_TOO_LARGE"),
    );
  await assert.rejects(
    core.start(owner, { ...input(), accepted: false }),
    code("TERMS_REQUIRED"),
  );
  await assert.rejects(
    core.start(owner, { ...input(), termsVersion: "old" }),
    code("TERMS_REQUIRED"),
  );
  await assert.rejects(
    core.start("browser-supplied-name", input()),
    code("SIGN_IN_REQUIRED"),
  );
  const upload = await core.start(owner, input());
  await assert.rejects(core.start(owner, input()), code("UPLOAD_EXISTS"));
  const replacement = await core.start(owner, { ...input(), replace: true });
  assert.notEqual(replacement.id, upload.id);
  await assert.rejects(
    core.prepare(owner, upload.id),
    code("UPLOAD_NOT_FOUND"),
  );
});

test("quota reservations are atomic, bounded by disk availability and a finite upload count", async (t) => {
  const { core } = await fixture(t);
  await Promise.all([
    core.start(owner, input(limits.maxFileBytes)),
    core.start(other, input(limits.maxFileBytes)),
  ]);
  await assert.rejects(
    core.start("30000000-0000-4000-8000-000000000003", input()),
    code("STORAGE_BUSY"),
  );
  const { core: full } = await fixture(t, { availableBytes: async () => 1 });
  await assert.rejects(full.start(owner, input()), code("STORAGE_BUSY"));
  const { core: many } = await fixture(t);
  for (let index = 1; index <= 32; index++)
    await many.start(
      `40000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
      input(),
    );
  await assert.rejects(many.start(owner, input()), code("STORAGE_BUSY"));
});

test("failed, short, long and misordered chunks cannot alter the accepted file", async (t) => {
  const { core } = await fixture(t);
  const upload = await core.start(owner, input());
  await assert.rejects(
    core.prepare(owner, upload.id),
    code("UPLOAD_INCOMPLETE"),
  );
  await assert.rejects(
    core.append(owner, upload.id, 1, stream(bytes()), 32),
    code("OFFSET_MISMATCH"),
  );
  await assert.rejects(
    core.append(owner, upload.id, 0, stream(bytes()), 31),
    code("INVALID_CHUNK"),
  );
  await assert.rejects(
    core.append(owner, upload.id, 0, stream(bytes(31)), null),
    code("INVALID_CHUNK"),
  );
  await assert.rejects(
    core.append(owner, upload.id, 0, stream(bytes(33)), null),
    code("INVALID_CHUNK"),
  );
  const broken = new ReadableStream({
    start(c) {
      c.enqueue(bytes(4));
      c.error(new Error("Disconnected"));
    },
  });
  await assert.rejects(
    core.append(owner, upload.id, 0, broken, null),
    /Disconnected/,
  );
  assert.equal((await core.status(owner)).received, 0);
  await core.append(owner, upload.id, 0, stream(bytes()), 32);
  await assert.rejects(
    core.append(owner, upload.id, 0, stream(bytes()), 32),
    code("OFFSET_MISMATCH"),
  );
  assert.equal((await core.prepare(owner, upload.id)).status, "ready");
});

test("slow chunks do not block status; parallel same-upload chunks and timed-out streams are rejected", async (t) => {
  const { core, directory } = await fixture(t, { readTimeoutMs: 30 });
  const upload = await core.start(owner, input());
  let cancelled = false;
  const hanging = new ReadableStream({
    cancel() {
      cancelled = true;
    },
  });
  const transfer = core.append(owner, upload.id, 0, hanging, null);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal((await core.status(owner)).received, 0);
  await assert.rejects(
    core.append(owner, upload.id, 0, stream(bytes()), 32),
    code("BUSY"),
  );
  await assert.rejects(transfer, code("UPLOAD_TIMEOUT"));
  assert.equal(cancelled, true);
  assert.equal((await core.status(owner)).received, 0);
  assert.equal(
    (await readdir(directory)).filter((x) => x.includes(".chunk.")).length,
    0,
  );
});

test("delete during a staged chunk prevents committing bytes and clears the staging file", async (t) => {
  const { core, directory } = await fixture(t);
  const upload = await core.start(owner, input());
  let source;
  const body = new ReadableStream({
    start(c) {
      source = c;
    },
  });
  const transfer = core.append(owner, upload.id, 0, body, 32);
  await new Promise((resolve) => setTimeout(resolve, 5));
  await core.remove(owner, upload.id);
  source.enqueue(bytes());
  source.close();
  await assert.rejects(transfer, code("UPLOAD_NOT_FOUND"));
  assert.deepEqual(await readdir(directory), []);
});

test("ticket renewal revokes the previous ticket; file and ticket expiry are independent", async (t) => {
  let now = Date.now();
  const { core, directory } = await fixture(t, { now: () => now });
  const original = await ready(core);
  const firstTicket = manifestTicket(original);
  now += 1000;
  const renewed = await core.prepare(owner, original.id);
  assert.notEqual(manifestTicket(renewed), firstTicket);
  assert.equal(await core.asset("manifest", firstTicket), null);
  now += 15 * 60_000;
  assert.equal(await core.asset("manifest", manifestTicket(renewed)), null);
  assert.equal((await core.status(owner)).status, "ready");
  assert.equal((await core.status(owner)).installUrl, undefined);
  const prepared = await core.prepare(owner, original.id);
  assert.ok(await core.asset("manifest", manifestTicket(prepared)));
  now += 60 * 60_000;
  assert.equal(await core.asset("manifest", manifestTicket(prepared)), null);
  assert.equal(await core.status(owner), null);
  assert.deepEqual(await readdir(directory), []);
});

test("invalid IPA parsing never issues a ticket or marks the upload ready", async (t) => {
  const { core } = await fixture(t, {
    readMetadata: async () => {
      throw new Error("Bad IPA");
    },
  });
  const upload = await core.start(owner, input());
  await core.append(owner, upload.id, 0, stream(bytes()), 32);
  await assert.rejects(core.prepare(owner, upload.id), code("IPA_INVALID"));
  const current = await core.status(owner);
  assert.equal(current.status, "uploading");
  assert.equal(current.installUrl, undefined);
});

test("package ranges accept one bounded range and reject malformed or ambiguous values", () => {
  for (const [value, expected] of [
    [null, { start: 0, end: 99, partial: false }],
    ["bytes=0-0", { start: 0, end: 0, partial: true }],
    ["bytes=90-", { start: 90, end: 99, partial: true }],
    ["bytes=-10", { start: 90, end: 99, partial: true }],
    ["bytes=1-1000", { start: 1, end: 99, partial: true }],
  ])
    assert.deepEqual(personalPackageRange(value, 100), expected);
  for (const value of [
    "bytes=100-",
    "bytes=9-8",
    "bytes=-0",
    "bytes=",
    "bytes=0-1,4-5",
    "Bytes=0-1",
    "bytes=9999999999999999999999999999999-",
    "bytes=-",
  ])
    assert.equal(personalPackageRange(value, 100), null, value);
});

test("a personal manifest accepts only its own HTTPS package endpoint and valid metadata", () => {
  const ticket = "A".repeat(43);
  for (const url of [
    `https://foreign.example/api/installer/package.ipa?ticket=${ticket}`,
    `${origin}/api/installer/package.ipa?ticket=${ticket}&extra=1`,
    `${origin}/api/installer/package.ipa?ticket=${ticket}#hash`,
    `https://user:pass@shop.example/api/installer/package.ipa?ticket=${ticket}`,
    `${origin}/api/install/package.ipa?ticket=${ticket}`,
    `${origin}/api/installer/package.ipa?ticket=wrong`,
  ])
    assert.throws(() => personalManifest(metadata, url, origin));
  for (const broken of [
    { ...metadata, title: "\ud800" },
    { ...metadata, bundleIdentifier: "../app" },
    { ...metadata, bundleVersion: "" },
  ])
    assert.throws(() =>
      personalManifest(
        broken,
        `${origin}/api/installer/package.ipa?ticket=${ticket}`,
        origin,
      ),
    );
});

const envNames = [
  "TAPLI_PERSONAL_INSTALL_ENABLED",
  "TAPLI_AUTH_ENABLED",
  "TAPLI_SUPABASE_URL",
  "TAPLI_SUPABASE_PUBLISHABLE_KEY",
  "TAPLI_PUBLIC_ORIGIN",
  "TAPLI_SIGNUP_ENABLED",
  "TAPLI_AUTH_PILOT_USER_ID",
  "TAPLI_INSTALLER_DIRECTORY",
];
function fakeRequest(
  path,
  { method = "GET", token, requestOrigin, headers, body } = {},
) {
  const req = new Request(origin + path, {
    method,
    headers: {
      ...(requestOrigin ? { origin: requestOrigin } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body, duplex: "half" } : {}),
  });
  req.cookies = { get: () => (token ? { value: token } : undefined) };
  req.nextUrl = new URL(req.url);
  return req;
}
test("HTTP routes fail closed for absent auth, foreign origin and non-pilot accounts", async (t) => {
  const previous = Object.fromEntries(
    envNames.map((name) => [name, process.env[name]]),
  );
  const fetcher = globalThis.fetch;
  const directory = await mkdtemp(join(tmpdir(), "tapli-personal-http-"));
  t.after(async () => {
    globalThis.fetch = fetcher;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(directory, { recursive: true, force: true });
  });
  Object.assign(process.env, {
    TAPLI_PERSONAL_INSTALL_ENABLED: "true",
    TAPLI_AUTH_ENABLED: "true",
    TAPLI_SUPABASE_URL: "https://auth.example",
    TAPLI_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    TAPLI_PUBLIC_ORIGIN: origin,
    TAPLI_SIGNUP_ENABLED: "false",
    TAPLI_AUTH_PILOT_USER_ID: owner,
    TAPLI_INSTALLER_DIRECTORY: directory,
  });
  let calls = 0;
  let authenticatedUser = owner;
  globalThis.fetch = async () => {
    calls++;
    return Response.json({
      role: "authenticated",
      is_anonymous: false,
      id: authenticatedUser,
    });
  };
  const token = "aaa.bbb.ccc";
  assert.deepEqual(
    await (await personalInstallerStatus(fakeRequest("/api/installer"))).json(),
    { enabled: true, authenticated: false, ...limits },
  );
  let response = await personalInstallerStart(
    fakeRequest("/api/installer", {
      method: "POST",
      requestOrigin: "https://foreign.example",
      token,
    }),
  );
  assert.equal(response.status, 403);
  assert.equal(calls, 0);
  response = await personalInstallerStart(
    fakeRequest("/api/installer", {
      method: "POST",
      requestOrigin: origin,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input()),
    }),
  );
  assert.equal(response.status, 401);
  authenticatedUser = other;
  response = await personalInstallerStart(
    fakeRequest("/api/installer", {
      method: "POST",
      requestOrigin: origin,
      token,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input()),
    }),
  );
  assert.equal(response.status, 403);
  authenticatedUser = owner;
  response = await personalInstallerStart(
    fakeRequest("/api/installer", {
      method: "POST",
      requestOrigin: origin,
      token,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input()),
    }),
  );
  assert.equal(response.status, 201);
  const { upload } = await response.json();
  response = await personalInstallerUpload(
    fakeRequest(`/api/installer/${upload.id}`, {
      method: "PUT",
      requestOrigin: origin,
      token,
      headers: {
        "content-type": "application/octet-stream",
        "upload-offset": "0",
        "content-length": "32",
      },
      body: bytes(),
    }),
    upload.id,
  );
  assert.equal(response.status, 200);
  response = await personalInstallerStart(
    fakeRequest("/api/installer", {
      method: "POST",
      requestOrigin: origin,
      token,
      headers: { "content-type": "application/json" },
      body: "x".repeat(2049),
    }),
  );
  assert.equal(response.status, 413);
  response = await personalInstallerAsset(
    fakeRequest("/api/installer/package.ipa?ticket=" + "A".repeat(43)),
    "package",
  );
  assert.equal(response.status, 404);
  assert.equal(
    response.headers.get("cache-control"),
    "private, no-store, max-age=0",
  );
  // Exercise the real Next-handler streaming response using an already-validated
  // synthetic fixture, without an authentication bypass in the production code.
  const core = createPersonalInstaller({
    origin,
    directory,
    readMetadata: async () => metadata,
  });
  const prepared = await core.prepare(owner, upload.id);
  const manifestKey = manifestTicket(prepared);
  response = await personalInstallerAsset(
    fakeRequest("/api/installer/manifest.plist?ticket=" + manifestKey),
    "manifest",
  );
  assert.equal(response.status, 200);
  const manifestText = await response.text();
  assert.match(manifestText, /com\.example\.mine/);
  const packageKey = new URL(
    (await core.asset("manifest", manifestKey)).packageUrl,
  ).searchParams.get("ticket");
  const path = "/api/installer/package.ipa?ticket=" + packageKey;
  response = await personalInstallerAsset(
    fakeRequest(path, { method: "HEAD" }),
    "package",
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-length"), "32");
  assert.equal((await response.arrayBuffer()).byteLength, 0);
  response = await personalInstallerAsset(
    fakeRequest(path, { headers: { range: "bytes=7-12" } }),
    "package",
  );
  assert.equal(response.status, 206);
  assert.equal(response.headers.get("content-range"), "bytes 7-12/32");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes(6));
  response = await personalInstallerAsset(
    fakeRequest(path, { headers: { range: "bytes=0-1,4-5" } }),
    "package",
  );
  assert.equal(response.status, 416);
  response = await personalInstallerAsset(fakeRequest(path), "package");
  assert.equal(response.status, 200);
  await response.body.cancel();
  await new Promise((resolve) => setTimeout(resolve, 20));
  if (process.platform === "linux") {
    const descriptors = await readdir("/proc/self/fd");
    const targets = await Promise.all(
      descriptors.map((fd) => readlink("/proc/self/fd/" + fd).catch(() => "")),
    );
    assert.equal(
      targets.some((value) => value === join(directory, upload.id + ".ipa")),
      false,
      "cancelled response must close its file descriptor",
    );
  }
  response = await personalInstallerDelete(
    fakeRequest(`/api/installer/${upload.id}`, {
      method: "DELETE",
      requestOrigin: origin,
      token,
    }),
    upload.id,
  );
  assert.equal(response.status, 200);
  process.env.TAPLI_PERSONAL_INSTALL_ENABLED = "false";
  response = await personalInstallerStatus(fakeRequest("/api/installer"));
  assert.equal((await response.json()).enabled, false);
});

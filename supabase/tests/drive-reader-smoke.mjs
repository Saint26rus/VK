// Mock Google endpoints: never use real Google credentials or IPA files.
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { createDriveReader, readDriveConfig } from "../../supabase/functions/tapli-trial/drive.ts";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const folder = "fixture-folder-123";
const source = {
  folder_id: folder,
  file_id: "fixture-file-123",
  revision_id: "revision-1",
  byte_size: 100,
  content_sha256: "a".repeat(64),
};
let changed = false;
let retained = true;
let wrongParent = false;
let downloadCalls = 0;
let tokenCalls = 0;
let wrongHash = false;
let rangeWorks = true;
const reader = createDriveReader(
  {
    folderId: folder,
    clientEmail: "fixture@example.iam.gserviceaccount.com",
    privateKey: privateKey.export({ type: "pkcs8", format: "pem" }),
  },
  async (input, init) => {
    const url = new URL(input);
    assert.equal(init.redirect, "error");
    if (url.hostname === "oauth2.googleapis.com") {
      tokenCalls++;
      assert.equal(init.method, "POST");
      const payload = JSON.parse(
        Buffer.from(init.body.get("assertion").split(".")[1], "base64url").toString(),
      );
      assert.equal(payload.scope, "https://www.googleapis.com/auth/drive.readonly");
      return Response.json({ access_token: "mock-token", expires_in: 3600 });
    }
    assert.equal(url.hostname, "www.googleapis.com");
    assert.equal(init.headers.Authorization, "Bearer mock-token");
    if (url.searchParams.get("alt") === "media") {
      downloadCalls++;
      assert.equal(url.pathname, "/drive/v3/files/fixture-file-123/revisions/revision-1");
      assert.equal(init.headers.Range, "bytes=0-0");
      return new Response(new Uint8Array([0]), {
        status: rangeWorks ? 206 : 200,
        headers: { "content-range": "bytes 0-0/100" },
      });
    }
    if (url.pathname.endsWith("/revisions/revision-1")) {
      return Response.json({ id: "revision-1", keepForever: retained, size: "100" });
    }
    return Response.json({
      id: source.file_id,
      parents: [wrongParent ? "other-folder-123" : folder],
      trashed: false,
      size: "100",
      sha256Checksum: wrongHash ? "b".repeat(64) : source.content_sha256,
      headRevisionId: changed ? "revision-2" : source.revision_id,
      capabilities: { canDownload: true },
    });
  },
);
assert.equal(await reader.available(source), true);
assert.equal(downloadCalls, 1);
assert.equal(await reader.available({ ...source, folder_id: "other-folder-123" }), false);
changed = true;
assert.equal(await reader.available(source), false);
changed = false;
retained = false;
assert.equal(await reader.available(source), false);
retained = true;
wrongParent = true;
assert.equal(await reader.available(source), false);
wrongParent = false;
wrongHash = true;
assert.equal(await reader.available(source), false);
wrongHash = false;
assert.equal(downloadCalls, 1);
rangeWorks = false;
assert.equal(await reader.available(source), false);
assert.equal(tokenCalls, 1);
console.log("PASS: Drive read-only authentication, pinned revision, folder, hash and range checks");

const configSecrets = {
  TAPLI_DRIVE_FOLDER_ID: folder,
  TAPLI_DRIVE_CLIENT_EMAIL: "fixture@example.iam.gserviceaccount.com",
  TAPLI_DRIVE_PRIVATE_KEY: "legacy-fixture",
  TAPLI_DRIVE_SERVICE_ACCOUNT_JSON: JSON.stringify({
    type: "service_account",
    client_email: "fixture@example.iam.gserviceaccount.com",
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
    token_uri: "https://oauth2.googleapis.com/token",
  }),
};
const env = (name) => configSecrets[name];
assert.equal(readDriveConfig(env).privateKey, privateKey.export({ type: "pkcs8", format: "pem" }));
configSecrets.TAPLI_DRIVE_SERVICE_ACCOUNT_JSON = "{broken";
assert.throws(() => readDriveConfig(env), /DRIVE_SERVICE_ACCOUNT_JSON_INVALID/);
delete configSecrets.TAPLI_DRIVE_SERVICE_ACCOUNT_JSON;
assert.equal(readDriveConfig(env).privateKey, "legacy-fixture");
console.log("PASS: JSON secret precedence, malformed JSON rejection and legacy fallback");

const textBytes = new Uint8Array(85).fill(65);
const sha = Buffer.from(await crypto.subtle.digest("SHA-256", textBytes)).toString("hex");
const pilotSource = { folder_id: folder, file_id: "fixture-text-123", content_sha256: sha };
let pilotMode = "ok";
let reads = 0;
const pilotReader = createDriveReader(readDriveConfig(envWithTestKey), async (input) => {
  const url = new URL(input);
  if (url.hostname === "oauth2.googleapis.com")
    return Response.json({ access_token: "mock-token", expires_in: 3600 });
  if (url.searchParams.get("alt") === "media") {
    reads++;
    const bytes = pilotMode === "oversized" ? new Uint8Array(86) :
      pilotMode === "changed" ? new Uint8Array(85) : textBytes;
    return new Response(bytes, { headers: { "content-length": "85" } });
  }
  return Response.json({
    id: pilotSource.file_id,
    parents: [folder],
    trashed: false,
    size: "85",
    mimeType: pilotMode === "ipa" ? "application/octet-stream" : "text/plain",
    sha256Checksum: sha,
    capabilities: { canDownload: true },
  });
});
function envWithTestKey(name) {
  return name === "TAPLI_DRIVE_PRIVATE_KEY" ?
    privateKey.export({ type: "pkcs8", format: "pem" }) : configSecrets[name];
}
assert.deepEqual(await pilotReader.readPilotText(pilotSource), textBytes);
assert.equal(await pilotReader.readPilotText({ ...pilotSource, folder_id: "wrong-folder" }), null);
pilotMode = "ipa";
assert.equal(await pilotReader.readPilotText(pilotSource), null);
assert.equal(reads, 1);
pilotMode = "changed";
assert.equal(await pilotReader.readPilotText(pilotSource), null);
pilotMode = "oversized";
assert.equal(await pilotReader.readPilotText(pilotSource), null);
console.log("PASS: isolated text fixture, wrong folder, wrong MIME, changed hash and oversize denied");

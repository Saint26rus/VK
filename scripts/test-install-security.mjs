import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_INSTALL_SESSION_MS,
  canFetchInstallAsset,
  createManifestToken,
  deriveDownloadToken,
  hashInstallToken,
  isOpaqueToken,
} from "../src/server/install-grants.ts";
import {
  buildInstallManifest,
  makeInstallUrl,
  makePackageUrl,
} from "../src/server/install-manifest.ts";

const origin = "https://tapli.example";
const now = Date.UTC(2026, 11, 7, 18);
const ids = {
  session: "11111111-1111-4111-8111-111111111111",
  user: "22222222-2222-4222-8222-222222222222",
  item: "33333333-3333-4333-8333-333333333333",
  artifact: "44444444-4444-4444-8444-444444444444",
  app: "55555555-5555-4555-8555-555555555555",
  other: "66666666-6666-4666-8666-666666666666",
};
const token = Buffer.alloc(32, 0x5a).toString("base64url");
const key = new Uint8Array(32).fill(0x71);
const binding = {
  sessionId: ids.session,
  userId: ids.user,
  orderItemId: ids.item,
  artifactId: ids.artifact,
  keyVersion: "v1",
};
const app = {
  bundleIdentifier: "com.example.tapli",
  bundleVersion: "5665",
  title: "Тапли",
};

function fixture(scope = "manifest") {
  const downloadToken = deriveDownloadToken(token, binding, key);
  return {
    token: scope === "download" ? downloadToken : token,
    scope,
    now,
    session: {
      id: ids.session,
      userId: ids.user,
      orderItemId: ids.item,
      artifactId: ids.artifact,
      manifestTokenHash: hashInstallToken(token, "manifest"),
      downloadTokenHash: hashInstallToken(downloadToken, "download"),
      issuedAt: now - 60_000,
      expiresAt: now + 29 * 60_000,
      revokedAt: null,
    },
    entitlement: {
      userId: ids.user,
      orderItemId: ids.item,
      appId: ids.app,
      artifactId: ids.artifact,
      kind: "purchase",
      orderStatus: "paid",
      paidAt: now - 600_000,
      trialClaimValid: false,
      fulfillmentStatus: "available",
      accessStatus: "active",
      accessIssuedAt: now - 300_000,
      accessExpiresAt: now + 2 * 60 * 60_000,
    },
    artifact: {
      id: ids.artifact,
      appId: ids.app,
      isAvailable: true,
      isDemo: false,
      verifiedAt: now - 3_600_000,
      signingExpiresAt: now + 24 * 60 * 60_000,
    },
  };
}

test("opaque tickets are random canonical 32-byte values and digests are scope-separated", () => {
  const first = createManifestToken();
  const second = createManifestToken();
  assert.notEqual(first, second);
  for (const value of [first, second, token]) {
    assert.equal(isOpaqueToken(value), true);
    assert.equal(Buffer.from(value, "base64url").byteLength, 32);
    assert.equal(Buffer.from(value, "base64url").toString("base64url"), value);
  }
  for (const value of [
    null,
    undefined,
    "",
    token + "=",
    token.slice(1),
    "a".repeat(44),
    "A".repeat(42) + "B",
    "../" + token,
  ]) {
    assert.equal(isOpaqueToken(value), false);
  }
  const manifestHash = hashInstallToken(token, "manifest");
  assert.match(manifestHash, /^[a-f0-9]{64}$/);
  assert.notEqual(manifestHash, token);
  assert.notEqual(manifestHash, hashInstallToken(token, "download"));
  assert.throws(() => hashInstallToken("", "manifest"));
});

test("derived download tickets bind session, owner, order item, artifact and key version", () => {
  const value = deriveDownloadToken(token, binding, key);
  assert.equal(isOpaqueToken(value), true);
  assert.notEqual(value, token);
  assert.equal(value, deriveDownloadToken(token, binding, key));
  for (const field of ["sessionId", "userId", "orderItemId", "artifactId"]) {
    assert.notEqual(
      value,
      deriveDownloadToken(token, { ...binding, [field]: ids.other }, key),
    );
  }
  assert.notEqual(
    value,
    deriveDownloadToken(token, { ...binding, keyVersion: "v2" }, key),
  );
  assert.notEqual(
    value,
    deriveDownloadToken(token, binding, new Uint8Array(32).fill(0x72)),
  );
  assert.throws(() => deriveDownloadToken(token, binding, new Uint8Array(16)));
  for (const invalidKey of [
    "short",
    "x".repeat(32),
    { byteLength: 32 },
    new Array(32).fill(1),
  ]) {
    assert.throws(() => deriveDownloadToken(token, binding, invalidKey));
  }
  assert.throws(() => deriveDownloadToken("not-a-ticket", binding, key));
  for (const field of ["sessionId", "userId", "orderItemId", "artifactId"]) {
    assert.throws(() =>
      deriveDownloadToken(
        token,
        { ...binding, [field]: { toString: () => binding[field] } },
        key,
      ),
    );
  }
  assert.throws(() =>
    deriveDownloadToken(
      token,
      { ...binding, keyVersion: { toString: () => "v1" } },
      key,
    ),
  );
  assert.throws(() => deriveDownloadToken(token, null, key));
});

test("manifest and download scopes cannot substitute for one another", () => {
  assert.equal(canFetchInstallAsset(fixture()), true);
  assert.equal(canFetchInstallAsset(fixture("download")), true);
  const wrongScope = fixture();
  wrongScope.scope = "download";
  assert.equal(canFetchInstallAsset(wrongScope), false);
  const wrongToken = fixture();
  wrongToken.token = createManifestToken();
  assert.equal(canFetchInstallAsset(wrongToken), false);
  const wrongStoredHash = fixture();
  wrongStoredHash.session.manifestTokenHash = "0".repeat(64);
  assert.equal(canFetchInstallAsset(wrongStoredHash), false);
});

test("only the exact entitled owner, order item, app and immutable artifact can fetch", () => {
  for (const [section, field] of [
    ["session", "userId"],
    ["session", "orderItemId"],
    ["session", "artifactId"],
    ["entitlement", "artifactId"],
    ["artifact", "appId"],
    ["artifact", "id"],
  ]) {
    const request = fixture();
    request[section][field] = ids.other;
    assert.equal(canFetchInstallAsset(request), false, `${section}.${field}`);
  }
  const sameAppDifferentBuild = fixture();
  sameAppDifferentBuild.artifact.id = ids.other;
  assert.equal(canFetchInstallAsset(sameAppDifferentBuild), false);
});

test("expiry boundaries, future issuance, excessive TTL and revocation fail closed", () => {
  assert.equal(MAX_INSTALL_SESSION_MS, 30 * 60_000);
  const changes = [
    ["session", "expiresAt", now],
    ["session", "expiresAt", now - 1],
    ["session", "issuedAt", now + 1],
    ["session", "expiresAt", now + MAX_INSTALL_SESSION_MS + 1],
    ["session", "revokedAt", now - 1],
    ["session", "revokedAt", 0],
    ["session", "expiresAt", Number.NaN],
    ["entitlement", "accessExpiresAt", now],
    ["entitlement", "accessIssuedAt", now + 1],
    ["artifact", "signingExpiresAt", now],
    ["artifact", "signingExpiresAt", null],
    ["artifact", "verifiedAt", null],
    ["artifact", "verifiedAt", now + 1],
  ];
  for (const [section, field, value] of changes) {
    const request = fixture();
    request[section][field] = value;
    assert.equal(
      canFetchInstallAsset(request),
      false,
      `${section}.${field}=${value}`,
    );
  }
});

test("paid and free orders have separate valid entitlement rules", () => {
  for (const [field, value] of [
    ["orderStatus", "pending_payment"],
    ["orderStatus", "cancelled"],
    ["orderStatus", "refunded"],
    ["paidAt", null],
    ["paidAt", now + 1],
    ["accessStatus", "revoked"],
    ["fulfillmentStatus", "pending"],
  ]) {
    const request = fixture();
    request.entitlement[field] = value;
    assert.equal(canFetchInstallAsset(request), false, `${field}=${value}`);
  }
  const partial = fixture();
  partial.entitlement.orderStatus = "partially_refunded";
  assert.equal(canFetchInstallAsset(partial), true);
  const refundedItem = structuredClone(partial);
  refundedItem.entitlement.fulfillmentStatus = "refunded";
  assert.equal(canFetchInstallAsset(refundedItem), false);
  const trial = fixture();
  trial.entitlement.kind = "trial";
  trial.entitlement.orderStatus = "fulfilled";
  trial.entitlement.paidAt = null;
  trial.entitlement.trialClaimValid = true;
  assert.equal(canFetchInstallAsset(trial), true);
  const unclaimedTrial = structuredClone(trial);
  unclaimedTrial.entitlement.trialClaimValid = false;
  assert.equal(canFetchInstallAsset(unclaimedTrial), false);
  const fakePaidTrial = structuredClone(trial);
  fakePaidTrial.entitlement.paidAt = now - 1;
  assert.equal(canFetchInstallAsset(fakePaidTrial), false);
});

test("demo or unavailable artifacts never become downloadable", () => {
  for (const [field, value] of [
    ["isDemo", true],
    ["isAvailable", false],
    ["isAvailable", "yes"],
    ["isAvailable", 1],
    ["isAvailable", {}],
    ["isDemo", 0],
  ]) {
    const request = fixture();
    request.artifact[field] = value;
    assert.equal(canFetchInstallAsset(request), false);
  }
});

test("authorized installer retries are repeatable without extending or consuming the session", () => {
  const request = fixture("download");
  const unchanged = structuredClone(request);
  assert.equal(canFetchInstallAsset(request), true);
  assert.equal(canFetchInstallAsset(request), true);
  assert.deepEqual(request, unchanged);
  request.now = request.session.expiresAt;
  assert.equal(canFetchInstallAsset(request), false);
});

test("generated manifest escapes untrusted XML while preserving verified build metadata", () => {
  const packageUrl = makePackageUrl(origin, token);
  const xml = buildInstallManifest(
    {
      ...app,
      title: "Тапли & <приложение> \"iPhone\" 'тест' 💙",
      bundleVersion: "5665 & <build>",
    },
    packageUrl,
    origin,
  );
  assert.match(
    xml,
    /<key>bundle-identifier<\/key>\s*<string>com\.example\.tapli<\/string>/,
  );
  assert.match(xml, /5665 &amp; &lt;build&gt;/);
  assert.match(xml, /Тапли &amp; &lt;приложение&gt;/);
  assert.match(xml, /(?:&quot;|&#34;)iPhone(?:&quot;|&#34;)/);
  assert.match(xml, /(?:&apos;|&#39;)тест(?:&apos;|&#39;)/);
  assert.ok(xml.includes("💙"));
  assert.ok(xml.includes(packageUrl));
  assert.doesNotMatch(xml, /<приложение>|<build>|<!\[CDATA\[/);
});

test("invalid XML characters and invalid bundle identities are rejected", () => {
  const packageUrl = makePackageUrl(origin, token);
  for (const title of [
    "a\0b",
    "a\u000bb",
    "a\ud800b",
    "a\udfffb",
    "a\ufffeb",
    "a".repeat(161),
    "",
  ]) {
    assert.throws(() =>
      buildInstallManifest({ ...app, title }, packageUrl, origin),
    );
  }
  for (const bundleIdentifier of [
    "single",
    "com..app",
    ".com.app",
    "com.app.",
    "com/app",
    "com.приложение",
    "com.<app>",
  ]) {
    assert.throws(() =>
      buildInstallManifest({ ...app, bundleIdentifier }, packageUrl, origin),
    );
  }
  assert.throws(() =>
    buildInstallManifest(
      { ...app, bundleVersion: "a".repeat(65) },
      packageUrl,
      origin,
    ),
  );
});

test("manifest package references accept only the configured HTTPS gateway and exact ticket query", () => {
  const valid = makePackageUrl(origin, token);
  assert.doesNotThrow(() => buildInstallManifest(app, valid, origin));
  const invalidUrls = [
    valid.replace("https:", "http:"),
    valid.replace("tapli.example", "tapli.example.evil.test"),
    valid.replace("tapli.example", "cdn.tapli.example"),
    valid.replace("https://", "https://user:pass@"),
    valid + "#fragment",
    valid + "&bucket=private-ipa",
    valid + "&ticket=" + token,
    valid.replace("/api/install/package.ipa", "/api/install/package.ipa/"),
    valid.replace(
      "/api/install/package.ipa",
      "/storage/v1/object/private/app.ipa",
    ),
  ];
  for (const value of invalidUrls)
    assert.throws(() => buildInstallManifest(app, value, origin), value);
  for (const value of [
    "http://tapli.example",
    "https://user:pass@tapli.example",
    "https://tapli.example/path",
    "https://tapli.example?source=other",
    "https://tapli.example#fragment",
  ]) {
    assert.throws(() => makePackageUrl(value, token));
    assert.throws(() => makeInstallUrl(value, token));
  }
});

test("installation URL points to the scoped manifest endpoint and never the IPA object", () => {
  const result = new URL(makeInstallUrl(origin, token));
  assert.equal(result.protocol, "itms-services:");
  assert.equal(result.searchParams.get("action"), "download-manifest");
  const manifest = new URL(result.searchParams.get("url"));
  assert.equal(manifest.origin, origin);
  assert.equal(manifest.pathname, "/api/install/manifest.plist");
  assert.deepEqual([...manifest.searchParams.keys()], ["ticket"]);
  assert.equal(manifest.searchParams.get("ticket"), token);
  assert.doesNotMatch(result.href, /storage|bucket|\.ipa/);
});

test("malformed package URL errors do not retain a private installation ticket", () => {
  const invalid = `https://%invalid-host/api/install/package.ipa?ticket=${token}`;
  assert.throws(
    () => buildInstallManifest(app, invalid, origin),
    (error) => {
      assert.equal(error.message, "Invalid installation URL");
      assert.ok(!error.message.includes(token));
      assert.ok(!JSON.stringify(error).includes(token));
      assert.equal(error.cause, undefined);
      assert.equal(error.input, undefined);
      return true;
    },
  );
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_REPORT_BYTES,
  parseMetadataReport,
  prepareMetadataImport,
} from "./import-ipa-metadata.mjs";

function fixtures() {
  const builds = [
    {
      appId: "pending-app",
      sizeBytes: 366041565,
      title: "Pending app",
      bundleIdentifier: null,
      bundleVersion: null,
      manifestStatus: "awaiting-metadata",
      installationVerified: false,
    },
    {
      appId: "known-app",
      sizeBytes: 14290323,
      title: "Known app",
      bundleIdentifier: "com.example.known",
      bundleVersion: "1753",
      manifestStatus: "metadata-read",
      encrypted: true,
      hasProvisioningProfile: false,
      installationVerified: false,
    },
  ];
  const pending = {
    sourceSizeBytes: builds[0].sizeBytes,
    sourceLabel: "Pending-App-14.35.0",
    bundleIdentifier: "com.example.pending",
    bundleVersion: "13410",
    version: "14.35.0",
    minimumIos: "15.0",
    displayName: "Pending App",
  };
  const known = {
    sourceSizeBytes: builds[1].sizeBytes,
    sourceLabel: "Known-App",
    bundleIdentifier: builds[1].bundleIdentifier,
    bundleVersion: builds[1].bundleVersion,
  };
  return {
    builds,
    pending,
    known,
    report: { schemaVersion: 1, items: [pending, known], errors: [] },
  };
}

test("metadata import fills only a pending draft and preserves existing inspection evidence", () => {
  const { builds, report } = fixtures();
  const original = JSON.stringify({ builds, report });
  for (const build of builds) Object.freeze(build);
  Object.freeze(builds);
  const result = prepareMetadataImport(builds, report);
  assert.deepEqual(result.importedAppIds, ["pending-app"]);
  assert.deepEqual(result.unchangedAppIds, ["known-app"]);
  assert.equal(result.errorCount, 0);
  assert.equal(result.builds[0].manifestStatus, "metadata-read");
  assert.equal(result.builds[0].metadataSource, "owner-local-ipa");
  assert.equal(result.builds[0].bundleVersion, "13410");
  assert.equal(result.builds[0].version, "14.35.0");
  assert.equal(result.builds[0].installationVerified, false);
  assert.equal(Object.hasOwn(result.builds[0], "encrypted"), false);
  assert.equal(
    Object.hasOwn(result.builds[0], "hasProvisioningProfile"),
    false,
  );
  assert.equal(result.builds[1], builds[1]);
  assert.equal(JSON.stringify({ builds, report }), original);
});

test("per-file read errors are reported without being written into the inventory", () => {
  const { builds, report } = fixtures();
  report.errors.push({ sourceLabel: "Other app", message: "Could not read" });
  const result = prepareMetadataImport(builds, report);
  assert.equal(result.errorCount, 1);
  assert.equal(JSON.stringify(result.builds).includes("Could not read"), false);
});

test("existing metadata conflicts reject the entire report", () => {
  const { builds, report } = fixtures();
  report.items[1].bundleVersion = "999";
  assert.throws(() => prepareMetadataImport(builds, report), /противоречит/);
  assert.equal(builds[0].bundleIdentifier, null);
  report.items[1].bundleVersion = "1753";
  report.items[1].bundleIdentifier = "com.example.other";
  assert.throws(() => prepareMetadataImport(builds, report), /противоречит/);
});

test("ambiguous mapping, unknown sizes and repeated source files fail closed", () => {
  for (const mutate of [
    ({ builds }) => (builds[1].sizeBytes = builds[0].sizeBytes),
    ({ builds }) => (builds[1].appId = builds[0].appId),
    ({ report }) => (report.items[0].sourceSizeBytes = 9999),
    ({ report }) => report.items.push({ ...report.items[0] }),
  ]) {
    const fixture = fixtures();
    mutate(fixture);
    assert.throws(() => prepareMetadataImport(fixture.builds, fixture.report));
  }
});

test("separate IPA variants can share a bundle identifier without changing an existing build", () => {
  const { builds, report } = fixtures();
  report.items[0].bundleIdentifier = report.items[1].bundleIdentifier;
  const result = prepareMetadataImport(builds, report);
  assert.equal(
    result.builds[0].bundleIdentifier,
    result.builds[1].bundleIdentifier,
  );
  assert.equal(result.builds[0].bundleVersion, "13410");
  assert.equal(result.builds[1].bundleVersion, "1753");
  assert.equal(result.builds[1], builds[1]);
});

test("malformed metadata, extra fields and attempted readiness escalation are rejected", () => {
  for (const [field, value] of [
    ["sourceSizeBytes", "366041565"],
    ["sourceLabel", "user@example.com"],
    ["sourceLabel", "../private.ipa"],
    ["sourceLabel", "private\\file.ipa"],
    ["bundleIdentifier", "not-a-bundle"],
    ["bundleIdentifier", "com.example/name"],
    ["bundleIdentifier", "com." + "a".repeat(255)],
    ["bundleVersion", ""],
    ["bundleVersion", "x".repeat(65)],
    ["bundleVersion", "14\u0000"],
    ["bundleVersion", 1753],
    ["version", null],
    ["minimumIos", "iOS 15+"],
    ["displayName", "\ud800"],
    ["installationVerified", true],
    ["manifestStatus", "available"],
    ["hasProvisioningProfile", true],
  ]) {
    const { builds, report } = fixtures();
    report.items[0][field] = value;
    assert.throws(() => prepareMetadataImport(builds, report), field);
  }
  const { builds, report } = fixtures();
  builds[0].installationVerified = true;
  assert.throws(() => prepareMetadataImport(builds, report), /не допускает/);
});

test("unsupported schemas and bounded collection shapes are rejected", () => {
  for (const report of [
    null,
    [],
    {},
    { schemaVersion: 2, items: [], errors: [] },
    { schemaVersion: 1, items: [], errors: [] },
    { schemaVersion: 1, items: [], errors: null },
    { schemaVersion: 1, items: Array(101).fill({}), errors: [] },
    { schemaVersion: 1, items: [{}], errors: Array(101).fill({}) },
    { schemaVersion: 1, items: [{}], errors: ["error"] },
    { schemaVersion: 1, items: [{}], errors: [], secret: "extra" },
  ]) {
    assert.throws(() => prepareMetadataImport(fixtures().builds, report));
  }
});

test("report parsing is limited to bounded UTF-8 JSON", () => {
  const { report } = fixtures();
  assert.deepEqual(
    parseMetadataReport(new TextEncoder().encode(JSON.stringify(report))),
    report,
  );
  assert.throws(() =>
    parseMetadataReport(new Uint8Array(MAX_REPORT_BYTES + 1)),
  );
  assert.throws(() => parseMetadataReport(new Uint8Array([0xff])));
  assert.throws(() => parseMetadataReport(new TextEncoder().encode("{broken")));
  assert.throws(() => parseMetadataReport("{}"));
});

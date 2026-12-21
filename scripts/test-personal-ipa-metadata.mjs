import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import {
  parsePersonalIpaPlist,
  readPersonalIpaMetadata,
} from "../src/server/personal-ipa-metadata.ts";

const directory = await mkdtemp(join(tmpdir(), "tapli-personal-metadata-"));
after(() => rm(directory, { recursive: true, force: true }));
const expected = {
  bundleIdentifier: "com.example.tapli-test",
  bundleVersion: "1753",
  title: "Тест & приложение 🚀",
  minimumIos: "15.5",
  version: "8.0.0",
};

// These are real plistlib/ZIP encodings, independent of the JavaScript reader.
execFileSync(
  "python3",
  [
    "-c",
    String.raw`import datetime, os, plistlib, sys, zipfile
root = sys.argv[1]
app = {
  'CFBundleIdentifier': 'com.example.tapli-test',
  'CFBundleVersion': '1753',
  'CFBundleShortVersionString': '8.0.0',
  'CFBundleDisplayName': 'Тест & приложение 🚀',
  'CFBundleName': 'Fallback name',
  'MinimumOSVersion': '15.5',
  'Ignored': {'flag': True, 'empty': [], 'dict': {}, 'bytes': b'\x00\x01',
              'number': -123456789, 'real': 1.25, 'date': datetime.datetime(2026, 12, 11),
              'array': [False, 'another string', 32768]},
}
primary = 'Payload/Actual.app/Info.plist'
widget = plistlib.dumps({'CFBundleIdentifier': 'com.example.wrong-widget', 'CFBundleVersion': '999'})
for name, fmt in [('xml', plistlib.FMT_XML), ('binary', plistlib.FMT_BINARY)]:
    data = plistlib.dumps(app, fmt=fmt)
    with open(os.path.join(root, name + '.plist'), 'wb') as output: output.write(data)
    with zipfile.ZipFile(os.path.join(root, name + '.ipa'), 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('Payload/Actual.app/PlugIns/Widget.appex/Info.plist', widget)
        archive.writestr(primary, data)
        archive.writestr('Payload/Actual.app/Actual', b'not executable test fixture')
with zipfile.ZipFile(os.path.join(root, 'large.ipa'), 'w', compression=zipfile.ZIP_STORED) as archive:
    with archive.open('Payload/Actual.app/Actual', 'w') as executable:
        for _ in range(64): executable.write(bytes(1024 * 1024))
    archive.writestr(primary, plistlib.dumps(app))
with zipfile.ZipFile(os.path.join(root, 'ambiguous.ipa'), 'w') as archive:
    archive.writestr(primary, plistlib.dumps(app))
    archive.writestr('Payload/Other.app/Info.plist', plistlib.dumps(app))
with zipfile.ZipFile(os.path.join(root, 'widget-only.ipa'), 'w') as archive:
    archive.writestr('Payload/Actual.app/PlugIns/Widget.appex/Info.plist', widget)
with zipfile.ZipFile(os.path.join(root, 'oversize.ipa'), 'w', compression=zipfile.ZIP_DEFLATED) as archive:
    archive.writestr(primary, plistlib.dumps({'CFBundleIdentifier': 'com.example.large', 'CFBundleVersion': '1', 'Extra': 'x' * (2 * 1024 * 1024)}))
with zipfile.ZipFile(os.path.join(root, 'corrupt.ipa'), 'w') as archive:
    archive.writestr(primary, plistlib.dumps(app))
with open(os.path.join(root, 'corrupt.ipa'), 'r+b') as output:
    output.seek(30 + len(primary) + 10)
    old = output.read(1)
    output.seek(-1, 1)
    output.write(bytes([old[0] ^ 1]))
for field, value in [('CFBundleDisplayName', '\ufffe'), ('CFBundleVersion', '\uffff')]:
    changed = dict(app)
    changed[field] = value
    with open(os.path.join(root, field + '-noncharacter.plist'), 'wb') as output:
        output.write(plistlib.dumps(changed, fmt=plistlib.FMT_BINARY))
fallback = dict(app)
fallback.pop('CFBundleDisplayName')
with open(os.path.join(root, 'fallback.plist'), 'wb') as output:
    output.write(plistlib.dumps(fallback, fmt=plistlib.FMT_BINARY))
fallback.pop('CFBundleName')
with open(os.path.join(root, 'identifier-title.plist'), 'wb') as output:
    output.write(plistlib.dumps(fallback, fmt=plistlib.FMT_BINARY))
deep = dict(app)
extra = 'leaf'
for _ in range(70): extra = [extra]
deep['Extra'] = extra
with open(os.path.join(root, 'deep.plist'), 'wb') as output:
    output.write(plistlib.dumps(deep, fmt=plistlib.FMT_BINARY))
`,
    directory,
  ],
  { stdio: "pipe" },
);

const xml = (body) =>
  new TextEncoder().encode(`<plist version="1.0"><dict>${body}</dict></plist>`);
const baseFields =
  "<key>CFBundleIdentifier</key><string>com.example.valid</string>" +
  "<key>CFBundleVersion</key><string>91</string>";

test("XML and binary plist yield identical actual metadata and build version", async () => {
  for (const format of ["xml", "binary"])
    assert.deepEqual(
      parsePersonalIpaPlist(await readFile(join(directory, `${format}.plist`))),
      expected,
    );
});

test("server reads the primary app plist rather than a widget or filename", async () => {
  for (const format of ["xml", "binary"])
    assert.deepEqual(
      await readPersonalIpaMetadata(join(directory, `${format}.ipa`)),
      expected,
    );
});

test("file-backed reader can inspect a large IPA without a full-file buffer", async () => {
  const path = join(directory, "large.ipa");
  assert.ok((await stat(path)).size > 64 * 1024 * 1024);
  assert.deepEqual(await readPersonalIpaMetadata(path), expected);
});

test("missing display title uses the actual bundle name then identifier", async () => {
  assert.equal(
    parsePersonalIpaPlist(await readFile(join(directory, "fallback.plist")))
      .title,
    "Fallback name",
  );
  assert.equal(
    parsePersonalIpaPlist(
      await readFile(join(directory, "identifier-title.plist")),
    ).title,
    expected.bundleIdentifier,
  );
});

test("predefined entities, numeric references and CDATA are safe literal text", () => {
  const result = parsePersonalIpaPlist(
    xml(
      baseFields +
        "<key>CFBundleDisplayName</key><string>A &amp; B &lt; C &quot; D &apos; &#x1F680; &#169;<![CDATA[ &raw; <tag> ]]></string>",
    ),
  );
  assert.equal(result.title, "A & B < C \" D ' 🚀 © &raw; <tag> ".trim());
});

test("unknown, external and malformed XML entities are rejected without expansion", () => {
  for (const value of [
    "&custom;",
    "&",
    "&#0;",
    "&#xD800;",
    "&#1114112;",
    "&amp",
    "]]>",
  ])
    assert.throws(() =>
      parsePersonalIpaPlist(
        xml(baseFields + `<key>Extra</key><string>${value}</string>`),
      ),
    );
  assert.throws(() =>
    parsePersonalIpaPlist(
      new TextEncoder().encode(
        '<!DOCTYPE plist [<!ENTITY x SYSTEM "file:///etc/passwd">]><plist version="1.0"><dict>' +
          baseFields +
          "<key>Extra</key><string>&x;</string></dict></plist>",
      ),
    ),
  );
  // The rejection path is linear even when no semicolon terminates many '&'.
  assert.throws(() =>
    parsePersonalIpaPlist(
      xml(
        baseFields + `<key>Extra</key><string>${"&".repeat(200_000)}</string>`,
      ),
    ),
  );
});

test("metadata must be bounded strings and cannot include invalid XML characters", async () => {
  for (const body of [
    "<key>CFBundleIdentifier</key><string>missing-dot</string><key>CFBundleVersion</key><string>1</string>",
    "<key>CFBundleIdentifier</key><string>com.example.valid</string>",
    "<key>CFBundleIdentifier</key><string>com.example.valid</string><key>CFBundleVersion</key><integer>1</integer>",
    baseFields +
      "<key>CFBundleDisplayName</key><string>" +
      "x".repeat(161) +
      "</string>",
    baseFields + "<key>MinimumOSVersion</key><string>iOS 15+</string>",
    baseFields + "<key>CFBundleDisplayName</key><string>bad&#x7F;name</string>",
    baseFields +
      "<key>CFBundleDisplayName</key><string>bad&#xFFFE;name</string>",
  ])
    assert.throws(() => parsePersonalIpaPlist(xml(body)));
  for (const field of ["CFBundleDisplayName", "CFBundleVersion"]) {
    const bytes = await readFile(
      join(directory, field + "-noncharacter.plist"),
    );
    assert.throws(() => parsePersonalIpaPlist(bytes));
  }
});

test("XML duplicates, excessive nesting and extra roots fail closed", () => {
  for (const value of [
    xml(baseFields + "<key>CFBundleVersion</key><string>999</string>"),
    xml(
      baseFields +
        "<key>Extra</key>" +
        "<array>".repeat(70) +
        "<string>x</string>" +
        "</array>".repeat(70),
    ),
    new TextEncoder().encode(
      '<plist version="1.0"><dict>' + baseFields + "</dict><dict/></plist>",
    ),
    xml(baseFields + "<key>Extra</key><key>invalid value</key>"),
    xml(baseFields + "<key>Extra</key><string>broken</strings>"),
    new Uint8Array(2 * 1024 * 1024 + 1),
  ])
    assert.throws(() => parsePersonalIpaPlist(value));
});

function binaryObjects(objects, root = 0) {
  const parts = [Buffer.from("bplist00")];
  const offsets = [];
  let length = 8;
  for (const object of objects) {
    offsets.push(length);
    parts.push(Buffer.from(object));
    length += object.length;
  }
  const table = new Uint8Array(objects.length * 2);
  const tableView = new DataView(table.buffer);
  offsets.forEach((offset, index) => tableView.setUint16(index * 2, offset));
  const trailer = new Uint8Array(32);
  const view = new DataView(trailer.buffer);
  trailer[6] = 2;
  trailer[7] = 1;
  view.setUint32(12, objects.length);
  view.setUint32(20, root);
  view.setUint32(28, length);
  return Buffer.concat([...parts, table, trailer]);
}

test("binary cycles, invalid references, object counts and nesting are rejected", async () => {
  const cycle = binaryObjects([
    [0xd1, 1, 0],
    [0x51, 0x78],
  ]);
  const badReference = binaryObjects([
    [0xd1, 1, 255],
    [0x51, 0x78],
  ]);
  const badCount = Buffer.from(await readFile(join(directory, "binary.plist")));
  badCount.writeUInt32BE(100_001, badCount.length - 20);
  const duplicateOffsets = binaryObjects([
    [0xd1, 1, 2],
    [0x51, 0x78],
    [0x51, 0x79],
  ]);
  const table = duplicateOffsets.readUInt32BE(duplicateOffsets.length - 4);
  duplicateOffsets[table + 2] = duplicateOffsets[table];
  duplicateOffsets[table + 3] = duplicateOffsets[table + 1];
  for (const bytes of [
    cycle,
    badReference,
    badCount,
    duplicateOffsets,
    await readFile(join(directory, "deep.plist")),
  ])
    assert.throws(() => parsePersonalIpaPlist(bytes));
});

test("ambiguous, missing, oversized or corrupt primary IPA metadata is rejected", async () => {
  for (const name of ["ambiguous", "widget-only", "oversize", "corrupt"])
    await assert.rejects(() =>
      readPersonalIpaMetadata(join(directory, name + ".ipa")),
    );
});

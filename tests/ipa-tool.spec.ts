import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { deflateRawSync } from "node:zlib";

const toolPath = "/tools/info-plist.html";
const xmlPlist = Buffer.from(
  '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>test.tapli.fixture</string><key>CFBundleVersion</key><string>17</string><key>Note</key><string>TAPLI_LOCAL_ONLY_SENTINEL</string></dict></plist>',
);
const binaryPlist = Buffer.from(
  "YnBsaXN0MDDSAQIDBF8QEkNGQnVuZGxlSWRlbnRpZmllcl8QD0NGQnVuZGxlVmVyc2lvbl8QEnRlc3QudGFwbGkuZml4dHVyZVIxNwgNIjRJAAAAAAAAAQEAAAAAAAAABQAAAAAAAAAAAAAAAAAAAEw=",
  "base64",
);

type FixtureEntry = {
  name: string;
  bytes: Buffer;
  compressed?: boolean;
  corruptCrc?: boolean;
};

// Small ZIP fixtures follow the public file format independently of the reader.
function crc32(bytes: Uint8Array): number {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++)
      value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return (value ^ 0xffffffff) >>> 0;
}

function fixtureZip(entries: FixtureEntry[]): Buffer {
  const locals: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name);
    const data = entry.compressed ? deflateRawSync(entry.bytes) : entry.bytes;
    const method = entry.compressed ? 8 : 0;
    const checksum = (crc32(entry.bytes) ^ (entry.corruptCrc ? 1 : 0)) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(entry.bytes.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(entry.bytes.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    directory.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, central, end]);
}

function ipa(bytes: Buffer, compressed = false): Buffer {
  return fixtureZip([
    { name: "Payload/Demo.app/Info.plist", bytes, compressed },
    { name: "Payload/Demo.app/Demo", bytes: Buffer.from("NOT_METADATA") },
  ]);
}

async function openTool(page: Page) {
  await page.goto(toolPath, { waitUntil: "networkidle" });
  await expect(page.locator("#ipa-files")).toHaveAttribute("multiple", "");
  await expect(page.locator("#download-all")).toBeHidden();
}

async function downloadBytes(page: Page, selector: string): Promise<Buffer> {
  const pending = page.waitForEvent("download");
  await page.locator(selector).first().click();
  const download = await pending;
  const file = await download.path();
  expect(file).not.toBeNull();
  return readFile(file!);
}

// The metadata bundle is deliberately an uncompressed ZIP: inspect the consumer
// bytes and require that no IPA executable or source archive was included.
function storedZipContents(zip: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  let offset = 0;
  while (zip.readUInt32LE(offset) === 0x04034b50) {
    expect(zip.readUInt16LE(offset + 8)).toBe(0);
    const size = zip.readUInt32LE(offset + 18);
    const nameLength = zip.readUInt16LE(offset + 26);
    const extraLength = zip.readUInt16LE(offset + 28);
    const name = zip.subarray(offset + 30, offset + 30 + nameLength).toString();
    const start = offset + 30 + nameLength + extraLength;
    const bytes = zip.subarray(start, start + size);
    expect(files.has(name)).toBe(false);
    expect(name).toMatch(/\.plist$|^inventory\.json$/);
    expect(name).not.toMatch(/[\\/]|\.\./);
    expect(crc32(bytes)).toBe(zip.readUInt32LE(offset + 14));
    files.set(name, bytes);
    offset = start + size;
  }
  expect(zip.readUInt32LE(offset)).toBe(0x02014b50);
  return files;
}

test("local extraction preserves stored XML and deflated binary plists without uploading files", async ({
  page,
}) => {
  await openTool(page);
  const requests: string[] = [];
  page.on("request", (request) => {
    if (/^https?:/.test(request.url()))
      requests.push(`${request.method()} ${request.url()}`);
  });
  await page.locator("#ipa-files").setInputFiles([
    {
      name: "stored_owner@example.invalid.ipa",
      mimeType: "application/zip",
      buffer: ipa(xmlPlist),
    },
    {
      name: "deflated_owner@example.invalid.ipa",
      mimeType: "application/zip",
      buffer: ipa(binaryPlist, true),
    },
  ]);
  await page.locator("#extract").click();
  await expect(page.locator("#results a[download]")).toHaveCount(2);
  await expect(page.locator("#download-all")).toBeVisible();
  await expect(page.locator("#results")).not.toContainText("@");
  expect(await downloadBytes(page, "#results a[download]")).toEqual(xmlPlist);
  const second = page.locator("#results a[download]").nth(1);
  const download = page.waitForEvent("download");
  await second.click();
  const secondPath = await (await download).path();
  expect(await readFile(secondPath!)).toEqual(binaryPlist);
  const bundle = storedZipContents(await downloadBytes(page, "#download-all"));
  expect(bundle.size).toBe(3);
  const inventory = JSON.parse(bundle.get("inventory.json")!.toString());
  expect(inventory).toMatchObject([
    {
      sourceLabel: "stored",
      sourceSizeBytes: ipa(xmlPlist).length,
      entryName: "Payload/Demo.app/Info.plist",
    },
    {
      sourceLabel: "deflated",
      sourceSizeBytes: ipa(binaryPlist, true).length,
      entryName: "Payload/Demo.app/Info.plist",
    },
  ]);
  expect(bundle.get("inventory.json")!.toString()).not.toContain("@");
  for (const entry of inventory) expect(bundle.has(entry.file)).toBe(true);
  bundle.delete("inventory.json");
  expect(
    [...bundle.values()].map((value) => value.toString("base64")).sort(),
  ).toEqual(
    [xmlPlist.toString("base64"), binaryPlist.toString("base64")].sort(),
  );
  expect(requests).toEqual([]);
  await page.locator("#reset").click();
  await expect(page.locator("#results a[download]")).toHaveCount(0);
  await expect(page.locator("#download-all")).toBeHidden();
  expect(
    await page
      .locator("#ipa-files")
      .evaluate((input: HTMLInputElement) => input.files?.length),
  ).toBe(0);
});

test("missing, ambiguous and checksum-corrupt plists never become downloadable results", async ({
  page,
}) => {
  await openTool(page);
  await page.locator("#ipa-files").setInputFiles([
    {
      name: "missing.ipa",
      mimeType: "application/zip",
      buffer: fixtureZip([
        { name: "Payload/Demo.app/Other.plist", bytes: xmlPlist },
      ]),
    },
    {
      name: "ambiguous.ipa",
      mimeType: "application/zip",
      buffer: fixtureZip([
        { name: "Payload/One.app/Info.plist", bytes: xmlPlist },
        { name: "Payload/Two.app/Info.plist", bytes: binaryPlist },
      ]),
    },
    {
      name: "corrupt.ipa",
      mimeType: "application/zip",
      buffer: fixtureZip([
        {
          name: "Payload/Demo.app/Info.plist",
          bytes: xmlPlist,
          compressed: true,
          corruptCrc: true,
        },
      ]),
    },
  ]);
  await page.locator("#extract").click();
  await expect(page.locator("#extract")).toBeEnabled();
  for (const name of ["missing", "ambiguous", "corrupt"])
    await expect(page.locator("#results")).toContainText(name);
  await expect(page.locator("#results .error")).toHaveCount(3);
  await expect(page.locator("#results a[download]")).toHaveCount(0);
  await expect(page.locator("#download-all")).toBeHidden();
});

test("an IPA filename is displayed as text instead of executing markup", async ({
  page,
}) => {
  await openTool(page);
  let dialogs = 0;
  page.on("dialog", async (dialog) => {
    dialogs++;
    await dialog.dismiss();
  });
  const name = "<img src=x onerror=alert(1)>.ipa";
  await page.locator("#ipa-files").setInputFiles({
    name,
    mimeType: "application/zip",
    buffer: ipa(xmlPlist),
  });
  await page.locator("#extract").click();
  await expect(page.locator("#results a[download]")).toHaveCount(1);
  await expect(page.locator("#results")).toContainText(name.slice(0, -4));
  await expect(page.locator("#results img, #results script")).toHaveCount(0);
  expect(dialogs).toBe(0);
  expect(await downloadBytes(page, "#results a[download]")).toEqual(xmlPlist);
});

test("a local IPA above the Drive limit is read by bounded slices", async ({
  page,
}) => {
  await openTool(page);
  const zip = ipa(binaryPlist, true);
  const result = await page.evaluate(
    async (source) => {
      const small = Uint8Array.from(source);
      const view = new DataView(small.buffer);
      const originalDirectoryOffset = view.getUint32(small.length - 6, true);
      const padding = 280 * 1024 * 1024;
      view.setUint32(small.length - 6, originalDirectoryOffset + padding, true);
      const segments = [
        { offset: 0, bytes: small.slice(0, originalDirectoryOffset) },
        {
          offset: originalDirectoryOffset + padding,
          bytes: small.slice(originalDirectoryOffset),
        },
      ];
      let readBytes = 0;
      let maxSlice = 0;
      class VirtualLargeIpa extends Blob {
        get size() {
          return small.length + padding;
        }
        slice(start = 0, end = this.size) {
          start = start < 0 ? Math.max(this.size + start, 0) : start;
          end =
            end < 0 ? Math.max(this.size + end, 0) : Math.min(end, this.size);
          const length = Math.max(end - start, 0);
          if (length > 17 * 1024 * 1024)
            throw new Error("Attempt to read the entire source IPA");
          readBytes += length;
          maxSlice = Math.max(maxSlice, length);
          const bytes = new Uint8Array(length);
          for (const segment of segments) {
            const from = Math.max(start, segment.offset);
            const to = Math.min(end, segment.offset + segment.bytes.length);
            if (to > from)
              bytes.set(
                segment.bytes.subarray(
                  from - segment.offset,
                  to - segment.offset,
                ),
                from - start,
              );
          }
          return new Blob([bytes]);
        }
      }
      // The dynamic module import is the only request in this parser-specific check.
      const moduleUrl = new URL("/tools/ipa-reader.js", location.href).href;
      const { extractInfoPlist } = await import(moduleUrl);
      const original = new VirtualLargeIpa();
      const extracted = await extractInfoPlist(original);
      return {
        size: original.size,
        readBytes,
        maxSlice,
        bytes: Array.from(extracted.bytes as Uint8Array),
        path: extracted.entryName as string,
      };
    },
    [...zip],
  );
  expect(result.size).toBeGreaterThan(256 * 1024 * 1024);
  expect(result.readBytes).toBeLessThan(100 * 1024);
  expect(result.maxSlice).toBeLessThan(100 * 1024);
  expect(result.bytes).toEqual([...binaryPlist]);
  expect(result.path).toBe("Payload/Demo.app/Info.plist");
});

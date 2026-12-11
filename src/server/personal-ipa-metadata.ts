import { openAsBlob } from "node:fs";
import { extractInfoPlist } from "../../public/tools/ipa-reader.js";

const MAX_PLIST = 2 * 1024 * 1024;
const MAX_OBJECTS = 100_000;
const MAX_REFERENCES = 200_000;
const MAX_DEPTH = 64;

type Plist = string | null | Map<string, Plist> | Plist[];

export type PersonalIpaMetadata = {
  bundleIdentifier: string;
  bundleVersion: string;
  title: string;
  minimumIos?: string;
  version?: string;
};

function invalid(): never {
  throw new Error("Не удалось прочитать структуру Info.plist в IPA.");
}

function validXmlCodePoint(value: number) {
  return (
    value === 9 ||
    value === 10 ||
    value === 13 ||
    (value >= 0x20 && value <= 0xd7ff) ||
    (value >= 0xe000 && value <= 0xfffd) ||
    (value >= 0x10000 && value <= 0x10ffff)
  );
}

function entities(value: string) {
  // Only the five predefined XML entities and scalar numeric references exist.
  // There is no DTD resolver, external fetch or entity expansion mechanism.
  return value.replace(
    /&(?:amp|lt|gt|quot|apos|#[0-9]{1,7}|#x[0-9a-fA-F]{1,6});|&/g,
    (entity) => {
      if (entity === "&") invalid();
      const name = entity.slice(1, -1);
      const predefined: Record<string, string> = {
        amp: "&",
        lt: "<",
        gt: ">",
        quot: '"',
        apos: "'",
      };
      if (name && Object.hasOwn(predefined, name)) return predefined[name];
      const point = name.startsWith("#x")
        ? Number.parseInt(name.slice(2), 16)
        : Number.parseInt(name.slice(1), 10);
      if (!validXmlCodePoint(point)) invalid();
      return String.fromCodePoint(point);
    },
  );
}

function parseXml(bytes: Uint8Array): Plist {
  let text: string;
  try {
    const encoding =
      bytes[0] === 0xff && bytes[1] === 0xfe
        ? "utf-16le"
        : bytes[0] === 0xfe && bytes[1] === 0xff
          ? "utf-16be"
          : "utf-8";
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    invalid();
  }
  for (const point of text!) {
    if (!validXmlCodePoint(point.codePointAt(0)!)) invalid();
  }
  let position = 0;
  let objects = 0;

  function trivia() {
    while (true) {
      const whitespace = /^[\t\n\r ]+/.exec(text.slice(position));
      if (whitespace) position += whitespace[0].length;
      if (!text.startsWith("<!--", position)) return;
      const end = text.indexOf("-->", position + 4);
      if (end < 0 || text.slice(position + 4, end).includes("--")) invalid();
      position = end + 3;
    }
  }

  trivia();
  if (text.startsWith("<?xml", position)) {
    const declaration =
      /^<\?xml\s+version=["']1\.0["'](?:\s+encoding=["'](?:UTF-8|utf-8|UTF-16|utf-16)["'])?(?:\s+standalone=["'](?:yes|no)["'])?\s*\?>/.exec(
        text.slice(position),
      );
    if (!declaration) invalid();
    position += declaration[0].length;
    trivia();
  }
  if (text.startsWith("<!DOCTYPE", position)) {
    const doctype =
      /^<!DOCTYPE\s+plist\s+PUBLIC\s+["']-\/\/Apple\/\/DTD PLIST 1\.0\/\/EN["']\s+["']https?:\/\/www\.apple\.com\/DTDs\/PropertyList-1\.0\.dtd["']\s*>/.exec(
        text.slice(position),
      );
    if (!doctype) invalid();
    position += doctype[0].length;
    trivia();
  }
  const wrapper = /^<plist\s+version=["']1\.0["']\s*>/.exec(
    text.slice(position),
  );
  if (!wrapper) invalid();
  position += wrapper[0].length;

  function close(name: string) {
    trivia();
    const closing = new RegExp(`^<\\/${name}\\s*>`).exec(text.slice(position));
    if (!closing) invalid();
    position += closing[0].length;
  }

  function scalar(name: string, empty: boolean): string {
    if (empty) return "";
    let result = "";
    while (position < text.length) {
      if (text.startsWith(`</${name}`, position)) {
        close(name);
        return result;
      }
      if (text.startsWith("<!--", position)) {
        const end = text.indexOf("-->", position + 4);
        if (end < 0 || text.slice(position + 4, end).includes("--")) invalid();
        position = end + 3;
        continue;
      }
      if (text.startsWith("<![CDATA[", position)) {
        const end = text.indexOf("]]>", position + 9);
        if (end < 0) invalid();
        result += text.slice(position + 9, end);
        position = end + 3;
        continue;
      }
      if (text[position] === "<") invalid();
      const end = text.indexOf("<", position);
      if (end < 0) invalid();
      const raw = text.slice(position, end);
      if (raw.includes("]]>")) invalid();
      result += entities(raw);
      position = end;
      if (
        !text.startsWith(`</${name}`, position) &&
        !text.startsWith("<!--", position) &&
        !text.startsWith("<![CDATA[", position)
      )
        invalid();
    }
    invalid();
  }

  function value(depth: number): Plist {
    if (depth > MAX_DEPTH || ++objects > MAX_OBJECTS) invalid();
    trivia();
    const opening =
      /^<(dict|array|string|key|integer|real|date|data|true|false)\s*(\/?)>/.exec(
        text.slice(position),
      );
    if (!opening) invalid();
    const [, name, slash] = opening;
    position += opening[0].length;
    if (name === "dict") {
      const dictionary = new Map<string, Plist>();
      if (slash) return dictionary;
      while (true) {
        trivia();
        if (text.startsWith("</dict", position)) {
          close("dict");
          return dictionary;
        }
        if (!/^<key\s*(?:\/?)>/.test(text.slice(position))) invalid();
        const key = value(depth + 1);
        if (typeof key !== "string" || dictionary.has(key)) invalid();
        trivia();
        // A key is only valid in a dictionary's key position.
        if (/^<key[\s/>]/.test(text.slice(position))) invalid();
        dictionary.set(key, value(depth + 1));
      }
    }
    if (name === "array") {
      const values: Plist[] = [];
      if (slash) return values;
      while (true) {
        trivia();
        if (text.startsWith("</array", position)) {
          close("array");
          return values;
        }
        if (/^<key[\s/>]/.test(text.slice(position))) invalid();
        values.push(value(depth + 1));
      }
    }
    const raw = scalar(name, Boolean(slash));
    if (name === "key" || name === "string") return raw;
    if ((name === "true" || name === "false") && raw.trim()) invalid();
    if (
      name === "integer" &&
      !/^[+-]?(?:[0-9]+|0x[0-9a-fA-F]+)$/.test(raw.trim())
    )
      invalid();
    if (
      name === "real" &&
      !/^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(
        raw.trim(),
      )
    )
      invalid();
    if (
      name === "date" &&
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(raw.trim())
    )
      invalid();
    if (
      name === "data" &&
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
        raw.replace(/\s/g, ""),
      )
    )
      invalid();
    return null;
  }

  const result = value(0);
  close("plist");
  trivia();
  if (position !== text.length) invalid();
  return result;
}

function parseBinary(bytes: Uint8Array): Plist {
  if (bytes.length < 40) invalid();
  const trailer = bytes.length - 32;
  const offsetWidth = bytes[trailer + 6];
  const referenceWidth = bytes[trailer + 7];

  function integer(position: number, width: number, limit = bytes.length) {
    if (
      ![1, 2, 4, 8].includes(width) ||
      position < 0 ||
      position + width > limit
    )
      invalid();
    let result = 0;
    for (let index = 0; index < width; index++) {
      result = result * 256 + bytes[position + index];
      if (!Number.isSafeInteger(result)) invalid();
    }
    return result;
  }

  const count = integer(trailer + 8, 8);
  const root = integer(trailer + 16, 8);
  const table = integer(trailer + 24, 8);
  if (
    !count ||
    count > MAX_OBJECTS ||
    root >= count ||
    table < 8 ||
    table > trailer ||
    ![1, 2, 4, 8].includes(offsetWidth) ||
    ![1, 2, 4, 8].includes(referenceWidth) ||
    count * offsetWidth !== trailer - table
  )
    invalid();
  const offsets = Array.from({ length: count }, (_, index) =>
    integer(table + index * offsetWidth, offsetWidth, trailer),
  );
  if (offsets.some((offset) => offset < 8 || offset >= table)) invalid();
  const sorted = [...offsets].sort((a, b) => a - b);
  if (new Set(sorted).size !== count) invalid();
  const limits = new Map(
    sorted.map((offset, index) => [offset, sorted[index + 1] ?? table]),
  );
  const cache = new Map<number, Plist>();
  const pending = new Set<number>();
  let references = 0;

  function object(index: number, depth: number): Plist {
    if (depth > MAX_DEPTH || index >= count || pending.has(index)) invalid();
    if (cache.has(index)) return cache.get(index)!;
    pending.add(index);
    let position = offsets[index];
    const limit = limits.get(position)!;
    const marker = bytes[position++];
    const type = marker >> 4;
    const info = marker & 15;

    function range(length: number) {
      if (
        !Number.isSafeInteger(length) ||
        length < 0 ||
        length > limit - position
      )
        invalid();
      const start = position;
      position += length;
      return bytes.subarray(start, position);
    }

    function length() {
      if (info !== 15) return info;
      if (position >= limit) invalid();
      const sizeMarker = bytes[position++];
      if (sizeMarker >> 4 !== 1 || (sizeMarker & 15) > 3) invalid();
      const width = 2 ** (sizeMarker & 15);
      const result = integer(position, width, limit);
      position += width;
      return result;
    }

    function reference() {
      if (++references > MAX_REFERENCES) invalid();
      const next = integer(position, referenceWidth, limit);
      position += referenceWidth;
      if (next >= count) invalid();
      return next;
    }

    let result: Plist;
    if (type === 0) {
      if (![0, 8, 9].includes(info)) invalid();
      result = null;
    } else if (type === 1) {
      if (info > 4) invalid();
      range(2 ** info);
      result = null;
    } else if (type === 2 || type === 3) {
      if ((type === 2 && ![2, 3].includes(info)) || (type === 3 && info !== 3))
        invalid();
      range(2 ** info);
      result = null;
    } else if (type === 4) {
      range(length());
      result = null;
    } else if (type === 5 || type === 6) {
      const raw = range(length() * (type === 6 ? 2 : 1));
      if (type === 5 && raw.some((value) => value > 127)) invalid();
      try {
        result = new TextDecoder(type === 6 ? "utf-16be" : "utf-8", {
          fatal: true,
          ignoreBOM: true,
        }).decode(raw);
      } catch {
        invalid();
      }
    } else if (type === 8) {
      range(info + 1);
      result = null;
    } else if ([10, 11, 12, 13].includes(type)) {
      const size = length();
      const slots = size * (type === 13 ? 2 : 1);
      if (slots > MAX_REFERENCES || slots * referenceWidth > limit - position)
        invalid();
      const indexes = Array.from({ length: slots }, reference);
      if (type === 13) {
        const dictionary = new Map<string, Plist>();
        for (let item = 0; item < size; item++) {
          const key = object(indexes[item], depth + 1);
          if (typeof key !== "string" || dictionary.has(key)) invalid();
          dictionary.set(key, object(indexes[item + size], depth + 1));
        }
        result = dictionary;
      } else result = indexes.map((next) => object(next, depth + 1));
    } else invalid();
    pending.delete(index);
    cache.set(index, result!);
    return result!;
  }

  return object(root, 0);
}

/** Read metadata only; this does not verify signing, licensing or iOS compatibility. */
export function parsePersonalIpaPlist(bytes: Uint8Array): PersonalIpaMetadata {
  if (
    !(bytes instanceof Uint8Array) ||
    !bytes.length ||
    bytes.length > MAX_PLIST
  )
    invalid();
  const binary = new TextDecoder().decode(bytes.subarray(0, 8)) === "bplist00";
  const root = binary ? parseBinary(bytes) : parseXml(bytes);
  if (!(root instanceof Map)) invalid();
  const document = root;

  function field(key: string, maximum: number, required = false) {
    const raw = document.get(key);
    if (raw === undefined && !required) return undefined;
    if (
      typeof raw !== "string" ||
      !raw.trim() ||
      raw.length > maximum ||
      /[\u0000-\u001f\u007f]/.test(raw) ||
      [...raw].some((point) => !validXmlCodePoint(point.codePointAt(0)!))
    )
      throw new Error(
        `В Info.plist отсутствует или некорректно указано поле ${key}.`,
      );
    return raw.trim();
  }
  const bundleIdentifier = field("CFBundleIdentifier", 255, true)!;
  if (!/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(bundleIdentifier))
    throw new Error("В IPA указан неподдерживаемый идентификатор приложения.");
  const bundleVersion = field("CFBundleVersion", 64, true)!;
  // iOS uses CFBundleVersion for OTA metadata, never a guessed marketing version.
  const title =
    field("CFBundleDisplayName", 160) ??
    field("CFBundleName", 160) ??
    bundleIdentifier;
  const minimumIos = field("MinimumOSVersion", 32);
  if (minimumIos && !/^\d+(?:\.\d+){0,3}$/.test(minimumIos))
    throw new Error("В IPA некорректно указана минимальная версия iOS.");
  const version = field("CFBundleShortVersionString", 64);
  return {
    bundleIdentifier,
    bundleVersion,
    title,
    ...(minimumIos ? { minimumIos } : {}),
    ...(version ? { version } : {}),
  };
}

/** The backing upload must be complete and immutable before this function runs. */
export async function readPersonalIpaMetadata(
  path: string,
): Promise<PersonalIpaMetadata> {
  const blob = await openAsBlob(path);
  const { bytes } = await extractInfoPlist(blob);
  return parsePersonalIpaPlist(bytes);
}

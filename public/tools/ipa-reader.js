// Local ZIP metadata extraction only. This module never uploads or executes IPA files.
const MAX_DIRECTORY = 16 * 1024 * 1024;
const MAX_PLIST = 2 * 1024 * 1024;
const MAX_ENTRIES = 100000;
const MAX_OUTPUT = 100 * 1024 * 1024;
const utf8 = new TextDecoder("utf-8");
const encoder = new TextEncoder();

const crcTable = new Uint32Array(256);
for (let index = 0; index < 256; index++) {
  let value = index;
  for (let bit = 0; bit < 8; bit++)
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  crcTable[index] = value >>> 0;
}

function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes)
    value = crcTable[(value ^ byte) & 255] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

function fail(message) {
  throw new Error(message);
}

function safeRange(start, length, size) {
  return (
    Number.isSafeInteger(start) &&
    Number.isSafeInteger(length) &&
    start >= 0 &&
    length >= 0 &&
    start <= size &&
    length <= size - start
  );
}

async function section(file, start, length) {
  if (!safeRange(start, length, file.size))
    fail("Структура IPA повреждена: данные выходят за границы файла.");
  const bytes = new Uint8Array(
    await file.slice(start, start + length).arrayBuffer(),
  );
  if (bytes.length !== length)
    fail("Не удалось полностью прочитать выбранный IPA.");
  return bytes;
}

function equalBytes(left, right) {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

function checkExtra(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  while (offset < bytes.length) {
    if (offset + 4 > bytes.length)
      fail("Повреждены дополнительные поля ZIP внутри IPA.");
    const tag = view.getUint16(offset, true);
    const length = view.getUint16(offset + 2, true);
    offset += 4;
    if (length > bytes.length - offset)
      fail("Повреждены дополнительные поля ZIP внутри IPA.");
    if (tag === 1)
      fail(
        "Этот IPA использует ZIP64. Для него нужен другой способ извлечения.",
      );
    offset += length;
  }
}

function checkFlags(flags, method) {
  if (flags & 0x2041)
    fail("ZIP-архив защищён паролем. Извлечь Info.plist без пароля нельзя.");
  const supported = 0x0808 | (method === 8 ? 0x0006 : 0);
  if (flags & ~supported)
    fail("В этом IPA используются неподдерживаемые параметры ZIP.");
  if (method !== 0 && method !== 8)
    fail("Способ сжатия Info.plist в этом IPA пока не поддерживается.");
}

async function inflate(blob, expectedLength) {
  let decompressor;
  try {
    decompressor = new DecompressionStream("deflate-raw");
  } catch {
    fail(
      "Браузер не поддерживает распаковку этого IPA. Откройте страницу в обновлённом браузере на компьютере.",
    );
  }
  const reader = blob.stream().pipeThrough(decompressor).getReader();
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value.length > Math.min(MAX_PLIST, expectedLength) - length)
        fail("Размер распакованного Info.plist не совпадает с данными IPA.");
      length += value.length;
      chunks.push(value);
    }
    if (length !== expectedLength)
      fail("Info.plist извлечён не полностью: размер не совпадает.");
  } catch (error) {
    try {
      await reader.cancel();
    } catch {
      // The decompressor can already be in an errored state.
    }
    if (error instanceof Error && error.message.startsWith("Размер "))
      throw error;
    if (error instanceof Error && error.message.startsWith("Info.plist "))
      throw error;
    fail("Не удалось распаковать Info.plist: данные IPA повреждены.");
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

/** Read the primary app's original plist without loading the complete IPA. */
export async function extractInfoPlist(file) {
  if (
    !(file instanceof Blob) ||
    !Number.isSafeInteger(file.size) ||
    file.size < 22
  )
    fail("Выберите непустой IPA-файл.");

  const tailStart = Math.max(0, file.size - (65535 + 22));
  const tail = await section(file, tailStart, file.size - tailStart);
  const tailView = new DataView(tail.buffer);
  let endOffset = -1;
  for (let offset = tail.length - 22; offset >= 0; offset--) {
    if (
      tailView.getUint32(offset, true) === 0x06054b50 &&
      offset + 22 + tailView.getUint16(offset + 20, true) === tail.length
    ) {
      endOffset = offset;
      break;
    }
  }
  if (endOffset < 0)
    fail("Не найден ZIP-каталог. Проверьте, что выбран полноценный IPA-файл.");
  const end = tailView;
  const disk = end.getUint16(endOffset + 4, true);
  const directoryDisk = end.getUint16(endOffset + 6, true);
  const diskEntries = end.getUint16(endOffset + 8, true);
  const entries = end.getUint16(endOffset + 10, true);
  const directoryLength = end.getUint32(endOffset + 12, true);
  const directoryOffset = end.getUint32(endOffset + 16, true);
  if (
    entries === 0xffff ||
    diskEntries === 0xffff ||
    directoryLength === 0xffffffff ||
    directoryOffset === 0xffffffff
  )
    fail("Этот IPA использует ZIP64. Для него нужен другой способ извлечения.");
  if (disk || directoryDisk || diskEntries !== entries)
    fail("IPA состоит из нескольких частей. Нужен один полный файл.");
  if (
    entries > MAX_ENTRIES ||
    directoryLength > MAX_DIRECTORY ||
    !safeRange(directoryOffset, directoryLength, tailStart + endOffset)
  )
    fail("ZIP-каталог IPA слишком большой или повреждён.");

  const directory = await section(file, directoryOffset, directoryLength);
  const view = new DataView(directory.buffer);
  let offset = 0;
  let selected = null;
  for (let index = 0; index < entries; index++) {
    if (
      offset + 46 > directory.length ||
      view.getUint32(offset, true) !== 0x02014b50
    )
      fail("Повреждён список файлов внутри IPA.");
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const crc = view.getUint32(offset + 16, true);
    const compressedLength = view.getUint32(offset + 20, true);
    const length = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const startDisk = view.getUint16(offset + 34, true);
    const localOffset = view.getUint32(offset + 42, true);
    const recordLength = 46 + nameLength + extraLength + commentLength;
    if (recordLength > directory.length - offset)
      fail("Повреждены названия файлов в ZIP-каталоге IPA.");
    if (
      compressedLength === 0xffffffff ||
      length === 0xffffffff ||
      localOffset === 0xffffffff ||
      startDisk === 0xffff
    )
      fail(
        "Этот IPA использует ZIP64. Для него нужен другой способ извлечения.",
      );
    if (startDisk)
      fail("IPA состоит из нескольких частей. Нужен один полный файл.");
    const nameBytes = directory.slice(offset + 46, offset + 46 + nameLength);
    const name = utf8.decode(nameBytes);
    checkExtra(
      directory.subarray(
        offset + 46 + nameLength,
        offset + 46 + nameLength + extraLength,
      ),
    );
    if (/^Payload\/[^/]+\.app\/Info\.plist$/.test(name)) {
      if (selected)
        fail(
          "В IPA несколько основных Info.plist. Нельзя выбрать приложение однозначно.",
        );
      if (name.includes("\\") || name.includes("\0"))
        fail("В IPA указано недопустимое имя файла Info.plist.");
      checkFlags(flags, method);
      if (!length || length > MAX_PLIST || compressedLength > MAX_PLIST)
        fail("Info.plist слишком большой или пустой. Предел — 2 МБ.");
      if (method === 0 && length !== compressedLength)
        fail("Размер несжатого Info.plist в IPA указан неверно.");
      selected = {
        name,
        nameBytes,
        flags,
        method,
        crc,
        compressedLength,
        length,
        localOffset,
      };
    }
    offset += recordLength;
  }
  if (offset !== directory.length)
    fail("ZIP-каталог содержит неподдерживаемые или повреждённые записи.");
  if (!selected)
    fail("В IPA не найден основной файл Payload/Приложение.app/Info.plist.");

  const header = await section(file, selected.localOffset, 30);
  const local = new DataView(header.buffer);
  if (local.getUint32(0, true) !== 0x04034b50)
    fail("Повреждён заголовок Info.plist в IPA.");
  const localFlags = local.getUint16(6, true);
  const localMethod = local.getUint16(8, true);
  const localCrc = local.getUint32(14, true);
  const localCompressedLength = local.getUint32(18, true);
  const localLength = local.getUint32(22, true);
  const nameLength = local.getUint16(26, true);
  const extraLength = local.getUint16(28, true);
  if (localFlags !== selected.flags || localMethod !== selected.method)
    fail("Данные заголовка Info.plist не совпадают с ZIP-каталогом IPA.");
  if (localLength === 0xffffffff || localCompressedLength === 0xffffffff)
    fail("Этот IPA использует ZIP64. Для него нужен другой способ извлечения.");
  const descriptor = Boolean(selected.flags & 8);
  if (
    ((!descriptor || localCrc !== 0) && localCrc !== selected.crc) ||
    ((!descriptor || localLength !== 0) && localLength !== selected.length) ||
    ((!descriptor || localCompressedLength !== 0) &&
      localCompressedLength !== selected.compressedLength)
  )
    fail(
      "Размер или контрольная сумма Info.plist не совпадают в заголовках IPA.",
    );
  const names = await section(
    file,
    selected.localOffset + 30,
    nameLength + extraLength,
  );
  if (!equalBytes(names.subarray(0, nameLength), selected.nameBytes))
    fail("Имя Info.plist не совпадает с ZIP-каталогом IPA.");
  checkExtra(names.subarray(nameLength));
  const dataOffset = selected.localOffset + 30 + nameLength + extraLength;
  if (!safeRange(dataOffset, selected.compressedLength, directoryOffset))
    fail("Данные Info.plist выходят за границы файловой части IPA.");
  const blob = file.slice(dataOffset, dataOffset + selected.compressedLength);
  const bytes =
    selected.method === 0
      ? new Uint8Array(await blob.arrayBuffer())
      : await inflate(blob, selected.length);
  if (bytes.length !== selected.length || crc32(bytes) !== selected.crc)
    fail("Проверка целостности Info.plist не пройдена: файл повреждён.");
  return { bytes, entryName: selected.name };
}

function outputName(name) {
  if (typeof name !== "string" || /[\\/]/.test(name))
    fail("Для архива нужны простые имена файлов без папок.");
  const cleaned = name
    .normalize("NFC")
    .replace(/[<>:"|?*\u0000-\u001f\u007f]/g, "_")
    .replace(/^\.+/, "")
    .replace(/[. ]+$/, "")
    .trim();
  if (
    !cleaned ||
    (!/\.plist$/i.test(cleaned) && cleaned !== "inventory.json") ||
    encoder.encode(cleaned).length > 240
  )
    fail("Название файла Info.plist слишком длинное или недопустимое.");
  return cleaned;
}

/** Build a small ZIP of original plists and an optional local inventory.json. */
export function buildMetadataZip(entries) {
  if (!Array.isArray(entries) || !entries.length || entries.length > 101)
    fail("В один архив можно добавить до 100 Info.plist и один файл описания.");
  const records = [];
  const names = new Set();
  let localOffset = 0;
  let directoryLength = 0;
  let contentLength = 0;
  let plistCount = 0;
  for (const entry of entries) {
    const name = outputName(entry?.name);
    if (name !== "inventory.json" && ++plistCount > 100)
      fail("В один архив можно добавить не больше 100 файлов Info.plist.");
    if (names.has(name.toLocaleLowerCase()))
      fail("Названия файлов Info.plist повторяются. Выберите разные имена.");
    names.add(name.toLocaleLowerCase());
    if (
      !(entry.bytes instanceof Uint8Array) ||
      !entry.bytes.length ||
      entry.bytes.length > MAX_PLIST
    )
      fail(
        "В архив можно добавлять только непустые Info.plist размером до 2 МБ.",
      );
    contentLength += entry.bytes.length;
    if (contentLength > MAX_OUTPUT)
      fail("Общий размер файлов Info.plist превышает 100 МБ.");
    const nameBytes = encoder.encode(name);
    const crc = crc32(entry.bytes);
    const local = new Uint8Array(30);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(12, 33, true); // 1980-01-01: no device timestamp disclosure.
    localView.setUint32(14, crc, true);
    localView.setUint32(18, entry.bytes.length, true);
    localView.setUint32(22, entry.bytes.length, true);
    localView.setUint16(26, nameBytes.length, true);
    const central = new Uint8Array(46);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(14, 33, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, entry.bytes.length, true);
    centralView.setUint32(24, entry.bytes.length, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint32(42, localOffset, true);
    records.push({ local, central, nameBytes, bytes: entry.bytes });
    localOffset += local.length + nameBytes.length + entry.bytes.length;
    directoryLength += central.length + nameBytes.length;
  }
  if (localOffset + directoryLength + 22 > MAX_OUTPUT)
    fail("Архив с данными Info.plist превышает 100 МБ.");
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, records.length, true);
  endView.setUint16(10, records.length, true);
  endView.setUint32(12, directoryLength, true);
  endView.setUint32(16, localOffset, true);
  return new Blob(
    [
      ...records.flatMap((record) => [
        record.local,
        record.nameBytes,
        record.bytes,
      ]),
      ...records.flatMap((record) => [record.central, record.nameBytes]),
      end,
    ],
    { type: "application/zip" },
  );
}

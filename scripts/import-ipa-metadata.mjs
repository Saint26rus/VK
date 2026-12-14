import { constants } from "node:fs";
import { open, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_REPORT_BYTES = 256 * 1024;
const MAX_ITEMS = 100;
const allowedItemKeys = new Set([
  "sourceSizeBytes",
  "sourceLabel",
  "bundleIdentifier",
  "bundleVersion",
  "version",
  "minimumIos",
  "displayName",
]);

class MetadataImportError extends Error {}

function requireValue(condition, message) {
  if (!condition) throw new MetadataImportError(message);
}

function record(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  );
}

function text(value, limit) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= limit &&
    value === value.trim() &&
    !/[^\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(value)
  );
}

export function parseMetadataReport(bytes) {
  requireValue(
    bytes instanceof Uint8Array && bytes.byteLength <= MAX_REPORT_BYTES,
    "Отчёт должен быть не больше 256 КиБ.",
  );
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new MetadataImportError("Отчёт должен быть корректным UTF-8 JSON.");
  }
}

/** Owner-supplied metadata enriches draft manifests only. Size matching is not
 * a cryptographic identity check and never verifies signing or installation.
 */
export function prepareMetadataImport(builds, report) {
  requireValue(
    record(report) &&
      Object.keys(report).every((key) =>
        ["schemaVersion", "items", "errors"].includes(key),
      ) &&
      report.schemaVersion === 1 &&
      Array.isArray(report.items) &&
      report.items.length > 0 &&
      report.items.length <= MAX_ITEMS &&
      Array.isArray(report.errors) &&
      report.errors.length <= MAX_ITEMS &&
      report.errors.every(record),
    "Неизвестный формат отчёта IPA.",
  );
  requireValue(Array.isArray(builds), "Некорректный реестр сборок.");
  const bySize = new Map();
  const appIds = new Set();
  for (const build of builds) {
    requireValue(
      record(build) &&
        typeof build.appId === "string" &&
        /^[a-z0-9-]+$/.test(build.appId) &&
        !appIds.has(build.appId) &&
        Number.isSafeInteger(build.sizeBytes) &&
        build.sizeBytes > 0 &&
        !bySize.has(build.sizeBytes),
      "В реестре есть неоднозначные сборки.",
    );
    appIds.add(build.appId);
    bySize.set(build.sizeBytes, build);
  }

  const sourceSizes = new Set();
  const updates = new Map();
  const importedAppIds = [];
  const unchangedAppIds = [];

  for (const item of report.items) {
    requireValue(
      record(item) &&
        Object.keys(item).every((key) => allowedItemKeys.has(key)) &&
        Number.isSafeInteger(item.sourceSizeBytes) &&
        item.sourceSizeBytes > 0 &&
        text(item.sourceLabel, 240) &&
        !/[@/\\]/.test(item.sourceLabel) &&
        text(item.bundleIdentifier, 255) &&
        /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(item.bundleIdentifier) &&
        text(item.bundleVersion, 64),
      "В отчёте некорректные данные приложения.",
    );
    for (const field of ["version", "minimumIos", "displayName"]) {
      if (Object.hasOwn(item, field))
        requireValue(
          text(item[field], field === "displayName" ? 160 : 64),
          "В отчёте некорректные дополнительные данные.",
        );
    }
    if (item.minimumIos !== undefined)
      requireValue(
        /^\d+(?:\.\d+){0,3}$/.test(item.minimumIos),
        "В отчёте некорректная минимальная версия iOS.",
      );
    requireValue(
      !sourceSizes.has(item.sourceSizeBytes),
      "В отчёте повторяются исходные файлы.",
    );
    sourceSizes.add(item.sourceSizeBytes);
    const build = bySize.get(item.sourceSizeBytes);
    requireValue(build !== undefined, "Размер IPA не найден в реестре сборок.");
    if (build.manifestStatus === "metadata-read") {
      requireValue(
        build.bundleIdentifier === item.bundleIdentifier &&
          build.bundleVersion === item.bundleVersion,
        "Отчёт противоречит ранее прочитанным данным IPA.",
      );
      unchangedAppIds.push(build.appId);
      continue;
    }
    requireValue(
      build.manifestStatus === "awaiting-metadata" &&
        build.bundleIdentifier === null &&
        build.bundleVersion === null &&
        build.installationVerified === false,
      "Состояние сборки не допускает импорт метаданных.",
    );
    const update = {
      ...build,
      bundleIdentifier: item.bundleIdentifier,
      bundleVersion: item.bundleVersion,
      manifestStatus: "metadata-read",
      metadataSource: "owner-local-ipa",
    };
    for (const field of ["version", "minimumIos", "displayName"]) {
      if (item[field] !== undefined) update[field] = item[field];
    }
    updates.set(build.appId, update);
    importedAppIds.push(build.appId);
  }
  return {
    builds: builds.map((build) => updates.get(build.appId) ?? build),
    importedAppIds,
    unchangedAppIds,
    errorCount: report.errors.length,
  };
}

async function readReport(path) {
  requireValue(
    extname(path).toLowerCase() === ".json",
    "Нужен JSON-отчёт IPA.",
  );
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await handle.stat();
    requireValue(
      info.isFile() && info.size > 0 && info.size <= MAX_REPORT_BYTES,
      "Отчёт должен быть обычным JSON-файлом не больше 256 КиБ.",
    );
    const bytes = new Uint8Array(MAX_REPORT_BYTES + 1);
    let totalRead = 0;
    while (totalRead < bytes.length) {
      const { bytesRead } = await handle.read(
        bytes,
        totalRead,
        bytes.length - totalRead,
        totalRead,
      );
      if (bytesRead === 0) break;
      totalRead += bytesRead;
    }
    return parseMetadataReport(bytes.subarray(0, totalRead));
  } finally {
    await handle.close();
  }
}

async function main(args) {
  const apply = args.includes("--apply");
  const paths = args.filter((arg) => arg !== "--apply");
  requireValue(
    paths.length === 1 &&
      args.length === (apply ? 2 : 1) &&
      !paths[0].startsWith("--"),
    "Запуск: node scripts/import-ipa-metadata.mjs /путь/tapli-ipa-metadata.json [--apply]",
  );
  const report = await readReport(resolve(paths[0]));
  const inventoryPath = new URL(
    "../src/server/catalog-builds.json",
    import.meta.url,
  );
  const before = await readFile(inventoryPath, "utf8");
  const result = prepareMetadataImport(JSON.parse(before), report);
  console.log(
    `Метаданные: новых ${result.importedAppIds.length}, уже известны ${result.unchangedAppIds.length}, ошибок чтения IPA в отчёте ${result.errorCount}.`,
  );
  if (result.importedAppIds.length)
    console.log(`Позиции: ${result.importedAppIds.join(", ")}.`);
  if (!apply) {
    console.log(
      "Предпросмотр: файлы не изменены. Для записи добавьте --apply.",
    );
    return;
  }
  if (!result.importedAppIds.length) {
    console.log("Новых метаданных нет; реестр не изменён.");
    return;
  }
  requireValue(
    (await readFile(inventoryPath, "utf8")) === before,
    "Реестр изменился во время проверки; повторите импорт.",
  );
  const temporary = new URL(
    `.catalog-builds.${randomUUID()}.tmp`,
    inventoryPath,
  );
  try {
    await writeFile(temporary, JSON.stringify(result.builds, null, 2) + "\n", {
      flag: "wx",
      mode: 0o644,
    });
    await rename(temporary, inventoryPath);
  } finally {
    await unlink(temporary).catch(() => {});
  }
  console.log(
    "Метаданные записаны. Выполните npm run manifests:generate и npm run manifests:check. Установки не включены.",
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(
      error instanceof MetadataImportError
        ? error.message
        : "Не удалось прочитать отчёт или сохранить реестр сборок.",
    );
    process.exitCode = 1;
  }
}

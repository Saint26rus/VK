import { extractInfoPlist, buildMetadataZip } from "./ipa-reader.js";

const picker = document.getElementById("ipa-files");
const extract = document.getElementById("extract");
const reset = document.getElementById("reset");
const selection = document.getElementById("selection");
const output = document.getElementById("output");
const results = document.getElementById("results");
const progress = document.getElementById("progress");
const downloadAll = document.getElementById("download-all");
const nextStep = document.getElementById("next-step");
const urls = new Set();
let busy = false;

function displayName(name) {
  return name
    .replace(/\.(ipa|zip)$/i, "")
    .replace(/_[^_\s]*@[^_\s]*$/, "")
    .slice(0, 180);
}
function clearOutput() {
  for (const url of urls) URL.revokeObjectURL(url);
  urls.clear();
  results.replaceChildren();
  downloadAll.removeAttribute("href");
  downloadAll.hidden = true;
  nextStep.hidden = true;
  output.hidden = true;
  progress.textContent = "";
}
function objectUrl(blob) {
  const url = URL.createObjectURL(blob);
  urls.add(url);
  return url;
}
picker.addEventListener("change", () => {
  if (busy) return;
  clearOutput();
  const count = picker.files.length;
  selection.textContent = count
    ? `Выбрано файлов: ${count}. На сервер они не отправляются.`
    : "Файлы ещё не выбраны";
  extract.disabled = count === 0;
  reset.disabled = count === 0;
});
reset.addEventListener("click", () => {
  if (busy) return;
  picker.value = "";
  clearOutput();
  selection.textContent = "Файлы ещё не выбраны";
  extract.disabled = true;
  reset.disabled = true;
});
extract.addEventListener("click", async () => {
  if (busy || !picker.files.length) return;
  const files = Array.from(picker.files);
  if (files.length > 100) {
    selection.textContent = "Выберите до 100 IPA за один раз.";
    return;
  }
  clearOutput();
  output.hidden = false;
  busy = true;
  picker.disabled = true;
  extract.disabled = true;
  reset.disabled = true;
  const entries = [];
  const inventory = [];
  let totalBytes = 0;
  try {
    for (let index = 0; index < files.length; index++) {
      const file = files[index];
      progress.textContent = `Обрабатываем ${index + 1} из ${files.length}`;
      const item = document.createElement("li");
      const text = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = displayName(file.name);
      text.append(title);
      item.append(text);
      results.append(item);
      try {
        const { bytes, entryName } = await extractInfoPlist(file);
        if (totalBytes + bytes.length > 64 * 1024 * 1024)
          throw new Error(
            "Суммарный размер метаданных слишком велик. Выберите меньше файлов.",
          );
        const label =
          displayName(file.name)
            .replace(/[^\p{L}\p{N}._-]+/gu, "-")
            .replace(/^[.-]+|[.-]+$/g, "")
            .slice(0, 100) || "application";
        const name = `${String(index + 1).padStart(2, "0")}-${label}.Info.plist`;
        entries.push({ name, bytes });
        totalBytes += bytes.length;
        inventory.push({
          file: name,
          sourceLabel: displayName(file.name),
          sourceSizeBytes: file.size,
          entryName,
        });
        const detail = document.createElement("small");
        detail.textContent = `Оригинал извлечён · ${(bytes.length / 1024).toFixed(1)} КБ`;
        text.append(detail);
        const link = document.createElement("a");
        link.textContent = "Скачать";
        link.download = name;
        link.href = objectUrl(
          new Blob([bytes], { type: "application/octet-stream" }),
        );
        item.append(link);
      } catch (error) {
        const detail = document.createElement("small");
        detail.className = "error";
        detail.textContent =
          error instanceof Error ? error.message : "Не удалось прочитать IPA.";
        text.append(detail);
      }
    }
    progress.textContent = `Получено ${entries.length} из ${files.length}`;
    if (entries.length) {
      entries.push({
        name: "inventory.json",
        bytes: new TextEncoder().encode(JSON.stringify(inventory, null, 2)),
      });
      downloadAll.href = objectUrl(buildMetadataZip(entries));
      downloadAll.hidden = false;
      nextStep.hidden = false;
    }
  } catch {
    progress.textContent =
      "Не удалось собрать общий архив. Отдельные файлы доступны выше.";
  } finally {
    busy = false;
    picker.disabled = false;
    extract.disabled = false;
    reset.disabled = false;
  }
});

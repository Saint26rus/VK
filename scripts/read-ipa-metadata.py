"""Read small manifest metadata from IPA files without extracting or running apps."""

import argparse
import json
import os
from pathlib import Path
import plistlib
import re
import struct
import tempfile
import zipfile

MAX_FILES = 100
MAX_PLIST_BYTES = 2 * 1024 * 1024
MAX_DIRECTORY_BYTES = 16 * 1024 * 1024
MAX_REPORT_BYTES = 256 * 1024
BUNDLE_PATTERN = re.compile(r"[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+\Z")
PRIMARY_PATTERN = re.compile(r"Payload/[^/]+\.app/Info\.plist\Z")


class MetadataReadError(ValueError):
    """An intentionally sanitized, owner-facing metadata failure."""


def source_label(name):
    label = Path(name).stem
    label = re.sub(r"_?[^_\s]*@[^_\s]*", "", label)
    label = "".join(
        character if ord(character) >= 32 and character not in "@/\\" else "-"
        for character in label
    )
    return label.strip(" ._-")[:240].strip() or "application"


def valid_text(value, limit):
    return (
        isinstance(value, str)
        and 0 < len(value) <= limit
        and value == value.strip()
        and all(
            ord(character) >= 32
            and not 0xD800 <= ord(character) <= 0xDFFF
            and ord(character) not in (0xFFFE, 0xFFFF)
            for character in value
        )
    )


def check_zip_directory(handle, size):
    if size < 22:
        raise MetadataReadError("Файл не является поддерживаемым IPA-архивом.")
    handle.seek(max(0, size - 65557))
    tail = handle.read(min(size, 65557))
    position = tail.rfind(b"PK\x05\x06")
    if position < 0 or len(tail) - position < 22:
        raise MetadataReadError("Не найден каталог IPA-архива.")
    fields = struct.unpack_from("<4s4H2LH", tail, position)
    _, disk, directory_disk, on_disk, count, directory_size, directory_at, comment = fields
    if (
        disk != 0
        or directory_disk != 0
        or on_disk != count
        or count == 0xFFFF
        or directory_size == 0xFFFFFFFF
        or directory_at == 0xFFFFFFFF
        or directory_size > MAX_DIRECTORY_BYTES
        or directory_at + directory_size > size - len(tail) + position
        or position + 22 + comment != len(tail)
    ):
        raise MetadataReadError("Каталог IPA слишком велик или имеет неподдерживаемый формат.")
    handle.seek(0)


def check_binary_plist(data):
    if not data.startswith(b"bplist00"):
        return
    if len(data) < 40:
        raise MetadataReadError("Повреждены данные приложения.")
    offset_size, reference_size, count, top, table_at = struct.unpack(
        ">6xBBQQQ", data[-32:]
    )
    if (
        not 1 <= offset_size <= 8
        or not 1 <= reference_size <= 8
        or not 1 <= count <= 100000
        or top >= count
        or table_at < 8
        or table_at + count * offset_size > len(data) - 32
    ):
        raise MetadataReadError("Повреждены или слишком велики данные приложения.")


def metadata_from_plist(data):
    check_binary_plist(data)
    try:
        info = plistlib.loads(data)
    except Exception:
        raise MetadataReadError("Не удалось прочитать данные приложения.") from None
    if not isinstance(info, dict):
        raise MetadataReadError("Данные приложения должны быть словарём.")
    identifier = info.get("CFBundleIdentifier")
    build = info.get("CFBundleVersion")
    if not valid_text(identifier, 255) or not BUNDLE_PATTERN.fullmatch(identifier):
        raise MetadataReadError("В IPA нет корректного Bundle ID.")
    if not valid_text(build, 64):
        raise MetadataReadError("В IPA нет корректного номера сборки.")
    result = {"bundleIdentifier": identifier, "bundleVersion": build}
    fields = (
        ("CFBundleShortVersionString", "version", 64),
        ("MinimumOSVersion", "minimumIos", 64),
    )
    for source, target, limit in fields:
        if source in info:
            value = info[source]
            if not valid_text(value, limit):
                raise MetadataReadError("В IPA некорректные дополнительные данные.")
            if target == "minimumIos" and not re.fullmatch(r"\d+(?:\.\d+){0,3}", value):
                raise MetadataReadError("В IPA некорректная минимальная версия iOS.")
            result[target] = value
    display = info.get("CFBundleDisplayName", info.get("CFBundleName"))
    if display is not None:
        if not valid_text(display, 160):
            raise MetadataReadError("В IPA некорректное отображаемое название.")
        result["displayName"] = display
    return result


def read_ipa(path):
    path = Path(path)
    if path.is_symlink() or not path.is_file():
        raise MetadataReadError("Вместо IPA выбран неподдерживаемый файл.")
    with path.open("rb") as handle:
        initial = os.fstat(handle.fileno())
        check_zip_directory(handle, initial.st_size)
        try:
            with zipfile.ZipFile(handle) as archive:
                primary = [
                    entry for entry in archive.infolist()
                    if PRIMARY_PATTERN.fullmatch(entry.filename)
                ]
                if len(primary) != 1:
                    raise MetadataReadError("В IPA должен быть один основной файл данных приложения.")
                entry = primary[0]
                if (
                    entry.flag_bits & 1
                    or entry.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
                    or entry.file_size <= 0
                    or entry.file_size > MAX_PLIST_BYTES
                    or entry.compress_size > MAX_PLIST_BYTES + 65536
                ):
                    raise MetadataReadError("Данные приложения слишком велики или защищены паролем.")
                with archive.open(entry) as member:
                    data = member.read(MAX_PLIST_BYTES + 1)
                if len(data) != entry.file_size or len(data) > MAX_PLIST_BYTES:
                    raise MetadataReadError("Неверный размер данных приложения.")
        except MetadataReadError:
            raise
        except Exception:
            raise MetadataReadError("IPA повреждён или имеет неподдерживаемый формат.") from None
        after = os.fstat(handle.fileno())
        if (initial.st_size, initial.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
            raise MetadataReadError("IPA изменился во время чтения. Повторите обработку.")
    return {
        "sourceSizeBytes": initial.st_size,
        "sourceLabel": source_label(path.name),
        **metadata_from_plist(data),
    }


def source_folders(folders):
    if isinstance(folders, (str, os.PathLike)):
        folders = [folders]
    result = []
    seen = set()
    for folder in folders:
        folder = Path(folder)
        if folder.is_symlink() or not folder.is_dir():
            raise MetadataReadError("Не найдена выбранная папка с IPA или выбрана ссылка.")
        folder = folder.resolve()
        if folder not in seen:
            seen.add(folder)
            result.append(folder)
    if not result:
        raise MetadataReadError("Укажите хотя бы одну папку с IPA.")
    return result


def scan_folders(folders):
    folders = source_folders(folders)
    candidates = []
    for folder in folders:
        folder_candidates = []
        for path in folder.iterdir():
            if path.suffix.lower() == ".ipa":
                folder_candidates.append(path)
                if len(candidates) + len(folder_candidates) > MAX_FILES:
                    raise MetadataReadError("Выберите папки суммарно не более чем со 100 IPA.")
        candidates.extend(sorted(folder_candidates, key=lambda item: item.name.casefold()))
    if not candidates:
        raise MetadataReadError("В выбранных папках нет IPA-файлов.")
    report = {"schemaVersion": 1, "items": [], "errors": []}
    for path in candidates:
        try:
            report["items"].append(read_ipa(path))
        except Exception as error:
            report["errors"].append({
                "sourceLabel": source_label(path.name),
                "message": str(error) if isinstance(error, MetadataReadError)
                else "Не удалось прочитать IPA.",
            })
    return report


def scan_folder(folder):
    return scan_folders([folder])


def write_report(report, destination, folders):
    destination = Path(destination).resolve()
    folders = source_folders(folders)
    if destination.suffix.lower() != ".json" or any(
        destination.is_relative_to(folder) for folder in folders
    ):
        raise MetadataReadError("Сохраните JSON-отчёт вне всех исходных папок IPA.")
    data = (json.dumps(report, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    if len(data) > MAX_REPORT_BYTES:
        raise MetadataReadError("Отчёт слишком велик. Выберите меньше IPA.")
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as handle:
            temporary = Path(handle.name)
            handle.write(data)
        os.chmod(temporary, 0o600)
        os.replace(temporary, destination)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description="Получить метаданные непосредственно из IPA.")
    parser.add_argument("folders", type=Path, nargs="+")
    parser.add_argument("--out", required=True, type=Path)
    arguments = parser.parse_args()
    try:
        report = scan_folders(arguments.folders)
        write_report(report, arguments.out, arguments.folders)
    except Exception as error:
        print(str(error) if isinstance(error, MetadataReadError) else "Не удалось подготовить отчёт IPA.")
        return 1
    print(f"Прочитано IPA: {len(report['items'])}; ошибок: {len(report['errors'])}. JSON сохранён.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

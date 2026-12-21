import importlib.util
import io
import json
from pathlib import Path
import plistlib
import struct
import tempfile
import unittest
from unittest import mock
import warnings
import zipfile
import zlib

SPEC = importlib.util.spec_from_file_location("ipa_reader", Path(__file__).with_name("read-ipa-metadata.py"))
reader = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(reader)


class MetadataTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.folder = self.root / "Tapli"
        self.folder.mkdir()
        self.info = {
            "CFBundleIdentifier": "com.example.reader",
            "CFBundleVersion": "1254",
            "CFBundleShortVersionString": "1.2.0",
            "MinimumOSVersion": "15.0",
            "CFBundleDisplayName": "Reader App",
        }

    def tearDown(self):
        self.temporary.cleanup()

    def ipa(self, name="Reader.ipa", info=None, format=plistlib.FMT_XML, entries=None):
        path = self.folder / name
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
                if entries is None:
                    archive.writestr("Payload/Reader.app/Info.plist", plistlib.dumps(info if info is not None else self.info, fmt=format))
                else:
                    for entry, content in entries:
                        archive.writestr(entry, content)
                archive.writestr("Payload/Reader.app/unused", b"application bytes not executed")
        return path

    def test_xml_and_binary_have_actual_build_not_marketing_version(self):
        for index, format in enumerate((plistlib.FMT_XML, plistlib.FMT_BINARY)):
            path = self.ipa(f"Reader-{index}.ipa", format=format)
            result = reader.read_ipa(path)
            self.assertEqual(result["bundleIdentifier"], "com.example.reader")
            self.assertEqual(result["bundleVersion"], "1254")
            self.assertEqual(result["version"], "1.2.0")
            self.assertEqual(result["sourceSizeBytes"], path.stat().st_size)
            self.assertEqual(set(result), {"sourceSizeBytes", "sourceLabel", "bundleIdentifier", "bundleVersion", "version", "minimumIos", "displayName"})

    def test_primary_must_be_unique_and_not_an_extension(self):
        data = plistlib.dumps(self.info)
        for entries in (
            [("Payload/Reader.app/PlugIns/Ext.appex/Info.plist", data)],
            [("Info.plist", data)],
            [("Payload/Reader.app/Info.plist", data), ("Payload/Other.app/Info.plist", data)],
            [("Payload/Reader.app/Info.plist", data), ("Payload/Reader.app/Info.plist", data)],
        ):
            with self.assertRaises(reader.MetadataReadError):
                reader.read_ipa(self.ipa(entries=entries))

    def test_large_plist_and_directory_are_rejected_before_parsing(self):
        path = self.ipa(entries=[("Payload/Reader.app/Info.plist", b"x" * (reader.MAX_PLIST_BYTES + 1))])
        with self.assertRaises(reader.MetadataReadError):
            reader.read_ipa(path)
        raw = bytearray(self.ipa().read_bytes())
        position = raw.rfind(b"PK\x05\x06")
        struct.pack_into("<L", raw, position + 12, reader.MAX_DIRECTORY_BYTES + 1)
        path.write_bytes(raw)
        with self.assertRaises(reader.MetadataReadError):
            reader.read_ipa(path)

    def test_invalid_identifiers_build_types_and_optional_metadata_fail(self):
        for field, value in (
            ("CFBundleIdentifier", "invalid"),
            ("CFBundleIdentifier", "com.example/path"),
            ("CFBundleIdentifier", "com." + "x" * 256),
            ("CFBundleVersion", 1254),
            ("CFBundleVersion", ""),
            ("CFBundleVersion", "x" * 65),
            ("MinimumOSVersion", "iOS 15+"),
            ("CFBundleDisplayName", "x" * 161),
        ):
            info = {**self.info, field: value}
            with self.assertRaises(reader.MetadataReadError):
                reader.read_ipa(self.ipa(info=info))

    def test_email_is_removed_and_errors_do_not_expose_paths(self):
        self.ipa("Reader_1.2.0_iOS_15.0+_private@example.com.ipa")
        (self.folder / "Broken_private@example.com.ipa").write_bytes(b"not a zip")
        report = reader.scan_folder(self.folder)
        self.assertEqual(len(report["items"]), 1)
        self.assertEqual(len(report["errors"]), 1)
        serialized = json.dumps(report)
        self.assertNotIn("@", serialized)
        self.assertNotIn(str(self.root), serialized)
        self.assertEqual(report["items"][0]["sourceLabel"], "Reader_1.2.0_iOS_15.0+")

    def test_scan_is_nonrecursive_and_bounded(self):
        nested = self.folder / "nested"
        nested.mkdir()
        (nested / "Hidden.ipa").write_bytes(b"not read")
        with self.assertRaises(reader.MetadataReadError):
            reader.scan_folder(self.folder)
        for index in range(reader.MAX_FILES + 1):
            (self.folder / f"{index}.ipa").write_bytes(b"not read")
        with self.assertRaises(reader.MetadataReadError):
            reader.scan_folder(self.folder)

    def test_explicit_root_and_child_folders_are_combined_without_recursion(self):
        self.ipa("In-Tapli.ipa")
        root_ipa = self.root / "In-Root.ipa"
        root_ipa.write_bytes(self.ipa("Temporary.ipa").read_bytes())
        (self.folder / "Temporary.ipa").unlink()
        nested = self.folder / "Not-Selected"
        nested.mkdir()
        (nested / "Hidden.ipa").write_bytes(b"not read")
        report = reader.scan_folders([self.root, self.folder])
        self.assertEqual([item["sourceLabel"] for item in report["items"]], ["In-Root", "In-Tapli"])
        self.assertEqual(report["errors"], [])
        self.assertNotIn(str(self.root), json.dumps(report))

    def test_repeated_folders_are_deduplicated_and_symlink_folders_are_rejected(self):
        self.ipa()
        report = reader.scan_folders([self.folder, self.folder / ".", str(self.folder)])
        self.assertEqual(len(report["items"]), 1)
        link = self.root / "Linked"
        link.symlink_to(self.folder, target_is_directory=True)
        with self.assertRaises(reader.MetadataReadError):
            reader.scan_folders([link])
        with self.assertRaises(reader.MetadataReadError):
            reader.scan_folders([])

    def test_file_limit_is_shared_by_all_selected_folders(self):
        second = self.root / "Second"
        second.mkdir()
        for index in range(60):
            (self.folder / f"{index}.ipa").write_bytes(b"not read")
        for index in range(41):
            (second / f"{index}.ipa").write_bytes(b"not read")
        with self.assertRaises(reader.MetadataReadError):
            reader.scan_folders([self.folder, second])

    def test_report_must_be_outside_every_selected_source_folder(self):
        self.ipa()
        second = self.root / "Second"
        second.mkdir()
        report = reader.scan_folders([self.folder, second])
        for folder in [self.folder, second]:
            with self.assertRaises(reader.MetadataReadError):
                reader.write_report(report, folder / "metadata.json", [self.folder, second])
        destination = self.root / "output" / "metadata.json"
        reader.write_report(report, destination, [self.folder, second])
        self.assertEqual(json.loads(destination.read_text()), report)

    def test_hostile_binary_object_count_fails_before_plistlib(self):
        data = bytearray(plistlib.dumps(self.info, fmt=plistlib.FMT_BINARY))
        struct.pack_into(">Q", data, len(data) - 24, 2**60)
        with self.assertRaises(reader.MetadataReadError):
            reader.metadata_from_plist(data)

    def test_large_sparse_ipa_reads_only_small_metadata_ranges(self):
        path = self.folder / "Large.ipa"
        info_name = b"Payload/Reader.app/Info.plist"
        unused_name = b"Payload/Reader.app/Unused"
        data = plistlib.dumps(self.info)
        crc = zlib.crc32(data)
        unused_size = 700 * 1024 * 1024
        def local(name, size, checksum):
            return struct.pack("<4s5H3L2H", b"PK\x03\x04", 20, 0, 0, 0, 0,
                               checksum, size, size, len(name), 0) + name
        def central(name, size, checksum, at):
            return struct.pack("<4s6H3L5H2L", b"PK\x01\x02", 20, 20, 0, 0, 0, 0,
                               checksum, size, size, len(name), 0, 0, 0, 0, 0, at) + name
        with path.open("wb") as handle:
            handle.write(local(info_name, len(data), crc))
            handle.write(data)
            unused_at = handle.tell()
            handle.write(local(unused_name, unused_size, 0))
            handle.seek(unused_size, 1)
            directory_at = handle.tell()
            directory = central(info_name, len(data), crc, 0) + central(unused_name, unused_size, 0, unused_at)
            handle.write(directory)
            handle.write(struct.pack("<4s4H2LH", b"PK\x05\x06", 0, 0, 2, 2, len(directory), directory_at, 0))
        read_sizes = []
        original_open = Path.open
        class TrackingFile:
            def __init__(self, handle):
                self.handle = handle
            def __enter__(self):
                return self
            def __exit__(self, *arguments):
                return self.handle.__exit__(*arguments)
            def __getattr__(self, name):
                return getattr(self.handle, name)
            def read(self, *arguments):
                result = self.handle.read(*arguments)
                read_sizes.append(len(result))
                return result
        def tracked_open(file_path, *arguments, **keywords):
            return TrackingFile(original_open(file_path, *arguments, **keywords))
        with mock.patch.object(Path, "open", tracked_open):
            result = reader.read_ipa(path)
        self.assertGreater(result["sourceSizeBytes"], unused_size)
        self.assertLess(sum(read_sizes), 100000)
        self.assertEqual(result["bundleVersion"], "1254")

    def test_corrupted_crc_fails_even_when_xml_stays_parseable(self):
        path = self.folder / "Corrupt.ipa"
        data = plistlib.dumps(self.info)
        with zipfile.ZipFile(path, "w", zipfile.ZIP_STORED) as archive:
            archive.writestr("Payload/Reader.app/Info.plist", data)
        contents = path.read_bytes()
        self.assertIn(b"Reader App", contents)
        path.write_bytes(contents.replace(b"Reader App", b"Xeader App", 1))
        with self.assertRaises(reader.MetadataReadError):
            reader.read_ipa(path)

    def test_notebook_embeds_current_reader_and_has_no_saved_outputs(self):
        root = Path(__file__).resolve().parents[1]
        notebook = json.loads((root / "tools/tapli-ipa-import.ipynb").read_text())
        code = ["".join(cell["source"]) for cell in notebook["cells"] if cell["cell_type"] == "code"]
        expected = (root / "scripts/read-ipa-metadata.py").read_text().split('\nif __name__ == "__main__":')[0].rstrip() + "\n"
        self.assertIn(expected, code)
        self.assertTrue(any("readonly=True, force_remount=True" in cell for cell in code))
        for cell in notebook["cells"]:
            if cell["cell_type"] == "code":
                self.assertEqual(cell["outputs"], [])
                self.assertIsNone(cell["execution_count"])
                compile("".join(cell["source"]), "<notebook>", "exec")

    def test_report_contains_json_only_and_cannot_overwrite_source_folder(self):
        original = self.ipa()
        before = original.read_bytes()
        report = reader.scan_folder(self.folder)
        destination = self.root / "output" / "tapli-ipa-metadata.json"
        reader.write_report(report, destination, self.folder)
        self.assertEqual(json.loads(destination.read_text()), report)
        self.assertEqual(original.read_bytes(), before)
        self.assertEqual(destination.stat().st_mode & 0o777, 0o600)
        with self.assertRaises(reader.MetadataReadError):
            reader.write_report(report, self.folder / "report.json", self.folder)


if __name__ == "__main__":
    unittest.main()

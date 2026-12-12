#!/usr/bin/env python3
"""Import verified, original artwork. No generation, cropping, recoloring or hotlinks.

--refresh-app-store refreshes only existing exact-bundle App Store sources.
--ipa-dir accepts a local, private bounded-extraction result directory; it never
accepts or stores installation tickets, Drive IDs, credentials or package URLs.
The default invocation verifies local coverage, signatures and SHA-256 values.
"""
from __future__ import annotations

import argparse
import binascii
import hashlib
import json
from pathlib import Path
import struct
import zlib
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ROOT / "docs/original-app-icons.sources.json"
APPROVED = ROOT / "src/lib/approved-app-artwork.json"
BUILDS = ROOT / "src/server/catalog-builds.json"
ASSETS = ROOT / "public/artwork/app-icons"
MAX_ICON_BYTES = 2 * 1024 * 1024


def image_format(data: bytes) -> str:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    raise ValueError("unsupported icon format")


def standard_png(data: bytes) -> bytes:
    """Decode Apple's CgBI transport encoding; preserve the original icon pixels.

    CgBI stores raw-deflate, premultiplied BGRA, rather than PNG's normal RGBA.
    No resizing, cropping, recoloring or artwork changes are performed.
    """
    chunks = []
    cursor = 8
    while cursor + 12 <= len(data):
        length = struct.unpack_from(">I", data, cursor)[0]
        if cursor + length + 12 > len(data):
            raise ValueError("truncated PNG")
        kind = data[cursor + 4:cursor + 8]
        payload = data[cursor + 8:cursor + 8 + length]
        chunks.append((kind, payload))
        cursor += length + 12
    if not any(kind == b"CgBI" for kind, _ in chunks):
        return data
    header = next(payload for kind, payload in chunks if kind == b"IHDR")
    width, height, depth, color, compression, filtering, interlace = struct.unpack(">IIBBBBB", header)
    if depth != 8 or color not in (2, 6) or interlace or compression or filtering:
        raise ValueError("unsupported CgBI pixel layout")
    channels = 4 if color == 6 else 3
    stride = width * channels
    raw = zlib.decompress(b"".join(payload for kind, payload in chunks if kind == b"IDAT"), -15)
    if len(raw) != (stride + 1) * height:
        raise ValueError("invalid CgBI scanline size")
    previous = bytearray(stride)
    output = bytearray()
    def paeth(left, above, upper_left):
        predicted = left + above - upper_left
        distances = (abs(predicted - left), abs(predicted - above), abs(predicted - upper_left))
        return (left, above, upper_left)[distances.index(min(distances))]
    for y in range(height):
        offset = y * (stride + 1)
        method = raw[offset]
        row = bytearray(raw[offset + 1:offset + 1 + stride])
        if method not in range(5):
            raise ValueError("invalid PNG filter")
        for x in range(stride):
            left = row[x - channels] if x >= channels else 0
            above = previous[x]
            upper_left = previous[x - channels] if x >= channels else 0
            predictor = (0, left, above, (left + above) // 2, paeth(left, above, upper_left))[method]
            row[x] = (row[x] + predictor) & 255
        previous = row[:]
        for x in range(0, stride, channels):
            row[x], row[x + 2] = row[x + 2], row[x]
            if channels == 4:
                alpha = row[x + 3]
                for channel in range(3):
                    row[x + channel] = min(255, (row[x + channel] * 255 + alpha // 2) // alpha) if alpha else 0
        output.extend(b"\0" + row)
    def chunk(kind, payload):
        return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", binascii.crc32(kind + payload) & 0xffffffff)
    ancillary = b"".join(chunk(kind, payload) for kind, payload in chunks
                         if kind in (b"sRGB", b"gAMA", b"cHRM", b"iCCP"))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + ancillary + chunk(b"IDAT", zlib.compress(output, 9)) + chunk(b"IEND", b"")


def read_json(path: Path):
    return json.loads(path.read_text())


def fetch(url: str, host_suffix: str, maximum: int) -> bytes:
    def allowed(value: str) -> bool:
        parsed = urllib.parse.urlparse(value)
        host = parsed.hostname or ""
        return parsed.scheme == "https" and (host == host_suffix or host.endswith("." + host_suffix))
    if not allowed(url):
        raise ValueError("unapproved source host")
    with urllib.request.urlopen(url, timeout=40) as response:
        if not allowed(response.url):
            raise ValueError("unapproved redirect host")
        data = response.read(maximum + 1)
    if len(data) > maximum:
        raise ValueError("source exceeds import limit")
    return data


def refresh(record: dict) -> dict:
    metadata = json.loads(fetch(record["metadataUrl"], "itunes.apple.com", 1024 * 1024))
    matches = [item for item in metadata.get("results", [])
               if item.get("bundleId", "").lower() == record["bundleIdentifier"].lower()]
    if len(matches) != 1:
        raise ValueError(f"exact bundle no longer available: {record['appId']}")
    item = matches[0]
    url = item.get("artworkUrl512") or item["artworkUrl100"]
    data = fetch(url, "mzstatic.com", MAX_ICON_BYTES)
    extension = image_format(data)
    target = ASSETS / f"{record['appId']}.{extension}"
    target.write_bytes(data)
    from datetime import date
    return {**record, "path": "/artwork/app-icons/" + target.name,
            "sourceUrl": url, "sourceName": item.get("trackName"),
            "publisher": item.get("sellerName"), "trackId": item.get("trackId"),
            "sourceVersion": item.get("version"), "retrievedAt": date.today().isoformat(),
            "sha256": hashlib.sha256(data).hexdigest(), "format": extension}


def import_ipa(directory: Path, sources: dict, builds: dict):
    # This file contains public app identity and ZIP resource metadata only.
    # Diagnostic URLs/tokens live in a different file which is never read here.
    for result in read_json(directory / "extraction-results.json"):
        if result.get("status") != "extracted":
            raise ValueError(f"original icon not extracted: {result['appId']}")
        app_id = result["appId"]
        build = builds[app_id]
        if result["bundleIdentifier"].lower() != build["bundleIdentifier"].lower():
            raise ValueError("IPA bundle mismatch")
        original = directory / f"{app_id}.png"
        data = original.read_bytes()
        if len(data) > MAX_ICON_BYTES or image_format(data) != "png":
            raise ValueError("invalid extracted PNG")
        if hashlib.sha256(data).hexdigest() != result["sha256"]:
            raise ValueError("extracted icon hash mismatch")
        target = ASSETS / original.name
        data = standard_png(data)
        target.write_bytes(data)
        sources[app_id] = {
            "appId": app_id, "path": "/artwork/app-icons/" + target.name,
            "sourceKind": "original-ipa-resource",
            "bundleIdentifier": result["bundleIdentifier"],
            "sourceName": result["displayName"], "sourceVersion": build.get("version"),
            "sourceBundleVersion": result["bundleVersion"], "archiveEntry": result["entry"],
            "retrievedAt": "2026-12-12", "sha256": hashlib.sha256(data).hexdigest(),
            "sourceIconSha256": result["sha256"],
            "encodingConversion": "CgBI BGRA to standard PNG RGBA" if result.get("cgbi") else "none",
            "format": "png", "width": result["width"], "height": result["height"],
            "note": "Primary app icon from the owner-authorized, pinned IPA. Apple CgBI encoding decoded when needed; no artwork edits. No package or installation URL is published."
        }


def verify(sources: dict, builds: dict):
    mapping = read_json(APPROVED)
    if set(mapping) != set(builds) or set(sources) != set(builds):
        raise ValueError("catalog artwork coverage must be exactly all current apps")
    for app_id, record in sources.items():
        if mapping[app_id] != record["path"]:
            raise ValueError(f"mapping mismatch: {app_id}")
        relative = record["path"]
        if not relative.startswith("/artwork/app-icons/") or ".." in relative:
            raise ValueError("invalid local artwork path")
        path = ROOT / "public" / relative.lstrip("/")
        data = path.read_bytes()
        if image_format(data) != record["format"] or hashlib.sha256(data).hexdigest() != record["sha256"]:
            raise ValueError(f"image signature/hash mismatch: {app_id}")
        if record["bundleIdentifier"].lower() != builds[app_id]["bundleIdentifier"].lower():
            raise ValueError(f"bundle identity mismatch: {app_id}")
    print(f"Verified {len(mapping)} local original icons, bundle identities and SHA-256 hashes.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh-app-store", action="store_true")
    parser.add_argument("--ipa-dir", type=Path)
    args = parser.parse_args()
    builds = {item["appId"]: item for item in read_json(BUILDS)}
    sources = {item["appId"]: item for item in read_json(SOURCES)}
    ASSETS.mkdir(parents=True, exist_ok=True)
    if args.refresh_app_store:
        sources = {key: refresh(value) if value["sourceKind"] == "apple-app-store" else value
                   for key, value in sources.items()}
    if args.ipa_dir:
        import_ipa(args.ipa_dir.resolve(), sources, builds)
    if args.refresh_app_store or args.ipa_dir:
        ordered = [sources[item] for item in builds if item in sources]
        SOURCES.write_text(json.dumps(ordered, ensure_ascii=False, indent=2) + "\n")
        APPROVED.write_text(json.dumps({item["appId"]: item["path"] for item in ordered}, indent=2) + "\n")
    verify(sources, builds)


if __name__ == "__main__":
    main()

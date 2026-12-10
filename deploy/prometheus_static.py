#!/usr/bin/env python3
"""Extract or verify the pinned official Prometheus web distribution offline."""

import argparse
import gzip
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import shutil
import struct
import subprocess
import tarfile
import tempfile

from prometheus_release import ARCHIVE_SHA256, VERSION, verify


SOURCE = Path(__file__).resolve().parent / "prometheus-ui"
PREFIX = "static/mantine-ui/"
SYMBOL = "github.com/prometheus/prometheus/web/ui.EmbedFS.files"
MANIFEST = "fingerprint.json"
FONT_LICENSE = "assets/codicon-license.txt"
FONT_LICENSE_SHA256 = "af5e030844efddbc7ab00dcfea8b019703753d4d9f5172d727c533a492aec665"
HTML_VALUES = {
    b"CONSOLES_LINK_PLACEHOLDER": b"/user/index.html",
    b"AGENT_MODE_PLACEHOLDER": b"false",
    b"READY_PLACEHOLDER": b"true",
    b"LOOKBACKDELTA_PLACEHOLDER": b"5m",
    b"TITLE_PLACEHOLDER": b"Prometheus",
}
WEB_REFERENCES = re.compile(rb"(?:/assets/|\./)[\w./-]+\.(?:css|js|woff2?|ttf|svg|png)(?=[\"'`)])")


def embedded_files(binary):
    """Read the Go embed.FS file table in the pinned Linux amd64 executable."""
    result = subprocess.check_output(["go", "tool", "nm", "-size", str(binary)], text=True)
    address, size, _, _ = next(line.split() for line in result.splitlines() if line.endswith(" " + SYMBOL))
    image = binary.read_bytes()
    if image[:6] != b"\x7fELF\x02\x01" or struct.unpack_from("<H", image, 18)[0] != 62:
        raise ValueError("Expected a little-endian Linux amd64 ELF executable")
    headers = struct.unpack_from("<Q", image, 32)[0]
    width, count = struct.unpack_from("<HH", image, 54)
    segments = []
    for index in range(count):
        kind, _, offset, virtual, _, length, _, _ = struct.unpack_from("<II6Q", image, headers + index * width)
        if kind == 1:  # PT_LOAD
            segments.append((offset, virtual, length))

    def read(address, size):
        for offset, virtual, length in segments:
            if virtual <= address and address + size <= virtual + length:
                start = offset + address - virtual
                return image[start:start + size]
        raise ValueError("Embedded file table points outside the executable")

    # Go stores a slice header followed by records containing two strings and a 16-byte hash.
    files = struct.Struct("<4Q16s")
    table, length, capacity = struct.unpack("<3Q", read(int(address, 16), 24))
    if length != capacity or int(size) != 24 + length * files.size:
        raise ValueError("Unexpected Go embed.FS file table layout")
    for name, name_size, data, data_size, _ in files.iter_unpack(read(table, length * files.size)):
        path = read(name, name_size).decode("ascii")
        if not path.startswith(PREFIX) or path.endswith("/"):
            continue
        relative = path.removeprefix(PREFIX)
        if not relative.endswith(".gz") or not safe_path(relative):
            raise ValueError(f"Unexpected embedded asset path: {relative}")
        yield relative.removesuffix(".gz"), gzip.decompress(read(data, data_size))


def safe_path(name):
    path = PurePosixPath(name)
    return bool(path.parts) and not path.is_absolute() and ".." not in path.parts


def fingerprint(root):
    return {
        "version": VERSION,
        "archive_sha256": ARCHIVE_SHA256,
        "files": {
            path.relative_to(root).as_posix(): hashlib.sha256(path.read_bytes()).hexdigest()
            for path in sorted(root.rglob("*")) if path.is_file() and path != root / MANIFEST
        },
    }


def verify_bundle(root):
    manifest = json.loads((root / MANIFEST).read_bytes())
    if any(path.is_symlink() for path in root.rglob("*")) or fingerprint(root) != manifest:
        raise ValueError("Prometheus UI files differ from the static fingerprint")
    paths = manifest["files"].keys()
    required = {"index.html", "favicon.svg", "LICENSE", "NOTICE", "assets/third-party-licenses.txt", FONT_LICENSE}
    if not required <= paths or not {".css", ".js", ".ttf"} <= {PurePosixPath(path).suffix for path in paths}:
        raise ValueError("Missing Prometheus UI document, assets, font or license")
    if manifest["files"][FONT_LICENSE] != FONT_LICENSE_SHA256:
        raise ValueError("Codicon license fingerprint differs")
    for name in paths:
        if not name.endswith((".html", ".css", ".js")):
            continue
        body = (root / name).read_bytes()
        for match in WEB_REFERENCES.findall(body):
            reference = match.decode("ascii")
            asset = reference.lstrip("/") if reference.startswith("/") else str(PurePosixPath(name).parent / reference)
            if asset not in paths:
                raise ValueError(f"{name} references a missing asset: {asset}")
    return manifest


def extract(archive, destination):
    verify(archive)
    if destination.exists():
        raise ValueError("Extraction destination already exists")
    prefix = f"prometheus-{VERSION}.linux-amd64"
    with tempfile.TemporaryDirectory() as scratch, tarfile.open(archive, "r:gz") as package:
        root = Path(scratch) / "ui"
        root.mkdir()
        binary = Path(scratch) / "prometheus"
        paths = {"prometheus": binary, "LICENSE": root / "LICENSE", "NOTICE": root / "NOTICE"}
        for name, path in paths.items():
            with package.extractfile(f"{prefix}/{name}") as source, path.open("wb") as output:
                shutil.copyfileobj(source, output)
        assets = dict(embedded_files(binary))
        html = assets["index.html"]
        for placeholder, value in HTML_VALUES.items():
            if placeholder not in html:
                raise ValueError(f"Missing upstream HTML placeholder: {placeholder!r}")
            html = html.replace(placeholder, value)
        assets["index.html"] = html
        for name, body in assets.items():
            path = root / name
            path.parent.mkdir(exist_ok=True, parents=True)
            path.write_bytes(body)
        shutil.copyfile(SOURCE / FONT_LICENSE, root / FONT_LICENSE)
        (root / MANIFEST).write_text(json.dumps(fingerprint(root), indent=2) + "\n")
        verify_bundle(root)
        shutil.copytree(root, destination)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--extract", nargs=2, metavar=("ARCHIVE", "DESTINATION"), type=Path)
    action.add_argument("--verify", nargs="?", const=SOURCE, metavar="UI_DIRECTORY", type=Path)
    args = parser.parse_args()
    if args.extract:
        extract(*args.extract)
    else:
        manifest = verify_bundle(args.verify)
        print(f"Verified Prometheus {manifest['version']} static UI ({len(manifest['files'])} files)")


if __name__ == "__main__":
    main()

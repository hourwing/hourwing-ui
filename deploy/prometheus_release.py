#!/usr/bin/env python3
"""Fetch or verify the official Prometheus archive used by this deployment."""

import argparse
import fcntl
import hashlib
import os
import ssl
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPSHandler, HTTPRedirectHandler, ProxyHandler, Request, build_opener


VERSION = "3.16.0"
ARCHIVE_NAME = f"prometheus-{VERSION}.linux-amd64.tar.gz"
ARCHIVE_SIZE = 113_671_675
ARCHIVE_SHA256 = "68727009472a2c02e1ff7f062fd5b3e637285bffc8fc2d340c76fb449d6e0f34"
RELEASE_ROOT = f"https://github.com/prometheus/prometheus/releases/download/v{VERSION}"
RELEASE_HOSTS = {"github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"}


def verify(path):
    digest = hashlib.sha256()
    with path.open("rb") as source:
        if os.fstat(source.fileno()).st_size != ARCHIVE_SIZE:
            raise ValueError("Unexpected Prometheus archive size")
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    if digest.hexdigest() != ARCHIVE_SHA256:
        raise ValueError("Prometheus archive SHA-256 mismatch")


class ReleaseRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, msg, headers, newurl):
        target = urlsplit(newurl)
        if (target.scheme != "https" or target.hostname not in RELEASE_HOSTS
                or target.username is not None or target.port not in (None, 443)):
            raise ValueError("Prometheus download redirected outside the official GitHub release hosts")
        return super().redirect_request(request, fp, code, msg, headers, newurl)


def fetch(destination):
    destination.mkdir(parents=True, exist_ok=True)
    with (destination / f".{ARCHIVE_NAME}.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        archive = destination / ARCHIVE_NAME
        if archive.exists():
            verify(archive)
            return archive
        piece = destination / f".{ARCHIVE_NAME}.part"
        offset = piece.stat().st_size if piece.exists() else 0
        if offset < ARCHIVE_SIZE:
            download(piece, offset)
        verify(piece)
        piece.replace(archive)
        return archive


def download(piece, offset):
    headers = {"User-Agent": "Hourwing-Live"}
    if offset:
        headers["Range"] = f"bytes={offset}-"
    request = Request(f"{RELEASE_ROOT}/{ARCHIVE_NAME}", headers=headers)
    opener = build_opener(ProxyHandler({}), ReleaseRedirect(), HTTPSHandler(context=ssl.create_default_context()))
    with opener.open(request, timeout=30) as response:
        if response.status == 206 and offset:
            expected = f"bytes {offset}-{ARCHIVE_SIZE - 1}/{ARCHIVE_SIZE}"
            if response.headers.get("Content-Range") != expected:
                raise ValueError("Unexpected Prometheus resume range")
            mode = "ab"
        elif response.status == 200:
            mode = "wb"
        else:
            raise ValueError("Unexpected Prometheus download status")
        with piece.open(mode) as output:
            for chunk in iter(lambda: response.read(256 * 1024), b""):
                if output.tell() + len(chunk) > ARCHIVE_SIZE:
                    raise ValueError("Prometheus download exceeds the pinned archive size")
                output.write(chunk)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", action="version", version=VERSION)
    options = parser.add_mutually_exclusive_group(required=True)
    options.add_argument("--fetch", type=Path, metavar="DIRECTORY")
    options.add_argument("--verify", type=Path, metavar="ARCHIVE")
    args = parser.parse_args()
    try:
        if args.fetch:
            path = fetch(args.fetch)
        else:
            path = args.verify
            verify(path)
    except HTTPError as exc:
        parser.exit(1, f"Prometheus download HTTP {exc.code}\n")
    except URLError as exc:
        parser.exit(1, f"Prometheus download failed: {type(exc.reason).__name__}\n")
    except OSError as exc:
        parser.exit(1, f"Prometheus archive operation failed: {type(exc).__name__}\n")
    except ValueError as exc:
        parser.exit(1, f"{exc}\n")
    print(f"{ARCHIVE_SHA256}  {path.name}")


if __name__ == "__main__":
    main()

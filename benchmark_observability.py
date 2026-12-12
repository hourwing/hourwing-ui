# SPDX-License-Identifier: Apache-2.0
"""Bounded latency summaries and private Hourwing process/disk observations."""

from __future__ import annotations

import bisect
import math
import os
import re
import stat
import struct
import sys
import time
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

_LATENCY_BOUNDS_MS = tuple(0.01 * 1.02 ** bucket for bucket in range(800))
_EXACT_LATENCY_LIMIT = 1024
LATENCY_METHOD = "nearest_rank_exact_up_to_1024_then_2_percent_bucket_upper_bound"


class Latencies:
    def __init__(self):
        self.count = 0
        self._buckets = [0] * (len(_LATENCY_BOUNDS_MS) + 1)
        self._max = 0.0
        self._exact: list[float] | None = []

    def add(self, milliseconds: float) -> None:
        self.count += 1
        self._buckets[bisect.bisect_left(_LATENCY_BOUNDS_MS, milliseconds)] += 1
        self._max = max(self._max, milliseconds)
        if self._exact is not None:
            if self.count <= _EXACT_LATENCY_LIMIT:
                self._exact.append(milliseconds)
            else:
                self._exact = None

    def quantiles(self) -> tuple[float | None, float | None]:
        if not self.count:
            return None, None
        ranks = (math.ceil(self.count * 0.95), math.ceil(self.count * 0.99))
        if self._exact is not None:
            ordered = sorted(self._exact)
            return ordered[ranks[0] - 1], ordered[ranks[1] - 1]
        accumulated = 0
        values = []
        for index, count in enumerate(self._buckets):
            accumulated += count
            while len(values) < len(ranks) and accumulated >= ranks[len(values)]:
                bound = _LATENCY_BOUNDS_MS[index] if index < len(_LATENCY_BOUNDS_MS) else self._max
                values.append(min(bound, self._max))
            if len(values) == len(ranks):
                return values[0], values[1]
        raise AssertionError("Latency counts are inconsistent")


def _linux_process(pid: int) -> tuple[float, int]:
    # The command name may contain whitespace and parentheses.
    raw = Path(f"/proc/{pid}/stat").read_text()
    fields = raw[raw.rindex(")") + 1:].split()
    seconds = (int(fields[11]) + int(fields[12])) / os.sysconf("SC_CLK_TCK")
    return seconds, max(0, int(fields[21])) * os.sysconf("SC_PAGE_SIZE")


@lru_cache(maxsize=1)
def _darwin_usage_api():
    import ctypes

    info = ctypes.CDLL("/usr/lib/libproc.dylib").proc_pid_rusage
    info.argtypes = (ctypes.c_int, ctypes.c_int, ctypes.c_void_p)
    info.restype = ctypes.c_int
    timebase = (ctypes.c_uint32 * 2)()
    if ctypes.CDLL(None).mach_timebase_info(ctypes.byref(timebase)) or not timebase[1]:
        raise OSError("Mach timebase is unavailable")
    # rusage_info_v0 starts with a 16-byte UUID followed by ten uint64_t fields.
    # CPU fields are Mach ticks, unlike the byte-valued resident size.
    return info, ctypes.c_uint64 * 12, timebase[0] / timebase[1] / 1_000_000_000


def _darwin_process(pid: int) -> tuple[float, int]:
    info, buffer_type, seconds_per_tick = _darwin_usage_api()
    usage = buffer_type()
    if info(pid, 0, usage):
        raise OSError("Process usage is unavailable")
    return (usage[2] + usage[3]) * seconds_per_tick, usage[8]


def process_usage(pids: tuple[int, ...]) -> dict[int, tuple[float, int]]:
    collect = {"linux": _linux_process, "darwin": _darwin_process}.get(sys.platform)
    result = {}
    if collect is not None:
        for pid in pids:
            try:
                result[pid] = collect(pid)
            except (OSError, AttributeError, ValueError, IndexError):
                continue
    return result


@dataclass
class ProcessUsage:
    scope: str
    samples: int = 0
    first: tuple[float, float] | None = None
    recent: tuple[float, float] | None = None
    rss: int | None = None
    peak_rss: int | None = None
    cpu_percent: float | None = None
    peak_cpu_percent: float | None = None

    def observe(self, usage: tuple[float, int] | None, now: float) -> None:
        if usage is None:
            return
        cpu, self.rss = usage
        self.peak_rss = max(self.rss, self.peak_rss or 0)
        if self.recent is not None and now > self.recent[0]:
            self.cpu_percent = 100 * max(0, cpu - self.recent[1]) / (now - self.recent[0])
            self.peak_cpu_percent = max(self.cpu_percent, self.peak_cpu_percent or 0)
        if self.first is None:
            self.first = (now, cpu)
        self.recent = (now, cpu)
        self.samples += 1

    def snapshot(self) -> dict:
        total = self.recent[1] - self.first[1] if self.recent else None
        elapsed = self.recent[0] - self.first[0] if self.recent else 0.0
        return {
            "scope": self.scope, "samples": self.samples,
            "rss_bytes": self.rss, "peak_rss_bytes": self.peak_rss,
            "cpu_seconds": total, "cpu_percent": self.cpu_percent,
            "peak_cpu_percent": self.peak_cpu_percent,
            "average_cpu_percent": 100 * total / elapsed if elapsed else None,
        }


@lru_cache(maxsize=256)
def _page_bytes(path: Path, device: int, inode: int, size: int, mtime_ns: int) -> int:
    del device, inode, mtime_ns
    if size < 32:
        raise ValueError("part has no footer")
    with path.open("rb") as part:
        part.seek(size - 32)
        offset, length, _, magic, reserved, _ = struct.unpack("<QII8sII", part.read(32))
        if reserved or offset + length != size - 32 or not offset:
            raise ValueError("invalid tablet part footer")
        if magic == b"HWPART01":
            return offset
        if magic != b"HWTBL0P1" or not 4 <= length <= 10 * 1024 * 1024:
            raise ValueError("invalid L0 directory")
        part.seek(offset)
        directory = part.read(length)
    if len(directory) != length or int.from_bytes(directory[:4], "little") != 2:
        raise ValueError("unknown L0 directory format")
    position = 4

    def integer() -> int:
        nonlocal position
        value = 0
        for shift in range(0, 64, 7):
            if position == length:
                break
            byte = directory[position]
            position += 1
            value |= (byte & 127) << shift
            if byte < 128:
                return value
        raise ValueError("invalid directory integer")

    integer()
    integer()
    sections = integer()
    if not 1 <= sections <= 65536:
        raise ValueError("invalid L0 section count")
    pages = end = 0
    for _ in range(sections):
        integer()
        start, size_bytes, index, index_bytes = integer(), integer(), integer(), integer()
        if start != end or start + size_bytes != index:
            raise ValueError("invalid L0 page span")
        pages += size_bytes
        end = index + index_bytes
        for _ in range(9):
            integer()
    if position != length or end != offset:
        raise ValueError("invalid L0 section lengths")
    return pages

def disk_usage(data_dir: Path) -> dict:
    usage = dict.fromkeys(
        ("wal_bytes", "index_bytes", "data_bytes", "other_bytes", "total_bytes", "allocated_bytes",
         "unclassified_part_bytes", "raced_files"), 0,
    )

    def missed(_exc: OSError) -> None:
        usage["raced_files"] += 1

    for directory, _, filenames in os.walk(data_dir, onerror=missed):
        parent = Path(directory)
        relative = parent.relative_to(data_dir).parts
        area = (relative or ("",))[0]
        tablet_node = len(relative) == 1 and re.fullmatch(r"node-[0-9]+", area)
        for name in filenames:
            path = parent / name
            try:
                st = path.lstat()
            except OSError as exc:
                missed(exc)
                continue
            if not stat.S_ISREG(st.st_mode):
                continue
            size = st.st_size
            usage["total_bytes"] += size
            usage["allocated_bytes"] += st.st_blocks * 512
            if tablet_node and re.fullmatch(r"wal-[0-9a-f]{16}\.log", name):
                usage["wal_bytes"] += size
            elif tablet_node and re.fullmatch(r"catalog-[0-9a-f]{16}-[0-9a-f]{16}\.hwc", name):
                usage["index_bytes"] += size
            elif tablet_node and re.fullmatch(r"l[01]-[0-9a-f]{16}\.part", name):
                try:
                    pages = _page_bytes(path, st.st_dev, st.st_ino, size, st.st_mtime_ns)
                except (OSError, ValueError, struct.error):
                    usage["unclassified_part_bytes"] += size
                    usage["other_bytes"] += size
                else:
                    usage["index_bytes"] += size - pages
                    usage["data_bytes"] += pages
            else:
                usage["other_bytes"] += size
    usage["sampled_at_ms"] = time.time_ns() // 1_000_000
    return usage


@dataclass
class Resources:
    engine: ProcessUsage = field(default_factory=lambda: ProcessUsage("private_hourwing_process"))
    load_generator: ProcessUsage = field(
        default_factory=lambda: ProcessUsage("shared_benchmark_http_service_process")
    )
    disk_runtime: dict | None = None
    disk_after_restart: dict | None = None

    def snapshot(self) -> dict:
        return {
            "engine": self.engine.snapshot(), "load_generator": self.load_generator.snapshot(),
            "disk_runtime": self.disk_runtime.copy() if self.disk_runtime else None,
            "disk_after_restart": self.disk_after_restart.copy() if self.disk_after_restart else None,
        }

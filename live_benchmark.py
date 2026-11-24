# SPDX-License-Identifier: Apache-2.0
"""Run a bounded, paced remote-write workload against a private Hourwing process."""

from __future__ import annotations

import http.client
import math
import os
import re
import subprocess
import tempfile
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path

from remote_write import WRITE_HEADERS, remote_write


_RUN_SLOT = threading.Lock()
_STARTUP_TIMEOUT = 5.0
_REQUEST_TIMEOUT = 1.0
_POLL_INTERVAL = 0.05
_BATCH_SIZE = 1000
_LISTEN_LINE = re.compile(rb"hourwing: listening on 127\.0\.0\.1:([0-9]{1,5})")


class BenchmarkBusy(RuntimeError):
    """A benchmark already owns the process-wide run slot."""


class BenchmarkUnavailable(RuntimeError):
    """The executor is disabled, closed, or lacks an executable engine."""


class _RunFailed(RuntimeError):
    pass


@dataclass
class _Run:
    series: int
    interval_seconds: int
    duration_seconds: int
    run_id: str = field(default_factory=lambda: uuid.uuid4().hex)
    state: str = "starting"
    started_at: float | None = None
    ended_at: float | None = None
    sent_samples: int = 0
    sent_requests: int = 0
    acknowledged_samples: int = 0
    failed_requests: int = 0
    ack_ms: list[float] = field(default_factory=list)
    error: str | None = None

    def snapshot(self) -> dict:
        elapsed = 0.0
        if self.started_at is not None:
            end = self.ended_at if self.ended_at is not None else time.monotonic()
            elapsed = end - self.started_at
        latencies = sorted(self.ack_ms)
        acknowledged_requests = len(latencies)
        return {
            "state": self.state,
            "run_id": self.run_id,
            "series": self.series,
            "interval_seconds": self.interval_seconds,
            "duration_seconds": self.duration_seconds,
            "elapsed_seconds": elapsed,
            "sent_samples": self.sent_samples,
            "sent_requests": self.sent_requests,
            "acknowledged_samples": self.acknowledged_samples,
            "acknowledged_requests": acknowledged_requests,
            "failed_requests": self.failed_requests,
            "samples_per_second": self.acknowledged_samples / elapsed if elapsed else 0.0,
            "p95_ack_ms": latencies[math.ceil(0.95 * acknowledged_requests) - 1] if latencies else None,
            "error": self.error,
        }


class LiveBenchmark:
    """Run one benchmark at a time using a trusted, operator-configured executable."""

    def __init__(self, engine_binary: str | Path | None):
        self._engine_binary = engine_binary
        self._lock = threading.Lock()
        self._closed = threading.Event()
        self._worker: threading.Thread | None = None
        self._run: _Run | None = None

    def start(self, series: int, interval_seconds: int, duration_seconds: int) -> dict:
        """Validate the settings, reserve the run slot, and return a starting snapshot."""
        for name, value, minimum, maximum in (
            ("series", series, 1, 10000),
            ("interval_seconds", interval_seconds, 1, 30),
            ("duration_seconds", duration_seconds, 2, 60),
        ):
            if type(value) is not int or not minimum <= value <= maximum:
                raise ValueError(f"{name} must be an integer from {minimum} to {maximum}")
        if duration_seconds < interval_seconds:
            raise ValueError("duration_seconds must be at least interval_seconds")

        with self._lock:
            if self._closed.is_set():
                raise BenchmarkUnavailable("Benchmark executor is closed")
            binary = self._resolve_binary()
            if not _RUN_SLOT.acquire(blocking=False):
                raise BenchmarkBusy("A benchmark is already in progress")
            try:
                run = _Run(series, interval_seconds, duration_seconds)
                worker = threading.Thread(
                    target=self._execute, args=(binary, run), name="hourwing-benchmark", daemon=False
                )
                worker.start()
            except BaseException:
                _RUN_SLOT.release()
                raise
            self._run = run
            self._worker = worker
            return run.snapshot()

    def status(self) -> dict:
        """Return an independent snapshot of the latest run, or the idle state."""
        with self._lock:
            if self._run is not None:
                return self._run.snapshot()
            return {"state": "closed" if self._closed.is_set() else "idle", "run_id": None}

    def close(self) -> None:
        """Cancel any active run and wait for its process and data to be cleaned up."""
        with self._lock:
            self._closed.set()
            worker = self._worker
            if self._run is not None:
                self._run.state = "stopping" if worker is not None else "closed"
        if worker is not None:
            worker.join()

    def _resolve_binary(self) -> Path:
        if self._engine_binary is None:
            raise BenchmarkUnavailable("Live benchmark is disabled")
        try:
            binary = Path(self._engine_binary).expanduser().resolve(strict=True)
        except (OSError, RuntimeError, ValueError) as exc:
            raise BenchmarkUnavailable("Hourwing executable is unavailable") from exc
        if not binary.is_file() or not os.access(binary, os.X_OK):
            raise BenchmarkUnavailable("Hourwing executable is unavailable")
        return binary

    def _execute(self, binary: Path, run: _Run) -> None:
        error = None
        try:
            with tempfile.TemporaryDirectory(prefix="hourwing-benchmark-", dir=os.environ.get("TMPDIR")) as directory:
                root = Path(directory)
                data_dir = root / "data"
                data_dir.mkdir(mode=0o700)
                stderr_path = root / "stderr"
                if self._closed.is_set():
                    return
                with stderr_path.open("wb") as stderr:
                    try:
                        process = subprocess.Popen(
                            [str(binary), "--listen", "127.0.0.1:0", "--data-dir", str(data_dir), "--threads", "1"],
                            stdin=subprocess.DEVNULL,
                            stdout=subprocess.DEVNULL,
                            stderr=stderr,
                        )
                    except OSError as exc:
                        raise _RunFailed(f"Hourwing could not start ({exc.strerror})") from exc
                try:
                    port = self._read_port(process, stderr_path)
                    if port is not None:
                        self._run_workload(process, port, run)
                finally:
                    with self._lock:
                        run.ended_at = time.monotonic()
                    self._terminate(process)
        except _RunFailed as exc:
            error = str(exc)
        except Exception as exc:
            error = f"Benchmark setup or execution failed ({type(exc).__name__})"
        finally:
            with self._lock:
                if self._closed.is_set():
                    run.state = "closed"
                else:
                    run.state = "failed" if error else "completed"
                run.error = error
                self._worker = None
                _RUN_SLOT.release()

    def _read_port(self, process: subprocess.Popen, stderr_path: Path) -> int | None:
        deadline = time.monotonic() + _STARTUP_TIMEOUT
        pending = b""
        with stderr_path.open("rb", buffering=0) as stderr:
            while not self._closed.is_set():
                self._check_process(process)
                if time.monotonic() >= deadline:
                    raise _RunFailed("Hourwing did not announce its loopback port before the startup timeout")
                data = stderr.read(4096)
                if not data:
                    self._closed.wait(_POLL_INTERVAL)
                    continue
                *lines, pending = (pending + data).split(b"\n")
                for line in lines:
                    if line.startswith(b"hourwing: listening on "):
                        match = _LISTEN_LINE.fullmatch(line.rstrip(b"\r"))
                        if match is None or not 1 <= int(match[1]) <= 65535:
                            raise _RunFailed("Hourwing announced an invalid loopback port")
                        return int(match[1])
                if len(pending) > 4096:
                    raise _RunFailed("Hourwing emitted an oversized startup log line")
        return None

    @staticmethod
    def _check_process(process: subprocess.Popen) -> None:
        code = process.poll()
        if code is not None:
            raise _RunFailed(f"Hourwing exited unexpectedly (status {code})")

    @staticmethod
    def _terminate(process: subprocess.Popen) -> None:
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=1)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()

    def _wait_until(self, process: subprocess.Popen, scheduled_at: float) -> bool:
        while not self._closed.is_set():
            self._check_process(process)
            remaining = scheduled_at - time.monotonic()
            if remaining <= 0:
                return True
            self._closed.wait(min(remaining, _POLL_INTERVAL))
        return False

    def _run_workload(self, process: subprocess.Popen, port: int, run: _Run) -> None:
        with self._lock:
            if self._closed.is_set():
                return
            tick = run.started_at = time.monotonic()
            run.state = "running"
        deadline = tick + run.duration_seconds
        timestamp_ms = 0
        while tick < deadline and self._wait_until(process, tick):
            now = time.monotonic()
            if now >= deadline:
                break
            if now - tick >= run.interval_seconds:
                # Resume on the original schedule after missing a tick entirely.
                tick += (math.floor((now - tick) / run.interval_seconds) + 1) * run.interval_seconds
                continue
            timestamp_ms = max(time.time_ns() // 1_000_000, timestamp_ms + 1)
            for first in range(0, run.series, _BATCH_SIZE):
                if self._closed.is_set() or time.monotonic() >= deadline:
                    return
                self._check_process(process)
                count = min(_BATCH_SIZE, run.series - first)
                payload = remote_write(
                    {
                        "labels": {"__name__": "hourwing_benchmark_sample", "series": f"s{index:05d}"},
                        "timestamp_ms": timestamp_ms,
                        "value_bits": "3ff0000000000000",
                    }
                    for index in range(first, first + count)
                )
                if self._closed.is_set() or time.monotonic() >= deadline:
                    return
                self._send_batch(process, port, run, payload, count, deadline)

            tick += run.interval_seconds
            now = time.monotonic()
            if tick < now:
                tick += math.ceil((now - tick) / run.interval_seconds) * run.interval_seconds

        self._wait_until(process, deadline)

    def _send_batch(
        self, process: subprocess.Popen, port: int, run: _Run, payload: bytes, count: int, deadline: float
    ) -> None:
        started_at = time.monotonic()
        if started_at >= deadline:
            return
        request_deadline = min(deadline, started_at + _REQUEST_TIMEOUT)
        connection = http.client.HTTPConnection("127.0.0.1", port, timeout=request_deadline - started_at)
        try:
            connection.connect()
            # Once connected, a later port reuse cannot redirect this socket.
            self._check_process(process)
            remaining = request_deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError
            connection.sock.settimeout(remaining)
            connection.request("POST", "/api/v1/write", body=payload, headers=WRITE_HEADERS)
            with self._lock:
                run.sent_requests += 1
                run.sent_samples += count
            remaining = request_deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError
            connection.sock.settimeout(remaining)
            with connection.getresponse() as response:
                ack_ms = (time.monotonic() - started_at) * 1000
                if response.status != 204:
                    raise _RunFailed(f"Benchmark write returned HTTP {response.status}; expected 204")
        except (OSError, http.client.HTTPException, _RunFailed) as exc:
            with self._lock:
                run.failed_requests += 1
            if isinstance(exc, _RunFailed):
                raise
            raise _RunFailed(f"Benchmark write failed ({type(exc).__name__})") from exc
        finally:
            connection.close()

        with self._lock:
            run.acknowledged_samples += count
            run.ack_ms.append(ack_ms)

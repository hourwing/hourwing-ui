# SPDX-License-Identifier: Apache-2.0
"""Run a bounded, paced remote-write workload against a private Hourwing process."""

from __future__ import annotations

import http.client
import math
import os
import queue
import re
import subprocess
import tempfile
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from dataclasses import dataclass, field
from pathlib import Path

from benchmark_observability import LATENCY_METHOD, Latencies, Resources, disk_usage, process_usage
from benchmark_queries import QUERY_KINDS, QUERY_WINDOW_SECONDS, NativeQueries, QueryError, QueryOracle, QuerySummary
from benchmark_workload import WORKLOAD_VERSION, AckLedger, ServiceWorkload, labels, sample_value
from remote_write import WRITE_HEADERS, remote_write


_RUN_SLOT = threading.Lock()
_STARTUP_TIMEOUT = 5.0
_RECOVERY_TIMEOUT = 120.0
_REQUEST_TIMEOUT = 1.0
_SERVICE_WRITE_TIMEOUT = 5.0
_POLL_INTERVAL = 0.05
_BATCH_SIZE = 1000
_QUEUE_DEPTH = 2
_RESOURCE_INTERVAL = 2.0
_DISK_INTERVAL = 15.0
_LISTEN_PREFIX = re.compile(
    rb"(?:[0-9T:.Z-]+ +INFO +hourwing_cluster::http_server: HTTP API listening addr=|hourwing: listening on )"
)
_LOOPBACK = re.compile(rb"127\.0\.0\.1:([0-9]{1,5})")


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
    profile: str
    write_concurrency: int
    query_concurrency: int
    batch_size: int
    run_id: str = field(default_factory=lambda: uuid.uuid4().hex)
    state: str = "starting"
    phase: str = "starting"
    started_at: float | None = None
    ended_at: float | None = None
    sent_samples: int = 0
    sent_requests: int = 0
    acknowledged_samples: int = 0
    failed_requests: int = 0
    last_write_error: str | None = None
    settled_samples: int = 0
    settled_acknowledged_samples: int = 0
    dropped_batches: int = 0
    first_sample_ms: int | None = None
    last_sample_ms: int | None = None
    ack_latency: Latencies = field(default_factory=Latencies)
    query_latency: Latencies = field(default_factory=Latencies)
    queries: dict[str, QuerySummary] = field(default_factory=lambda: {kind: QuerySummary() for kind in QUERY_KINDS})
    resources: Resources = field(default_factory=Resources)
    restart_verification: dict = field(default_factory=dict)
    error: str | None = None

    @property
    def ticks(self) -> int:
        return math.ceil(self.duration_seconds / self.interval_seconds)

    @property
    def batches(self) -> int:
        return math.ceil(self.series / self.batch_size)

    def snapshot(self) -> dict:
        elapsed = 0.0
        if self.started_at is not None:
            end = self.ended_at if self.ended_at is not None else time.monotonic()
            elapsed = end - self.started_at
        p95_ack, p99_ack = self.ack_latency.quantiles()
        p95_query, p99_query = self.query_latency.quantiles()
        planned = self.series * self.ticks
        coverage = 0.0 if self.first_sample_ms is None else (self.last_sample_ms - self.first_sample_ms) / 1000
        return {
            "state": self.state,
            "phase": self.phase,
            "run_id": self.run_id,
            "profile": self.profile,
            "workload_version": WORKLOAD_VERSION if self.profile == "service" else "legacy-v1",
            "series": self.series,
            "interval_seconds": self.interval_seconds,
            "duration_seconds": self.duration_seconds,
            "write_concurrency": self.write_concurrency,
            "query_concurrency": self.query_concurrency,
            "batch_size": self.batch_size,
            "elapsed_seconds": elapsed,
            "planned_samples": planned,
            "planned_requests": self.batches * self.ticks,
            "sent_samples": self.sent_samples,
            "sent_requests": self.sent_requests,
            "acknowledged_samples": self.acknowledged_samples,
            "acknowledged_requests": self.ack_latency.count,
            "failed_requests": self.failed_requests,
            "last_write_error": self.last_write_error,
            "settled_samples": self.settled_samples,
            "settled_missing_samples": self.settled_samples - self.settled_acknowledged_samples,
            "dropped_batches": self.dropped_batches,
            "missing_samples": planned - self.acknowledged_samples,
            "unsent_samples": planned - self.sent_samples,
            "unacknowledged_samples": self.sent_samples - self.acknowledged_samples,
            "samples_per_second": self.acknowledged_samples / elapsed if elapsed else 0.0,
            "p95_ack_ms": p95_ack,
            "p99_ack_ms": p99_ack,
            "latency_quantile_method": LATENCY_METHOD,
            "query_requests": self.query_latency.count,
            "failed_queries": sum(summary.errors for summary in self.queries.values()),
            "incorrect_queries": sum(summary.incorrect for summary in self.queries.values()),
            "p95_query_ms": p95_query,
            "p99_query_ms": p99_query,
            "query_window_seconds": QUERY_WINDOW_SECONDS,
            "history_coverage_seconds": coverage,
            "history_sample_start_ms": self.first_sample_ms,
            "history_sample_end_ms": self.last_sample_ms,
            "queries": {kind: summary.snapshot() for kind, summary in self.queries.items()},
            "resources": self.resources.snapshot(),
            "restart_verification": deepcopy(self.restart_verification) if self.restart_verification else {
                "status": "pending" if self.profile == "service" else "not_applicable",
                "expected": 0, "checked": 0, "missing": 0, "incorrect": 0,
            },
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

    def start(
        self, series: int = 100_000, interval_seconds: int = 15, duration_seconds: int = 3600, *,
        profile: str | None = None, write_concurrency: int | None = None,
        query_concurrency: int | None = None, batch_size: int | None = None,
    ) -> dict:
        """Validate the settings, reserve the run slot, and return a starting snapshot."""
        controls = (write_concurrency, query_concurrency, batch_size)
        if profile is None:
            old_form = type(duration_seconds) is int and duration_seconds <= 60 and all(value is None for value in controls)
            profile = "legacy" if old_form else "service"
        if profile not in ("legacy", "service"):
            raise ValueError("profile must be legacy or service")
        legacy = profile == "legacy"
        if legacy and any(value is not None for value in controls):
            raise ValueError("legacy profile uses its original write settings")
        if write_concurrency is None:
            write_concurrency = 1 if legacy else 4
        if query_concurrency is None:
            query_concurrency = 0 if legacy else 1
        if batch_size is None:
            batch_size = _BATCH_SIZE
        for name, value, minimum, maximum in (
            ("series", series, 1, 10_000 if legacy else 100_000),
            ("interval_seconds", interval_seconds, 1, 30),
            ("duration_seconds", duration_seconds, 2, 60 if legacy else 21_600),
            ("write_concurrency", write_concurrency, 1, 16),
            ("query_concurrency", query_concurrency, 0, 8),
            ("batch_size", batch_size, 1 if legacy else 20, 1000),
        ):
            if type(value) is not int or not minimum <= value <= maximum:
                raise ValueError(f"{name} must be an integer from {minimum} to {maximum}")
        if duration_seconds < interval_seconds:
            raise ValueError("duration_seconds must be at least interval_seconds")
        if duration_seconds > 60 and (duration_seconds not in (3600, 10_800, 21_600) or interval_seconds not in (15, 30)):
            raise ValueError("Long tests use interval 15 or 30 seconds and duration 1, 3, or 6 hours")

        with self._lock:
            if self._closed.is_set():
                raise BenchmarkUnavailable("Benchmark executor is closed")
            binary = self._resolve_binary()
            if not _RUN_SLOT.acquire(blocking=False):
                raise BenchmarkBusy("A benchmark is already in progress")
            try:
                run = _Run(series, interval_seconds, duration_seconds, profile, write_concurrency,
                           query_concurrency, batch_size)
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
                self._run.phase = self._run.state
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
                process = self._launch(binary, data_dir, stderr_path)
                try:
                    port = self._read_port(process, stderr_path, _STARTUP_TIMEOUT)
                    if port is None:
                        return
                    if run.profile == "legacy":
                        self._run_workload(process, port, run)
                    else:
                        oracle = self._run_service(process, port, data_dir, run)
                        if not self._closed.is_set():
                            self._restart(binary, process, data_dir, stderr_path, run, oracle)
                finally:
                    with self._lock:
                        if run.ended_at is None:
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
                    if run.profile == "legacy" and not error:
                        run.settled_samples = run.series * run.ticks
                if run.restart_verification.get("status") == "running":
                    run.restart_verification = {
                        **run.restart_verification, "status": "cancelled" if self._closed.is_set() else "failed",
                    }
                run.phase = run.state
                run.error = error
                self._worker = None
                _RUN_SLOT.release()

    @staticmethod
    def _launch(binary: Path, data_dir: Path, stderr_path: Path) -> subprocess.Popen:
        with stderr_path.open("wb") as stderr:
            try:
                return subprocess.Popen(
                    [str(binary), "--listen", "127.0.0.1:0", "--tablet-cluster-dir", str(data_dir), "--threads", "1"],
                    stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=stderr,
                    # The private child must announce its assigned port even if the parent uses JSON or warn.
                    env={**os.environ, "HOURWING_LOG_FORMAT": "text", "HOURWING_LOG": "info,openraft=warn"},
                )
            except OSError as exc:
                raise _RunFailed(f"Hourwing could not start ({exc.strerror})") from exc

    def _read_port(self, process: subprocess.Popen, stderr_path: Path, timeout: float) -> int | None:
        deadline = time.monotonic() + timeout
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
                    prefix = _LISTEN_PREFIX.match(line)
                    if prefix:
                        match = _LOOPBACK.fullmatch(line.rstrip(b"\r"), prefix.end())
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

    def _wait_until(
        self, process: subprocess.Popen, scheduled_at: float, abort: threading.Event | None = None,
    ) -> bool:
        while not self._closed.is_set() and not (abort and abort.is_set()):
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
            run.phase = "writing"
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
            for first in range(0, run.series, run.batch_size):
                if self._closed.is_set() or time.monotonic() >= deadline:
                    return
                self._check_process(process)
                count = min(run.batch_size, run.series - first)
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
                try:
                    acknowledged = self._send_batch(process, port, run, payload, count, deadline, _REQUEST_TIMEOUT)
                except _RunFailed:
                    with self._lock:
                        run.settled_samples += count
                    raise
                if acknowledged:
                    with self._lock:
                        if run.first_sample_ms is None:
                            run.first_sample_ms = timestamp_ms
                        run.last_sample_ms = timestamp_ms
                        run.settled_samples += count
                        run.settled_acknowledged_samples += count

            tick += run.interval_seconds
            now = time.monotonic()
            if tick < now:
                tick += math.ceil((now - tick) / run.interval_seconds) * run.interval_seconds

        self._wait_until(process, deadline)

    def _send_batch(
        self, process: subprocess.Popen, port: int, run: _Run, payload: bytes, count: int,
        deadline: float, timeout: float,
    ) -> bool:
        started_at = time.monotonic()
        if started_at >= deadline:
            return False
        request_deadline = min(deadline, started_at + timeout)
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
            failure = exc if isinstance(exc, _RunFailed) else _RunFailed(f"Benchmark write failed ({type(exc).__name__})")
            with self._lock:
                run.failed_requests += 1
                run.last_write_error = str(failure)
            if isinstance(exc, _RunFailed):
                raise
            raise failure from exc
        finally:
            connection.close()

        with self._lock:
            run.acknowledged_samples += count
            run.ack_latency.add(ack_ms)
        return True

    def _run_service(
        self, process: subprocess.Popen, port: int, data_dir: Path, run: _Run,
    ) -> QueryOracle:
        workload = ServiceWorkload(run.series, run.interval_seconds, run.batch_size, time.time_ns() // 1_000_000)
        ledger = AckLedger(run.ticks, run.batches)
        oracle = QueryOracle(workload, ledger)
        native = NativeQueries(process, port)
        queues = [queue.Queue(maxsize=_QUEUE_DEPTH) for _ in range(run.write_concurrency)]
        scheduled = threading.Event()
        abort = threading.Event()
        stop_queries = threading.Event()
        stop_sampling = threading.Event()
        with self._lock:
            if self._closed.is_set():
                return oracle
            start = run.started_at = time.monotonic()
            run.state = "running"
            run.phase = "writing"
        deadline = start + run.duration_seconds

        def guarded(callback, *args):
            try:
                callback(*args)
            except Exception:
                abort.set()
                raise

        worker_count = run.write_concurrency + run.query_concurrency + 1
        with ThreadPoolExecutor(max_workers=worker_count, thread_name_prefix="hourwing-load") as pool:
            try:
                writers = [
                    pool.submit(guarded, self._write_worker, process, port, run, workload, ledger, pending, scheduled, abort)
                    for pending in queues
                ]
                readers = [
                    pool.submit(guarded, self._query_worker, run, oracle, native, worker, start, stop_queries, abort)
                    for worker in range(run.query_concurrency)
                ]
                sampler = pool.submit(guarded, self._sample_resources, run, process, data_dir, stop_sampling)
                self._schedule_batches(process, run, oracle, queues, start, deadline, abort)
                scheduled.set()
                self._wait_until(process, deadline, abort)
                for writer in writers:
                    writer.result()
                self._check_process(process)
            finally:
                scheduled.set()
                stop_queries.set()
                with self._lock:
                    run.ended_at = time.monotonic()
                # All background workers are joined before restart or cleanup.
                stop_sampling.set()
            for reader in readers:
                reader.result()
            sampler.result()

        if self._closed.is_set():
            return oracle
        if abort.is_set():
            raise _RunFailed("A benchmark worker failed")
        with self._lock:
            run.phase = "verifying"
        if run.query_concurrency:
            # One stable final window for all four kinds, including very short runs
            # and kinds whose online attempts overlapped a slow writer.
            for kind in QUERY_KINDS:
                if self._closed.is_set():
                    break
                self._measure_query(run, oracle, native, kind)
        self._observe_resources(run, process, data_dir, read_disk=True)
        return oracle

    def _schedule_batches(
        self, process: subprocess.Popen, run: _Run, oracle: QueryOracle,
        queues: list[queue.Queue], start: float, deadline: float, abort: threading.Event,
    ) -> None:
        for tick in range(run.ticks):
            tick_at = start + tick * run.interval_seconds
            stop_at = min(deadline, tick_at + run.interval_seconds)
            spread = 0.9 * (stop_at - tick_at)
            for batch in range(run.batches):
                pace_at = tick_at + spread * batch / run.batches
                if not self._wait_until(process, pace_at, abort):
                    return
                if time.monotonic() >= stop_at:
                    self._drop_batches(run, oracle, tick, batch, run.batches)
                    break
                # A stable shard preserves ordering for every series across ticks.
                # The queue holds metadata only, and never delays the pacing clock.
                try:
                    queues[batch % len(queues)].put_nowait((tick, batch, stop_at))
                except queue.Full:
                    self._drop_batches(run, oracle, tick, batch, batch + 1)

    def _drop_batches(self, run: _Run, oracle: QueryOracle, tick: int, first: int, past_last: int) -> None:
        with self._lock:
            run.dropped_batches += past_last - first
            run.settled_samples += oracle.workload.count(first, past_last)
            oracle.ledger.settle(tick, past_last - first)

    def _write_worker(
        self, process: subprocess.Popen, port: int, run: _Run, workload: ServiceWorkload,
        ledger: AckLedger, pending: queue.Queue, scheduled: threading.Event, abort: threading.Event,
    ) -> None:
        while not self._closed.is_set() and not abort.is_set():
            try:
                tick, batch, stop_at = pending.get(timeout=_POLL_INTERVAL)
            except queue.Empty:
                if scheduled.is_set():
                    return
                continue
            count = workload.count(batch, batch + 1)
            acknowledged = False
            dropped = True
            if time.monotonic() < stop_at:
                payload, _ = workload.batch(batch, tick)
                if not self._closed.is_set() and time.monotonic() < stop_at:
                    try:
                        acknowledged = self._send_batch(
                            process, port, run, payload, count, stop_at + _SERVICE_WRITE_TIMEOUT, _SERVICE_WRITE_TIMEOUT,
                        )
                        dropped = not acknowledged
                    except _RunFailed:
                        # Count this request and leave its samples unconfirmed. No retry
                        # can establish whether a timed-out body was made durable.
                        dropped = False
            with self._lock:
                ledger.settle(tick, batch=batch, points=count if acknowledged else 0)
                run.settled_samples += count
                run.dropped_batches += dropped
                if acknowledged:
                    run.settled_acknowledged_samples += count
                    run.first_sample_ms = workload.timestamp(ledger.first_ack[0])
                    run.last_sample_ms = workload.timestamp(ledger.last_ack[0])

    def _query_worker(
        self, run: _Run, oracle: QueryOracle, native: NativeQueries, worker: int, start: float,
        stop: threading.Event, abort: threading.Event,
    ) -> None:
        spacing = run.interval_seconds / len(QUERY_KINDS)
        position = worker
        target = start + spacing * (worker + 0.5) / run.query_concurrency
        while not (self._closed.is_set() or stop.is_set() or abort.is_set()):
            if stop.wait(max(0.0, min(_POLL_INTERVAL, target - time.monotonic()))):
                return
            if time.monotonic() < target:
                continue
            self._measure_query(run, oracle, native, QUERY_KINDS[position % len(QUERY_KINDS)])
            position += 1
            target += spacing
            now = time.monotonic()
            if target < now:
                target += math.ceil((now - target) / spacing) * spacing

    def _measure_query(self, run: _Run, oracle: QueryOracle, native: NativeQueries, kind: str) -> None:
        ledger = oracle.ledger
        with self._lock:
            window = (ledger.frontier, ledger.first_published, ledger.last_published)
        if window[0] < 0:
            return
        result = oracle.measure(native, kind, *window)
        with self._lock:
            run.queries[kind].record(result)
            run.query_latency.add(result.elapsed_ms)

    def _observe_resources(self, run: _Run, process: subprocess.Popen, data_dir: Path, *, read_disk: bool) -> None:
        pid = os.getpid()
        observations = process_usage((process.pid, pid))
        disk = disk_usage(data_dir) if read_disk else None
        now = time.monotonic()
        with self._lock:
            run.resources.engine.observe(observations.get(process.pid), now)
            run.resources.load_generator.observe(observations.get(pid), now)
            if disk is not None:
                run.resources.disk_runtime = disk

    def _sample_resources(
        self, run: _Run, process: subprocess.Popen, data_dir: Path, stop: threading.Event,
    ) -> None:
        disk_at = 0.0
        while not stop.is_set() and not self._closed.is_set():
            now = time.monotonic()
            read_disk = now >= disk_at
            self._observe_resources(run, process, data_dir, read_disk=read_disk)
            if read_disk:
                disk_at = now + _DISK_INTERVAL
            stop.wait(_RESOURCE_INTERVAL)

    def _restart(
        self, binary: Path, process: subprocess.Popen, data_dir: Path, stderr_path: Path,
        run: _Run, oracle: QueryOracle,
    ) -> None:
        points = oracle.restart_points(run.ticks)
        result = {
            "status": "running", "method": "process_kill_then_reopen",
            "expected": sum(map(len, points.values())), "checked": 0, "missing": 0, "incorrect": 0,
            "errors": 0, "examples": [],
        }
        with self._lock:
            run.restart_verification = result.copy()
        if not points:
            raise _RunFailed("No confirmed samples are available for restart verification")
        self._check_process(process)
        process.kill()
        process.wait()
        if self._closed.is_set():
            return
        restarted = self._launch(binary, data_dir, stderr_path)
        try:
            port = self._read_port(restarted, stderr_path, _RECOVERY_TIMEOUT)
            if port is None:
                return
            disk = disk_usage(data_dir)
            with self._lock:
                run.resources.disk_after_restart = disk
            self._verify_points(run, NativeQueries(restarted, port), oracle, points, result)
        finally:
            self._terminate(restarted)

    def _verify_points(
        self, run: _Run, native: NativeQueries, oracle: QueryOracle,
        points: dict[int, tuple[int, ...]], result: dict,
    ) -> None:
        examples = []
        for index, ticks in points.items():
            if self._closed.is_set():
                return
            try:
                actual = oracle.read_restart_points(native, index, ticks)
            except (QueryError, KeyError, TypeError, ValueError, OverflowError):
                result["errors"] += 1
                actual = None
            if actual is not None:
                for tick in ticks:
                    stamp = oracle.workload.timestamp(tick)
                    want = sample_value(index, tick)
                    observed = actual.get(stamp)
                    result["checked"] += 1
                    result["missing"] += observed is None
                    result["incorrect"] += observed is not None and observed != want
                    if len(examples) < 6:
                        examples.append({"labels": labels(index), "timestamp_ms": stamp, "expected": want, "actual": observed})
            with self._lock:
                run.restart_verification = {**result, "examples": examples.copy()}
        failed = result["checked"] != result["expected"] or result["missing"] or result["incorrect"]
        with self._lock:
            run.restart_verification = {**result, "examples": examples, "status": "failed" if failed else "passed"}
        if failed:
            raise _RunFailed("Confirmed samples failed restart verification")

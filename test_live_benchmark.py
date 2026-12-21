# SPDX-License-Identifier: Apache-2.0
import http.client
import json
import math
import os
import queue
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from benchmark_observability import Latencies, disk_usage
from benchmark_queries import QUERY_KINDS, QueryOracle
from benchmark_workload import BUCKET, AckLedger, ServiceWorkload, labels, sample_value
from live_benchmark import BenchmarkBusy, BenchmarkUnavailable, LiveBenchmark, _Run
from remote_write import remote_write, varint
from server import Engine, Handler, PageServer


_ENGINE = '''#!/usr/bin/env python3
import json
import os
import signal
import sys
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

mode = Path(__file__).parent.name
log_path = Path(__file__).with_name("events.jsonl")
assert sys.argv[1:4] == ["--listen", "127.0.0.1:0", "--tablet-cluster-dir"]
assert sys.argv[5:] == ["--threads", "1"]
data_dir = Path(sys.argv[4])
assert data_dir.is_dir() and data_dir.stat().st_mode & 0o077 == 0
(data_dir / "test-data").write_text("private benchmark data")

def record(**event):
    with log_path.open("a") as out:
        out.write(json.dumps(event) + "\\n")

if mode == "ignore-term":
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
record(pid=os.getpid(), data_dir=str(data_dir))
if mode == "exit":
    sys.exit(7)
if mode == "bad-port":
    print("hourwing: listening on 127.0.0.1:0", file=sys.stderr, flush=True)
if mode == "bad-addr":
    print("2026-12-14T01:02:03.004Z  INFO hourwing_cluster::http_server: HTTP API listening addr=0.0.0.0:9111", file=sys.stderr, flush=True)
if mode in ("ignore-term", "bad-port", "bad-addr", "no-port"):
    time.sleep(30)
    sys.exit(8)

class Writer(BaseHTTPRequestHandler):
    request_count = 0

    def do_POST(self):
        assert self.path == "/api/v1/write"
        assert self.headers["Content-Type"] == "application/x-protobuf"
        assert self.headers["Content-Encoding"] == "snappy"
        assert self.headers["X-Prometheus-Remote-Write-Version"] == "0.1.0"
        payload = self.rfile.read(int(self.headers["Content-Length"]))
        Writer.request_count += 1
        record(payload=payload.hex(), received_at=time.monotonic())
        if mode == "exit-after-write":
            os._exit(9)
        if mode == "stall":
            time.sleep(30)
        if mode == "slow-first" and Writer.request_count == 1:
            time.sleep(1.2)
        if mode == "reject" and Writer.request_count == 2:
            self.send_response(302)
            self.send_header("Location", "/do-not-follow")
        else:
            self.send_response(204)
        self.end_headers()

with HTTPServer(("127.0.0.1", 0), Writer) as server:
    prefix = "hourwing: listening on "
    if mode == "tracing":
        assert os.environ["HOURWING_LOG_FORMAT"] == "text"
        print("2026-12-14T01:02:03.003Z  INFO other: HTTP API listening addr=127.0.0.1:0", file=sys.stderr)
        prefix = "2026-12-14T01:02:03.004Z  INFO hourwing_cluster::http_server: HTTP API listening addr="
    print(f"{prefix}127.0.0.1:{server.server_port}", file=sys.stderr, flush=True)
    server.serve_forever()
'''


class LiveBenchmarkTest(unittest.TestCase):
    def setUp(self):
        workspace = tempfile.TemporaryDirectory(prefix="test-live-benchmark-")
        self.addCleanup(workspace.cleanup)
        self.workspace = Path(workspace.name)

    def engine(self, mode):
        directory = self.workspace / mode
        directory.mkdir()
        binary = directory / "hourwing"
        binary.write_text(_ENGINE)
        binary.chmod(0o700)
        return binary

    def executor(self, binary):
        benchmark = LiveBenchmark(binary)
        self.addCleanup(benchmark.close)
        return benchmark

    @staticmethod
    def events(binary):
        log = binary.with_name("events.jsonl")
        return [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []

    def wait_for(self, condition):
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            result = condition()
            if result:
                return result
            time.sleep(0.01)
        self.fail("Timed out waiting for benchmark progress")

    def finished(self, benchmark):
        def terminal_status():
            progress = benchmark.status()
            if progress["state"] in {"completed", "failed", "closed"}:
                return progress

        return self.wait_for(terminal_status)

    def assert_cleaned(self, event):
        self.assertFalse(Path(event["data_dir"]).parent.exists())
        with self.assertRaises(ProcessLookupError):
            os.kill(event["pid"], 0)

    def test_validates_input_and_reports_unavailable_separately(self):
        disabled = self.executor(None)
        self.assertEqual(disabled.status()["state"], "idle")
        for parameters in (
            (True, 1, 2), (1.0, 1, 2), ("1", 1, 2), (0, 1, 2), (10001, 1, 2),
            (1, False, 2), (1, 0, 2), (1, 31, 32), (1, 1, 1), (1, 1, 61), (1, 3, 2),
        ):
            with self.subTest(parameters=parameters), self.assertRaises(ValueError):
                disabled.start(*parameters)
        non_executable = self.workspace / "non-executable"
        non_executable.touch()
        for binary in (None, self.workspace / "missing", self.workspace, non_executable):
            with self.subTest(binary=binary), self.assertRaises(BenchmarkUnavailable):
                self.executor(binary).start(1, 1, 2)

    def test_paced_batches_acknowledgements_and_restart(self):
        binary = self.engine("ok")
        benchmark = self.executor(str(binary))
        benchmark_root = self.workspace / "benchmark-disk"
        benchmark_root.mkdir()
        timestamp_ms = 1_700_000_000_000
        with patch.dict(os.environ, {"TMPDIR": str(benchmark_root)}), patch("live_benchmark._BATCH_SIZE", 2), patch(
            "live_benchmark.time.time_ns", return_value=timestamp_ms * 1000000
        ):
            starting = benchmark.start(3, 1, 2)
            self.assertEqual(starting["state"], "starting")
            self.assertEqual(starting["acknowledged_requests"], 0)
            self.assertIsNone(starting["p95_ack_ms"])
            result = self.finished(benchmark)

        self.assertEqual(result["state"], "completed", result)
        self.assertEqual(result["run_id"], starting["run_id"])
        self.assertEqual(result["sent_requests"], 4)
        self.assertEqual(result["sent_samples"], 6)
        self.assertEqual(result["acknowledged_requests"], 4)
        self.assertEqual(result["acknowledged_samples"], 6)
        self.assertEqual(result["failed_requests"], 0)
        self.assertGreaterEqual(result["elapsed_seconds"], 2)
        self.assertAlmostEqual(result["samples_per_second"], 6 / result["elapsed_seconds"])
        self.assertGreater(result["p95_ack_ms"], 0)
        self.assertEqual(benchmark.status(), result)
        events = self.events(binary)
        expected_payloads = [
            remote_write([
                {
                    "labels": {"__name__": "hourwing_benchmark_sample", "series": f"s{index:05d}"},
                    "value_bits": "3ff0000000000000",
                    "timestamp_ms": timestamp_ms + tick,
                }
                for index in indices
            ]).hex()
            for tick in (0, 1)
            for indices in ((0, 1), (2,))
        ]
        self.assertEqual([event["payload"] for event in events[1:]], expected_payloads)
        self.assertEqual(Path(events[0]["data_dir"]).parent.parent, benchmark_root)
        self.assert_cleaned(events[0])
        self.assertEqual(list(benchmark_root.iterdir()), [])

        restarted = benchmark.start(1, 2, 2)
        self.assertNotEqual(restarted["run_id"], result["run_id"])
        result = self.finished(benchmark)
        self.assertEqual(result["state"], "completed", result)
        self.assertEqual(result["acknowledged_samples"], 1)
        second_start = self.events(binary)[len(events)]
        self.assertNotEqual(events[0]["data_dir"], second_start["data_dir"])
        self.assert_cleaned(second_start)

    def test_configured_tmpdir_does_not_fall_back(self):
        binary = self.engine("ok")
        benchmark = self.executor(binary)
        with patch.dict(os.environ, {"TMPDIR": str(self.workspace / "missing")}, clear=False):
            benchmark.start(1, 1, 2)
            result = self.finished(benchmark)
        self.assertEqual(result["state"], "failed")
        self.assertIn("FileNotFoundError", result["error"])
        self.assertEqual(self.events(binary), [])

    def test_only_http_204_increments_acknowledgements(self):
        binary = self.engine("reject")
        benchmark = self.executor(binary)
        with patch("live_benchmark._BATCH_SIZE", 2):
            benchmark.start(3, 1, 2)
            result = self.finished(benchmark)
        self.assertEqual(result["state"], "failed")
        self.assertIn("HTTP 302", result["error"])
        self.assertEqual(result["sent_requests"], 2)
        self.assertEqual(result["sent_samples"], 3)
        self.assertEqual(result["acknowledged_requests"], 1)
        self.assertEqual(result["acknowledged_samples"], 2)
        self.assertEqual(result["failed_requests"], 1)
        events = self.events(binary)
        self.assertEqual(len(events), 3)
        self.assert_cleaned(events[0])

    def test_slow_ack_skips_a_missed_tick(self):
        binary = self.engine("slow-first")
        benchmark = self.executor(binary)
        with patch("live_benchmark._REQUEST_TIMEOUT", 2):
            benchmark.start(1, 1, 3)
            result = self.finished(benchmark)
        self.assertEqual(result["state"], "completed", result)
        self.assertEqual(result["acknowledged_samples"], 2)
        self.assertGreaterEqual(result["p95_ack_ms"], 1200)
        started, first, second = self.events(binary)
        self.assertGreater(second["received_at"] - first["received_at"], 1.75)
        self.assert_cleaned(started)

    def test_close_stops_active_writes_and_removes_data(self):
        binary = self.engine("ok")
        benchmark = self.executor(binary)
        benchmark.start(1, 30, 30)
        self.wait_for(lambda: benchmark.status()["acknowledged_requests"] == 1)
        benchmark.close()
        result = benchmark.status()
        self.assertEqual(result["state"], "closed")
        self.assertEqual(result["acknowledged_samples"], 1)
        started, _ = self.events(binary)
        self.assert_cleaned(started)

    def test_tracing_port_announcement(self):
        benchmark = self.executor(self.engine("tracing"))
        benchmark.start(1, 1, 2)
        result = self.finished(benchmark)
        self.assertEqual(result["state"], "completed", result.get("error"))

    def test_startup_failures_leave_no_process_or_data(self):
        for mode, error in (("exit", "status 7"), ("bad-port", "invalid loopback port"),
                            ("bad-addr", "invalid loopback port"), ("no-port", "startup timeout")):
            with self.subTest(mode=mode):
                binary = self.engine(mode)
                benchmark = self.executor(binary)
                benchmark.start(1, 1, 2)
                result = self.finished(benchmark)
                self.assertEqual(result["state"], "failed")
                self.assertIn(error, result["error"])
                self.assertEqual(result["acknowledged_samples"], 0)
                self.assertEqual(result["failed_requests"], 0)
                self.assert_cleaned(self.events(binary)[0])

    def test_write_transport_failures_leave_no_process_or_data(self):
        for mode in ("exit-after-write", "stall"):
            with self.subTest(mode=mode):
                binary = self.engine(mode)
                benchmark = self.executor(binary)
                benchmark.start(1, 1, 2)
                result = self.finished(benchmark)
                self.assertEqual(result["state"], "failed")
                self.assertIn("Benchmark write failed", result["error"])
                self.assertEqual(result["sent_requests"], 1)
                self.assertEqual(result["acknowledged_requests"], 0)
                self.assertEqual(result["failed_requests"], 1)
                self.assertIsNone(result["p95_ack_ms"])
                self.assert_cleaned(self.events(binary)[0])

    def test_concurrent_executors_share_slot_until_close_cleans_up(self):
        binary = self.engine("ignore-term")
        first = self.executor(binary)
        second = self.executor(binary)
        barrier = threading.Barrier(2)

        def race(benchmark):
            barrier.wait(timeout=4)
            try:
                benchmark.start(1, 1, 2)
            except BenchmarkBusy:
                return None
            return benchmark

        with ThreadPoolExecutor(max_workers=2) as pool:
            attempts = [pool.submit(race, benchmark) for benchmark in (first, second)]
            winners = [result for attempt in attempts if (result := attempt.result()) is not None]
        self.assertEqual(len(winners), 1)
        winner = winners[0]
        loser = second if winner is first else first
        event = self.wait_for(lambda: self.events(binary))[0]
        with self.assertRaises(BenchmarkBusy):
            winner.start(1, 1, 2)
        winner.close()
        winner.close()
        self.assertEqual(winner.status()["state"], "closed")
        self.assert_cleaned(event)
        with self.assertRaises(BenchmarkUnavailable):
            winner.start(1, 1, 2)
        self.assertEqual(loser.start(1, 1, 2)["state"], "starting")
        loser.close()


class BenchmarkAccountingTest(unittest.TestCase):
    def test_default_plan_and_bounded_ledger(self):
        run = _Run(100_000, 15, 3600, "service", 4, 1, 1000)
        snapshot = run.snapshot()
        self.assertEqual(snapshot["planned_samples"], 24_000_000)
        self.assertEqual(snapshot["planned_requests"], 24_000)
        self.assertEqual(snapshot["missing_samples"], snapshot["planned_samples"])
        self.assertEqual(snapshot["settled_missing_samples"], 0)
        self.assertIsNone(snapshot["p99_ack_ms"])

        largest = _Run(100_000, 15, 21_600, "service", 16, 8, 20)
        ledger = AckLedger(largest.ticks, largest.batches)
        self.assertLess(len(ledger._bits), 1_000_000)
        ledger.settle(1, batch=0, points=20)
        ledger.settle(1, largest.batches - 1)
        self.assertEqual(ledger.frontier, -1)
        ledger.settle(0, batch=1, points=20)
        ledger.settle(0, largest.batches - 1)
        self.assertEqual(ledger.frontier, 1)
        self.assertTrue(ledger.acknowledged(0, 1))
        self.assertTrue(ledger.acknowledged(1, 0))
        self.assertFalse(ledger.acknowledged(0, 0))
        self.assertEqual(ledger.points[:2], [20, 20])

    def test_series_identity_and_histogram_shape(self):
        workload = ServiceWorkload(83, 15, 20, 1_700_000_000_123)
        self.assertEqual([workload.count(batch, batch + 1) for batch in range(5)], [20, 20, 20, 20, 3])
        self.assertEqual(workload.timestamp(2) - workload.timestamp(1), 15_000)
        keys = {tuple(sorted(labels(index).items())) for index in range(320)}
        self.assertEqual(len(keys), 320)
        self.assertGreater(len({labels(index)["service"] for index in range(320)}), 4)
        self.assertGreater(len({labels(index)["cluster"] for index in range(320)}), 2)
        bucket_indices = [index for index in range(16) if labels(index)["__name__"] == BUCKET]
        self.assertEqual(len(bucket_indices), 11)
        for tick in (0, 1, 12, 1440):
            counters = [sample_value(index, tick) for index in bucket_indices]
            self.assertEqual(counters, sorted(counters))
            self.assertEqual(counters[-1], sample_value(13, tick))
        for index in [0, *bucket_indices, 13, 14, 15]:
            values = [sample_value(index, tick) for tick in range(30)]
            self.assertEqual(values, sorted(values))
            self.assertGreater(values[-1], values[0])
        self.assertNotEqual(sample_value(1, 0), sample_value(1, 1))
        self.assertEqual(workload.batch(4, 2), workload.batch(4, 2))
        self.assertNotEqual(workload.batch(4, 2)[0], workload.batch(4, 3)[0])

    def test_query_oracle_flags_wrong_exact_values(self):
        workload = ServiceWorkload(3, 1, 1000, 1_700_000_000_123)
        ledger = AckLedger(2, 1)
        ledger.settle(0, batch=0, points=3)
        ledger.settle(1)
        oracle = QueryOracle(workload, ledger)

        class WrongValue:
            @staticmethod
            def range(_expression, start, end, step):
                assert end - start == 3_600_000 and step == 1
                return {
                    "resultType": "matrix",
                    "result": [{"metric": labels(1), "values": [[workload.timestamp(0) / 1000, "7"]]}],
                }, 2.0

        result = oracle.measure(WrongValue(), "instance_range", 1, 0, 0)
        self.assertEqual(result.status, "incorrect")
        self.assertEqual(result.count, 1)
        self.assertEqual(result.elapsed_ms, 2.0)

    def test_full_queues_drop_planned_batches_without_changing_cardinality(self):
        benchmark = LiveBenchmark(None)
        run = _Run(83, 1, 1, "service", 2, 1, 20)
        workload = ServiceWorkload(run.series, run.interval_seconds, run.batch_size, 1_700_000_000_123)
        ledger = AckLedger(run.ticks, run.batches)
        oracle = QueryOracle(workload, ledger)
        queues = [queue.Queue(maxsize=1), queue.Queue(maxsize=1)]
        with patch.object(benchmark, "_wait_until", return_value=True), patch("live_benchmark.time.monotonic", return_value=0):
            benchmark._schedule_batches(None, run, oracle, queues, 0, 1, threading.Event())
        self.assertEqual([pending.get_nowait()[:2] for pending in queues], [(0, 0), (0, 1)])
        self.assertEqual(run.snapshot()["dropped_batches"], 3)
        self.assertEqual(run.snapshot()["settled_missing_samples"], 43)
        self.assertEqual(ledger.frontier, -1)
        for batch in range(2):
            ledger.settle(0, batch=batch, points=20)
        self.assertEqual(ledger.frontier, 0)
        self.assertEqual(ledger.points, [40])

    def test_latency_summary_uses_bounded_storage(self):
        timings = Latencies()
        for sample in range(1, 101):
            timings.add(sample)
        self.assertEqual(timings.quantiles(), (95, 99))
        for sample in range(101, 5001):
            timings.add(sample)
        self.assertEqual(timings.count, 5000)
        self.assertIsNone(timings._exact)
        for actual, exact in zip(timings.quantiles(), (4750, 4950)):
            self.assertGreaterEqual(actual, exact)
            self.assertLessEqual(actual, exact * 1.02)

    def test_sampler_uses_current_engine_counters(self):
        engine = Engine(0)
        with patch.object(engine, "request", return_value=b"hourwing_samples_ingested 34\nhourwing_write_requests 1\n"):
            stats = engine.stats()
        self.assertEqual((stats["acked"], stats["writes"]), (34, 1))

    def test_disk_counts_only_tablet_wal_segments_once(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for number in (1, 2):
                node = root / f"node-{number}"
                node.mkdir()
                (node / "wal-000000000000000a.log").write_bytes(b"wal")
                (node / "wal-debug.log").write_bytes(b"x")
                (node / "catalog-0000000000000001-0000000000000002.hwc").write_bytes(b"index")
                (node / "l0-0000000000000001.part").write_bytes(b"part")
            usage = disk_usage(root)
            self.assertEqual(usage["wal_bytes"], 6)
            self.assertEqual(usage["index_bytes"], 10)
            self.assertEqual(usage["unclassified_part_bytes"], 8)
            self.assertEqual(usage["other_bytes"], 10)
            self.assertEqual(usage["total_bytes"], 26)

    def test_disk_splits_tablet_pages_from_index(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            node = root / "node-1"
            node.mkdir()
            fields = [1, 1, 2, 2, 0, 150, 150, 2, *([1] * 9), 3, 152, 6, 158, 3, *([1] * 9)]
            metadata = struct.pack("<I", 2) + b"".join(map(varint, fields))
            footer = struct.pack("<QII8sII", 161, len(metadata), 0, b"HWTBL0P1", 0, 0)
            (node / "l0-0000000000000001.part").write_bytes(b"x" * 161 + metadata + footer)
            footer = struct.pack("<QII8sII", 13, 4, 0, b"HWPART01", 0, 0)
            (node / "l1-0000000000000002.part").write_bytes(b"x" * 17 + footer)
            usage = disk_usage(root)
            self.assertEqual(usage["data_bytes"], 150 + 6 + 13)
            self.assertEqual(usage["index_bytes"], 5 + 4 + len(metadata) + 64)
            self.assertEqual(usage["other_bytes"], 0)
            self.assertEqual(usage["unclassified_part_bytes"], 0)
            self.assertEqual(usage["total_bytes"], usage["data_bytes"] + usage["index_bytes"])

class EvolutionDataTest(unittest.TestCase):
    def test_latest_run_is_reproducible_and_reconciles(self):
        data = json.loads(Path(__file__).with_name("evolution.json").read_bytes())
        self.assertEqual(data["schema_version"], 2)
        self.assertEqual(data["build"]["profile"], "release")
        self.assertRegex(data["build"]["commit"], "^[a-f0-9]{40}$")
        for key in ("binary_sha256", "probe_sha256"):
            self.assertRegex(data["build"][key], "^[a-f0-9]{64}$")
        self.assertEqual(data["period_s"], data["step_s"])
        self.assertEqual(data["offered_samples_s"], data["series"] / data["period_s"])
        self.assertEqual([stage["nodes"] for stage in data["stages"]], [3, 4, 4, 5, 5, 6, 6])
        self.assertEqual(data["write_errors"], 0)
        self.assertEqual(data["query_errors"], 0)

        def percentiles(samples):
            ordered = sorted(samples)
            return {f"p{pct}_ms": ordered[math.ceil(len(samples) * pct / 100) - 1] for pct in (50, 99)}

        joins = {"read": [], "write": []}
        next_wave = 2
        for index, stage in enumerate(data["stages"]):
            self.assertEqual(stage["first_wave"], next_wave)
            next_wave += stage["waves"]
            self.assertEqual(stage["join_s"] is not None, index % 2 == 1)
            self.assertEqual(len(stage["active_series"]), stage["nodes"])
            self.assertEqual(sum(stage["active_series"]), data["series"])
            self.assertGreater(min(stage["active_series"]), 0)
            self.assertEqual(stage["verified_pairs"], data["tablets"])
            for roles in ("primaries", "secondaries"):
                self.assertEqual(sum(stage[roles]), data["tablets"])
            self.assertEqual(len(stage["lag_ms"]), stage["waves"])
            self.assertEqual(stage["late_waves"], sum(ms > 0 for ms in stage["lag_ms"]))
            self.assertEqual(max(stage["lag_ms"]), stage["max_lag_ms"])
            self.assertEqual(len(stage["read_ms"]), stage["queries"])
            self.assertEqual(len(stage["write_ms"]), stage["write_batches"])
            self.assertEqual(stage["write_batches"] * data["batch"], data["series"] * stage["waves"])
            for kind in joins:
                samples = stage[kind + "_ms"]
                self.assertEqual(stage[kind], percentiles(samples))
                if stage["join_s"] is not None:
                    joins[kind].extend(samples)
        for kind, samples in joins.items():
            self.assertEqual(data["during_joins"][kind], percentiles(samples))
        self.assertEqual(data["within_deadlines"], not any(s["late_waves"] for s in data["stages"]))
        self.assertEqual(data["acknowledged_points"], next_wave * data["series"])
        self.assertEqual(data["verified_points"], data["acknowledged_points"])

    def test_evolution_assets_redirects_and_strict_csp_served(self):
        root = Path(__file__).resolve().parent
        html_bytes = (root / "index.html").read_bytes()
        js_bytes = (root / "evolution.js").read_bytes()
        portal_html_bytes = (root / "portal.html").read_bytes()
        portal_js_bytes = (root / "portal.js").read_bytes()
        portal_css_bytes = (root / "portal.css").read_bytes()
        console_html_bytes = (root / "console.html").read_bytes()
        console_js_bytes = (root / "console.js").read_bytes()
        console_css_bytes = (root / "console.css").read_bytes()
        self.assertNotIn(b"style=", html_bytes)
        self.assertNotIn(b"style=", portal_html_bytes)
        self.assertNotIn(b"style=", console_html_bytes)
        for blob in (
            html_bytes.decode("utf-8"),
            js_bytes.decode("utf-8"),
            portal_html_bytes.decode("utf-8"),
            portal_js_bytes.decode("utf-8"),
            portal_css_bytes.decode("utf-8"),
            console_html_bytes.decode("utf-8"),
            console_js_bytes.decode("utf-8"),
            console_css_bytes.decode("utf-8"),
        ):
            for forbidden in ("时羽", "广州固定"):
                self.assertNotIn(forbidden, blob)
        server = PageServer(("127.0.0.1", 0), Handler, None)
        host = "127.0.0.1:" + str(server.server_port)
        server.hosts = {host}
        server.assets = {
            "/": (html_bytes, "text/html; charset=utf-8"),
            "/evolution.js": (js_bytes, "text/javascript; charset=utf-8"),
            "/api/evolution": ((root / "evolution.json").read_bytes(), "application/json; charset=utf-8"),
        }
        worker = threading.Thread(target=server.serve_forever)
        worker.start()
        self.addCleanup(server.server_close)
        self.addCleanup(worker.join)
        self.addCleanup(server.shutdown)
        self.addCleanup(server.benchmark.close)

        for path, expected_file in (
            ("/", "index.html"),
            ("/evolution.js", "evolution.js"),
            ("/api/evolution", "evolution.json"),
        ):
            conn = http.client.HTTPConnection(host, timeout=2)
            try:
                conn.request("GET", path)
                with conn.getresponse() as resp:
                    self.assertEqual(resp.status, 200, path)
                    self.assertIn("script-src 'self'", resp.getheader("Content-Security-Policy", ""))
                    self.assertEqual(resp.read(), (root / expected_file).read_bytes())
            finally:
                conn.close()

        for old_path in ("/report-2026-11-24.html", "/evolution.html"):
            conn = http.client.HTTPConnection(host, timeout=2)
            try:
                conn.request("GET", old_path)
                with conn.getresponse() as resp:
                    self.assertEqual(resp.status, 302, old_path)
                    self.assertEqual(resp.getheader("Location"), "/")
            finally:
                conn.close()


@unittest.skipUnless(os.environ.get("HOURWING_TEST_ENGINE"), "Set HOURWING_TEST_ENGINE to a native-query binary")
class NativeBenchmarkTest(unittest.TestCase):
    def test_local_launcher_seeds_current_engine(self):
        with socket.socket() as page, socket.socket() as database:
            page.bind(("127.0.0.1", 0))
            database.bind(("127.0.0.1", 0))
            port = page.getsockname()[1]
            engine_port = database.getsockname()[1]
        with tempfile.TemporaryDirectory() as folder:
            process = subprocess.Popen([
                sys.executable, "-B", str(Path(__file__).with_name("run_local.py")),
                "--engine-bin", os.environ["HOURWING_TEST_ENGINE"], "--state-dir", folder,
                "--port", str(port), "--engine-port", str(engine_port),
            ], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            try:
                deadline = time.monotonic() + 45
                while time.monotonic() < deadline:
                    if process.poll() is not None:
                        self.fail(process.communicate()[0])
                    try:
                        page_data = Engine(port).request("GET", "/api/run")
                        break
                    except ConnectionRefusedError:
                        time.sleep(0.1)
                else:
                    self.fail("local UI did not start")
                self.assertNotEqual(json.loads(page_data)["state"], "unavailable")
                engine = Engine(engine_port)
                self.assertGreaterEqual(engine.stats()["acked"], 10_060)
                result = engine.request("GET", "/api/v1/query?query=count(hourwing_demo_signal)")
                self.assertEqual(json.loads(result)["data"]["result"][0]["value"][1], "10000")
            finally:
                if process.poll() is None:
                    process.terminate()
                process.communicate(timeout=30)

    def wait_for_completion(self, benchmark):
        deadline = time.monotonic() + 12
        while time.monotonic() < deadline:
            result = benchmark.status()
            if result["state"] in ("completed", "failed"):
                return result
            time.sleep(0.03)
        self.fail("Native benchmark did not finish")

    def test_http_service_three_series_and_legacy_wire_contract(self):
        server = PageServer(("127.0.0.1", 0), Handler, os.environ["HOURWING_TEST_ENGINE"])
        host = "127.0.0.1:" + str(server.server_port)
        server.hosts, server.assets = {host}, {}
        worker = threading.Thread(target=server.serve_forever)
        worker.start()
        self.addCleanup(server.server_close)
        self.addCleanup(worker.join)
        self.addCleanup(server.shutdown)
        self.addCleanup(server.benchmark.close)

        def request(method, path="/api/run", body=None):
            conn = http.client.HTTPConnection(host, timeout=2)
            try:
                conn.request(method, path, body=json.dumps(body) if body is not None else None, headers={
                    "Origin": "http://" + host, "Content-Type": "application/json",
                })
                with conn.getresponse() as response:
                    return response.status, json.load(response)
            finally:
                conn.close()

        self.assertEqual(request("POST", body={"target": "localhost"})[0], 400)
        self.assertEqual(request("POST", body={"query_concurrency": None})[0], 400)
        self.assertEqual(request("POST", body={"query_concurrency": 9})[0], 400)
        self.assertEqual(request("POST", body={"batch_size": 19})[0], 400)
        old = {"series": 3, "interval_seconds": 1, "duration_seconds": 3}
        code, starting = request("POST", body={**old, "profile": "service"})
        self.assertEqual(code, 202)
        self.assertEqual(starting["state"], "starting")
        self.assertEqual((starting["write_concurrency"], starting["query_concurrency"]), (4, 1))
        code, busy = request("POST", body=old)
        self.assertEqual((code, busy["run_id"]), (409, starting["run_id"]))
        path = "/api/run?run_id=" + starting["run_id"]
        self.assertEqual(request("GET", path)[1]["run_id"], starting["run_id"])
        self.assertEqual(request("GET", "/api/run?run_id=invalid")[0], 400)

        result = self.wait_for_completion(server.benchmark)
        self.assertEqual(result["state"], "completed", result)
        self.assertEqual(result["planned_samples"], 9)
        self.assertEqual(result["sent_samples"], 9)
        self.assertEqual(result["acknowledged_samples"], 9)
        self.assertEqual(result["history_coverage_seconds"], 2)
        self.assertEqual(result["missing_samples"], 0)
        self.assertEqual(result["failed_queries"], 0, result)
        self.assertEqual(result["incorrect_queries"], 0, result)
        self.assertEqual(result["queries"]["instance_range"]["last_result_count"], 3)
        self.assertEqual(result["queries"]["service_rate"]["last_result_count"], 2)
        for kind in QUERY_KINDS:
            query = result["queries"][kind]
            self.assertEqual(query["last_status"], "correct", query)
            self.assertEqual(query["last_window_end_ms"] - query["last_window_start_ms"], 3_600_000)
        verification = result["restart_verification"]
        self.assertEqual((verification["status"], verification["expected"], verification["checked"]), ("passed", 9, 9))
        self.assertEqual((verification["missing"], verification["incorrect"]), (0, 0))
        self.assertTrue(all(row["expected"] == row["actual"] for row in verification["examples"]))
        for scope in ("engine", "load_generator"):
            samples = result["resources"][scope]
            self.assertGreaterEqual(samples["samples"], 2, samples)
            self.assertGreater(samples["rss_bytes"], 0)
            self.assertGreaterEqual(samples["cpu_seconds"], 0)
        for stage in ("disk_runtime", "disk_after_restart"):
            self.assertGreater(result["resources"][stage]["wal_bytes"], 0)

        code, legacy = request("POST", body=old)
        self.assertEqual((code, legacy["profile"]), (202, "legacy"))
        self.assertEqual(request("GET", path)[0], 404)
        self.assertEqual(legacy["restart_verification"]["status"], "not_applicable")
        result = self.wait_for_completion(server.benchmark)
        self.assertEqual(result["state"], "completed", result)
        self.assertEqual(result["acknowledged_samples"], 9)

    def test_visitor_small_sample_receipt(self):
        benchmark = LiveBenchmark(os.environ["HOURWING_TEST_ENGINE"])
        self.addCleanup(benchmark.close)
        receipt = benchmark.start(3, 1, 5, profile="service", write_concurrency=1, query_concurrency=1)
        result = self.wait_for_completion(benchmark)
        self.assertEqual(result["run_id"], receipt["run_id"])
        self.assertEqual(result["state"], "completed", result["error"])
        for field in ("planned_samples", "sent_samples", "acknowledged_samples"):
            self.assertEqual(result[field], 15)
        self.assertGreater(result["query_requests"], 0)
        self.assertEqual(result["failed_queries"], 0)
        self.assertEqual(result["incorrect_queries"], 0)
        self.assertEqual(result["restart_verification"]["status"], "passed")

    def test_concurrent_batches_share_cardinality_and_can_disable_queries(self):
        benchmark = LiveBenchmark(os.environ["HOURWING_TEST_ENGINE"])
        self.addCleanup(benchmark.close)
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ, {"TMPDIR": directory}):
            benchmark.start(83, 1, 3, profile="service", write_concurrency=4, query_concurrency=0, batch_size=20)
            result = self.wait_for_completion(benchmark)
            self.assertEqual(list(Path(directory).iterdir()), [])
        self.assertEqual(result["state"], "completed", result)
        self.assertEqual(result["planned_requests"], 15)
        self.assertEqual(result["sent_requests"], 15)
        self.assertEqual(result["acknowledged_requests"], 15)
        self.assertEqual(result["settled_samples"], 249)
        self.assertEqual(result["acknowledged_samples"], 249)
        self.assertEqual(result["settled_missing_samples"], 0)
        self.assertEqual(result["query_requests"], 0)
        self.assertIsNone(result["p95_query_ms"])
        self.assertEqual(result["restart_verification"]["status"], "passed")

    def test_close_reclaims_the_private_database_during_service_workload(self):
        benchmark = LiveBenchmark(os.environ["HOURWING_TEST_ENGINE"])
        self.addCleanup(benchmark.close)
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ, {"TMPDIR": directory}):
            benchmark.start(3, 15, 30, profile="service")
            deadline = time.monotonic() + 5
            while not benchmark.status()["acknowledged_samples"] and time.monotonic() < deadline:
                time.sleep(0.03)
            self.assertEqual(benchmark.status()["acknowledged_samples"], 3)
            benchmark.close()
            self.assertEqual(list(Path(directory).iterdir()), [])
        self.assertEqual(benchmark.status()["state"], "closed")


class PortalAndDeployHardeningTests(unittest.TestCase):
    def test_wordmarks_favicon_and_social_card_share_the_header_symbol(self):
        from xml.etree import ElementTree

        root = Path(__file__).resolve().parent
        brand = root / "brand"

        def paths(filename):
            svg = ElementTree.parse(brand / filename)
            return [node.attrib["d"] for node in svg.iter("{http://www.w3.org/2000/svg}path")]

        symbol = paths("hourwing-mark-light.svg")
        self.assertTrue(symbol)
        for filename in ("hourwing-mark.svg", "hourwing-wordmark-light.svg", "hourwing-wordmark-dark.svg",
                         "favicon.svg", "hourwing-og.svg"):
            with self.subTest(filename=filename):
                self.assertEqual(paths(filename)[:len(symbol)], symbol)
        for page in ("portal.html", "index.html", "console.html"):
            self.assertIn('src="/brand/hourwing-mark-light.svg"', (root / page).read_text())
        icon = (brand / "favicon.ico").read_bytes()
        reserved, kind, count = struct.unpack_from("<HHH", icon)
        self.assertEqual((reserved, kind), (0, 1))
        sizes = {struct.unpack_from("BB", icon, 6 + 16 * index) for index in range(count)}
        self.assertTrue({(16, 16), (32, 32)} <= sizes)

    def test_nginx_template_blocks_public_post_bench_run_and_allows_preview(self):
        import subprocess

        repo_root = Path(__file__).resolve().parent
        publish = repo_root / "deploy" / "publish-http.sh"
        preview = subprocess.run(
            ["bash", str(publish), "render-preview"],
            check=True,
            capture_output=True,
            text=True,
        ).stdout
        self.assertIn("listen 127.0.0.1:18080;", preview)
        self.assertIn("location = /bench/api/run {\n        if ($request_method !~ ^(GET|POST)$) { return 405; }", preview)
        self.assertIn('"http://127.0.0.1:18080" "http://127.0.0.1:18083";', preview)

        rendered_public = subprocess.run(
            ["bash", "-c", 'source "$1"; shift; render "$@"', "test", publish,
             "public", "10.0.0.2", "192.0.2.1", "80", "18382", "http://192.0.2.1", "/opt/hw/ui", "/opt/hw/rep"],
            check=True,
            capture_output=True,
            text=True,
        ).stdout
        self.assertIn("location = /bench/api/run {\n        if ($request_method !~ ^(GET)$) { return 405; }", rendered_public)
        self.assertNotIn("if ($request_method !~ ^(GET|POST)$) { return 405; }\n        if ($http_transfer_encoding", rendered_public)
        self.assertIn('"192.0.2.1:443" 1;', rendered_public)

    def test_standalone_site_keeps_report_and_console_local(self):
        from serve_console import ConsoleServer
        server = ConsoleServer(("127.0.0.1", 0), ("127.0.0.1", 1))
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)
        root = Path(__file__).resolve().parent
        for path, filename in (("/", "portal.html"), ("/bench/", "index.html"),
                               ("/console/", "console.html"), ("/bench/api/evolution", "evolution.json"),
                               ("/brand/hourwing-mark-light.svg", "brand/hourwing-mark-light.svg"),
                               ("/brand/favicon.svg", "brand/favicon.svg"),
                               ("/portal.js", "portal.js"), ("/bench/live.css", "live.css"),
                               ("/bench/evolution.js", "evolution.js"), ("/console/console.css", "console.css")):
            with self.subTest(path=path):
                conn = http.client.HTTPConnection(*server.server_address, timeout=3)
                try:
                    conn.request("GET", path)
                    response = conn.getresponse()
                    self.assertEqual(response.status, 200)
                    self.assertIn("script-src 'self'", response.headers["Content-Security-Policy"])
                    expected = (root / filename).read_bytes()
                    self.assertEqual(response.read(), expected.replace(b"<body>", b"<body data-standalone>", 1))
                finally:
                    conn.close()

    def test_portal_keeps_historical_comparisons_out_of_the_expansion_report(self):
        root = Path(__file__).resolve().parent
        for filename in ("portal.html", "portal.js", "index.html", "evolution.js"):
            text = (root / filename).read_text(encoding="utf-8")
            for stale in ("/g7/", "nav_monitor", "429.7k/s", "55.08 ms"):
                self.assertNotIn(stale, text)
            if filename == "portal.html":
                before, marker, rest = text.partition('id="victoriametrics"')
                comparison, end, after = rest.partition("</section>")
                self.assertTrue(marker and end)
                for evidence in ("Historical benchmarks", "VictoriaMetrics", "cfe1161",
                                 "010184a1", "0.346×", "1.104×", "v1.158.0", "529,467", "429,733",
                                 "504,267", "574,667", "2026-12-13-product-path-disk-bytes.md",
                                 "2026-12-08-m1-g7-v8-compaction-throughput-and-cvm-readiness.md"):
                    self.assertIn(evidence, comparison)
                self.assertNotIn('id="results"', comparison)
                self.assertNotIn("/bench/api/evolution", comparison)
                lead, marker, rest = before.partition('id="history"')
                history, end, tail = rest.partition("</section>")
                self.assertTrue(marker and end)
                for evidence in ("VictoriaMetrics", "8d8dd6b8", "v1.158.0", "200,000",
                                 "2 million", "storage-process RSS", "both logs to sync"):
                    self.assertIn(evidence, history)
                self.assertNotIn("/bench/api/evolution", history)
                self.assertEqual(before.count("2026-12-18-w1-churn-baseline.md#"), 3)
                rate_part, marker, rest = tail.partition('id="alerting"')
                alerting, end, post_alert = rest.partition("</section>")
                self.assertTrue(marker and end)
                for evidence in ("VictoriaMetrics", "72bd7033", "v1.158.0", "3.37",
                                 "3,921.85", "99.07%", "2026-12-20-w3-churn-alerts.md",
                                 "syncs both WALs", "/internal/force_flush"):
                    self.assertIn(evidence, alerting)
                self.assertNotIn("/bench/api/evolution", alerting)
                text = lead + rate_part + post_alert + after
            for stale in ("VictoriaMetrics", "529,467", "429,733"):
                self.assertNotIn(stale, text)
        portal = (root / "portal.html").read_text(encoding="utf-8")
        self.assertIn('href="/console/#query"', portal)
        self.assertIn('href="/bench/api/evolution"', portal)
        self.assertIn('id="results" hidden', portal)
        self.assertIn('data-command="launch"', portal)
        self.assertNotIn("docker compose stop -t 0", portal)


if __name__ == "__main__":
    unittest.main()

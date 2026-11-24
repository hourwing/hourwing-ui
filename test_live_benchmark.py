# SPDX-License-Identifier: Apache-2.0
import json
import os
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from live_benchmark import BenchmarkBusy, BenchmarkUnavailable, LiveBenchmark
from remote_write import remote_write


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
assert sys.argv[1:4] == ["--listen", "127.0.0.1:0", "--data-dir"]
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
if mode in ("ignore-term", "bad-port", "no-port"):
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
    print(f"hourwing: listening on 127.0.0.1:{server.server_port}", file=sys.stderr, flush=True)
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

    def test_startup_failures_leave_no_process_or_data(self):
        for mode, error in (("exit", "status 7"), ("bad-port", "invalid loopback port"), ("no-port", "startup timeout")):
            with self.subTest(mode=mode), patch("live_benchmark._STARTUP_TIMEOUT", 1):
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


if __name__ == "__main__":
    unittest.main()

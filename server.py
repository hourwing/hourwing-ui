#!/usr/bin/env python3
"""Serve the benchmark page and feed demo samples to the Hourwing engine."""
import argparse
import http.client
import ipaddress
import json
import math
import os
import re
import signal
import struct
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from live_benchmark import BenchmarkBusy, BenchmarkUnavailable, LiveBenchmark
from remote_write import WRITE_HEADERS, remote_write

HERE = Path(__file__).resolve().parent
METRICS = {
    "demo": ("hourwing_demo_signal", "simulated"),
    "host": ("hourwing_host_load1", "measured"),
    "probe": ("hourwing_probe_value", "visitor"),
}
METRIC_HELP = (
    (METRICS["demo"][0], "Synthetic Hourwing Live demo signal. Series s0000 is sampled every 15 seconds."),
    (METRICS["host"][0], "Measured one-minute load average of the Hourwing Live host."),
    (METRICS["probe"][0], "Historical values submitted through the former Hourwing Live write and readback demo."),
)
MAX_SERIES = 10_000
BENCHMARK_PARAMETERS = {
    "profile", "series", "interval_seconds", "duration_seconds", "write_concurrency", "query_concurrency", "batch_size",
}


def milliseconds():
    return time.time_ns() // 1_000_000


class Engine:
    def __init__(self, port):
        self.port = port

    def request(self, method, path, body=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            conn.request(method, path, body=body, headers=headers or {})
            response = conn.getresponse()
            data = response.read(2_000_001)
            if not 200 <= response.status < 300 or len(data) > 2_000_000:
                raise OSError(f"engine response {response.status}")
            return data
        finally:
            conn.close()

    def write(self, observations, *, gauge_metadata=()):
        rows = []
        for kind, instance, stamp, value in observations:
            name, source = METRICS[kind]
            rows.append({"labels": {"__name__": name, "instance": instance, "source": source},
                         "timestamp_ms": stamp, "value_bits": struct.pack(">d", value).hex()})
        self.request("POST", "/api/v1/write", remote_write(rows, gauge_metadata=gauge_metadata), WRITE_HEADERS)

    def stats(self):
        text = self.request("GET", "/metrics").decode()
        legacy_names = {"cdb_series": "series", "cdb_acked_samples_total": "acked",
                        "cdb_disk_bytes": "disk_bytes", "cdb_disk_samples": "disk_samples"}
        result = {}
        for line in text.splitlines():
            fields = line.split()
            if len(fields) == 2 and fields[0] in legacy_names:
                result[legacy_names[fields[0]]] = int(fields[1])
        if set(result) == set(legacy_names.values()):
            result["timestamp"] = milliseconds()
            return result
        cluster_names = {"hourwing_samples_ingested": "acked", "hourwing_write_requests": "writes"}
        cluster_result = {}
        for line in text.splitlines():
            fields = line.split()
            if len(fields) == 2 and fields[0] in cluster_names:
                cluster_result[cluster_names[fields[0]]] = int(fields[1])
        if set(cluster_result) == set(cluster_names.values()):
            cluster_result["timestamp"] = milliseconds()
            return cluster_result
        raise OSError("missing engine metrics")


def signal_value(stamp, index=0):
    return round(50 + 18 * math.sin(stamp / 73000 + index * .07) + 8 * math.sin(stamp / 29000), 3)


def seed(engine):
    # Preload discovery examples and a short PromQL history for the demo.
    stamp = milliseconds() - 15_000
    for base in range(0, MAX_SERIES, 250):
        rows = [("demo", f"s{i:04}", stamp, signal_value(stamp, i))
                for i in range(base, min(base + 250, MAX_SERIES))]
        engine.write(rows)
    engine.write([("demo", "s0000", t, signal_value(t))
                  for t in range(stamp - 900_000, stamp, 15_000)])


def sample(engine, stopped):
    while not stopped.is_set():
        stamp = milliseconds()
        try:
            engine.write(
                [("host", "observer", stamp, os.getloadavg()[0]), ("demo", "s0000", stamp, signal_value(stamp))],
                gauge_metadata=METRIC_HELP,
            )
        except (OSError, http.client.HTTPException) as exc:
            print(f"sample delayed: {type(exc).__name__}", file=sys.stderr, flush=True)
        stopped.wait(15)


class PageServer(ThreadingHTTPServer):
    def __init__(self, address, handler, benchmark_engine):
        super().__init__(address, handler)
        self.benchmark = LiveBenchmark(benchmark_engine)
        self.benchmark_configured = benchmark_engine is not None
        self.slots = threading.BoundedSemaphore(24)

    def process_request(self, request, client_address):
        request.settimeout(8)
        self.slots.acquire()
        try:
            super().process_request(request, client_address)
        except Exception:
            self.slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()


class Handler(BaseHTTPRequestHandler):
    server_version = "Hourwing"
    sys_version = ""

    def send_data(self, status, content, mime="application/json; charset=utf-8"):
        if not isinstance(content, bytes):
            content = json.dumps(content, ensure_ascii=False, allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
        self.end_headers()
        self.wfile.write(content)

    def allowed_host(self):
        host = self.headers.get("Host", "")
        return host in self.server.hosts

    def do_GET(self):
        if not self.allowed_host():
            return self.send_data(403, {"error": "Host header mismatch"})
        url = urlsplit(self.path)
        path = url.path
        if path in ("/report-2026-11-24.html", "/evolution.html"):
            self.send_response(302)
            self.send_header("Location", "/")
            self.send_header("Content-Length", "0")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            return
        if path in self.server.assets:
            content, mime = self.server.assets[path]
            return self.send_data(200, content, mime)
        if path == "/api/run":
            run_ids = parse_qs(url.query, keep_blank_values=True).get("run_id")
            if run_ids is not None and (len(run_ids) != 1 or not re.fullmatch(r"[0-9a-f]{32}", run_ids[0])):
                return self.send_data(400, {"error": "Invalid benchmark run ID"})
            if not self.server.benchmark_configured:
                return self.send_data(200, {"state": "unavailable", "run_id": None, "error": "Live benchmark engine is not configured"})
            snapshot = self.server.benchmark.status()
            if run_ids is not None and run_ids[0] != snapshot["run_id"]:
                return self.send_data(404, {"error": "Benchmark run record is no longer available"})
            return self.send_data(200, snapshot)
        self.send_data(404, {"error": "Not found"})

    def do_POST(self):
        if urlsplit(self.path).path != "/api/run":
            return self.send_data(404, {"error": "Not found"})
        host = self.headers.get("Host", "")
        origin = self.headers.get("Origin")
        if not self.allowed_host() or origin not in ("https://" + host, "http://" + host):
            return self.send_data(403, {"error": "Invalid request origin"})
        if self.headers.get_content_type() != "application/json" or self.headers.get("Transfer-Encoding"):
            return self.send_data(415, {"error": "JSON benchmark parameters required"})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 256:
                return self.send_data(413, {"error": "Request payload too large"})
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict) or data.keys() - BENCHMARK_PARAMETERS or any(value is None for value in data.values()):
                raise ValueError("Invalid benchmark parameters")
            snapshot = self.server.benchmark.start(**data)
        except BenchmarkBusy:
            return self.send_data(409, {"error": "A benchmark run is already in progress", "run_id": self.server.benchmark.status()["run_id"]})
        except BenchmarkUnavailable:
            return self.send_data(503, {"error": "Live benchmark service is temporarily unavailable"})
        except ValueError:
            return self.send_data(400, {"error": "Invalid benchmark parameters: check series, interval, duration, concurrency, and batch size"})
        self.send_data(202, snapshot)

    def log_message(self, fmt, *args):
        if len(args) >= 2 and str(args[1]).startswith("5"):
            super().log_message(fmt, *args)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--engine-port", type=int, default=19381)
    parser.add_argument("--port", type=int, default=18381)
    parser.add_argument("--listen", default="127.0.0.1")
    parser.add_argument("--data-dir", type=Path, required=True, help="dedicated engine data directory")
    parser.add_argument("--benchmark-engine-bin", type=Path, help="engine executable for the temporary benchmark database")
    parser.add_argument("--no-sampling", action="store_true", help="serve the benchmark page without starting demo sampling")
    parser.add_argument("--seed-once", action="store_true", help="write 10,000 synthetic series and exit")
    args = parser.parse_args()
    engine = Engine(args.engine_port)
    if args.seed_once:
        seed(engine)
        print(json.dumps(engine.stats()))
        return
    ip = ipaddress.ip_address(args.listen)
    if ip.version != 4 or not ip.is_private or ip.is_unspecified:
        parser.error("--listen must be a specific private or loopback IPv4 address")
    if not args.data_dir.is_dir():
        parser.error("--data-dir must exist")
    signal.signal(signal.SIGTERM, lambda signum, frame: sys.exit(0))
    with PageServer((args.listen, args.port), Handler, args.benchmark_engine_bin) as server:
        server.timeout = 5
        server.hosts = {f"{args.listen}:{args.port}", f"localhost:{args.port}", "live.hourwing.com"}
        server.assets = {url: ((HERE / name).read_bytes(), mime) for url, name, mime in [
            ("/", "index.html", "text/html; charset=utf-8"),
            ("/evolution.js", "evolution.js", "text/javascript; charset=utf-8"),
            ("/live.css", "live.css", "text/css; charset=utf-8"),
            ("/api/evolution", "evolution.json", "application/json; charset=utf-8"),
        ]}
        stopped = threading.Event()
        worker = threading.Thread(target=sample, args=(engine, stopped), daemon=True)
        if not args.no_sampling:
            worker.start()
        print(f"Hourwing Live listening on {args.listen}:{args.port}", flush=True)
        try:
            server.serve_forever()
        finally:
            stopped.set()
            server.benchmark.close()
            if not args.no_sampling:
                worker.join(6)


if __name__ == "__main__":
    main()

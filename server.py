#!/usr/bin/env python3
"""A small, bounded observation UI for a dedicated Hourwing single-node instance."""
import argparse
import http.client
import ipaddress
import json
import math
import os
import re
import stat
import struct
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit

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
    (METRICS["probe"][0], "Values submitted by visitors through the Hourwing Live write and readback demo."),
)
ALLOWED_WINDOWS = {5, 15, 60}
MAX_SERIES = 10_000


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

    def read(self, kind, instance, start, end):
        if kind not in METRICS:
            raise ValueError("未知指标")
        if kind == "demo" and not re.fullmatch(r"s[0-9]{4}", instance):
            raise ValueError("模拟实例编号格式为 s0000 至 s9999")
        if kind != "demo" and instance != {"host": "observer", "probe": "browser"}[kind]:
            raise ValueError("实例与指标不匹配")
        metric, source = METRICS[kind]
        selector = f'{metric}{{instance="{instance}",source="{source}"}}'
        params = urlencode({"match[]": selector, "start": f"{start / 1000:.3f}", "end": f"{end / 1000:.3f}"})
        raw = self.request("GET", "/api/v1/export?" + params)
        points = []
        for line in raw.splitlines():
            row = json.loads(line)
            if row["metric"] != {"__name__": metric, "source": source, "instance": instance}:
                raise OSError("engine returned other labels")
            if len(row["timestamps"]) != len(row["values"]):
                raise OSError("incomplete series")
            points.extend(zip(row["timestamps"], row["values"]))
        return sorted(points)

    def stats(self):
        text = self.request("GET", "/metrics").decode()
        names = {"cdb_series": "series", "cdb_acked_samples_total": "acked",
                 "cdb_disk_bytes": "disk_bytes", "cdb_disk_samples": "disk_samples"}
        result = {}
        for line in text.splitlines():
            fields = line.split()
            if len(fields) == 2 and fields[0] in names:
                result[names[fields[0]]] = int(fields[1])
        if set(result) != set(names.values()):
            raise OSError("missing engine metrics")
        result["timestamp"] = milliseconds()
        return result


def signal_value(stamp, index=0):
    return round(50 + 18 * math.sin(stamp / 73000 + index * .07) + 8 * math.sin(stamp / 29000), 3)


def seed(engine):
    # A deliberate one-time local load. The simulated window is labelled in the UI.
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
    def __init__(self, address, handler, data_dir):
        super().__init__(address, handler)
        self.data_dir = data_dir
        self.slots = threading.BoundedSemaphore(24)
        self.usage_lock = threading.Lock()
        self.usage_at = float("-inf")
        self.usage_bytes = 0

    def allocated_bytes(self):
        with self.usage_lock:
            if time.monotonic() - self.usage_at >= 10:
                total = 0
                for parent, _, names in os.walk(self.data_dir):
                    for name in names:
                        try:
                            info = (Path(parent) / name).lstat()
                        except FileNotFoundError:
                            continue  # A checkpoint may retire a file during this sample.
                        if stat.S_ISREG(info.st_mode):
                            total += info.st_blocks * 512
                self.usage_bytes = total
                self.usage_at = time.monotonic()
            return self.usage_bytes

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
            return self.send_data(403, {"error": "请求地址不匹配"})
        route = urlsplit(self.path)
        try:
            if route.path in self.server.assets:
                content, mime = self.server.assets[route.path]
                return self.send_data(200, content, mime)
            if route.path == "/api/stats":
                stats = self.server.engine.stats()
                stats["directory_bytes"] = self.server.allocated_bytes()
                return self.send_data(200, stats)
            if route.path == "/api/series":
                params = parse_qs(route.query, max_num_fields=3, strict_parsing=True)
                if set(params) != {"kind", "instance", "minutes"} or any(len(v) != 1 for v in params.values()):
                    raise ValueError("请选择一个指标、一个实例和时间范围")
                minutes = int(params["minutes"][0])
                if minutes not in ALLOWED_WINDOWS:
                    raise ValueError("请选择 5、15 或 60 分钟")
                end = milliseconds()
                points = self.server.engine.read(params["kind"][0], params["instance"][0], end - minutes * 60000, end)
                return self.send_data(200, {"points": points, "start": end - minutes * 60000, "end": end})
            self.send_data(404, {"error": "未找到"})
        except ValueError:
            self.send_data(400, {"error": "指标、实例或时间范围无效"})
        except (OSError, http.client.HTTPException):
            self.send_data(503, {"error": "暂时无法读取单机引擎"})

    def do_POST(self):
        if urlsplit(self.path).path != "/api/sample":
            return self.send_data(404, {"error": "未找到"})
        host = self.headers.get("Host", "")
        origin = self.headers.get("Origin")
        if not self.allowed_host() or (origin and origin not in ("https://" + host, "http://" + host)):
            return self.send_data(403, {"error": "请求来源无效"})
        if self.headers.get_content_type() != "application/json" or self.headers.get("Transfer-Encoding"):
            return self.send_data(415, {"error": "需要 JSON 格式的数值"})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 128:
                return self.send_data(413, {"error": "请求大小超限"})
            data = json.loads(self.rfile.read(length))
            value = data["value"] if isinstance(data, dict) and set(data) == {"value"} else None
            if type(value) not in (int, float) or not math.isfinite(value) or abs(value) > 1e12:
                raise ValueError()
        except (ValueError, OverflowError, TypeError):
            return self.send_data(400, {"error": "请输入绝对值不超过一万亿的有限数值"})
        with self.server.probe_lock:
            now = time.monotonic()
            if now - self.server.last_probe < 2:
                return self.send_data(429, {"error": "请稍候两秒再试"})
            self.server.last_probe = now
        stamp = milliseconds()
        try:
            self.server.engine.write([("probe", "browser", stamp, float(value))])
        except (OSError, http.client.HTTPException):
            return self.send_data(503, {"error": "未能确认写入"})
        try:
            points = self.server.engine.read("probe", "browser", stamp, stamp)
            if points != [(stamp, value)]:
                raise OSError("readback mismatch")
        except (ValueError, OSError, http.client.HTTPException):
            return self.send_data(503, {"error": "引擎已确认写入，逐点读回尚未核实"})
        self.send_data(200, {"timestamp": stamp, "value": points[0][1]})

    def log_message(self, fmt, *args):
        if len(args) >= 2 and str(args[1]).startswith("5"):
            super().log_message(fmt, *args)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--engine-port", type=int, default=19381)
    parser.add_argument("--port", type=int, default=18381)
    parser.add_argument("--listen", default="127.0.0.1")
    parser.add_argument("--data-dir", type=Path, required=True, help="dedicated engine data directory")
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
    with PageServer((args.listen, args.port), Handler, args.data_dir) as server:
        server.timeout = 5
        server.engine = engine
        server.hosts = {f"{args.listen}:{args.port}", f"localhost:{args.port}", "live.hourwing.com"}
        server.probe_lock = threading.Lock()
        server.last_probe = float("-inf")
        server.assets = {url: ((HERE / name).read_bytes(), mime) for url, name, mime in [
            ("/", "index.html", "text/html; charset=utf-8"),
            ("/live.css", "live.css", "text/css; charset=utf-8"),
            ("/live.js", "live.js", "text/javascript; charset=utf-8"),
            ("/api/benchmarks", "benchmarks.json", "application/json; charset=utf-8"),
        ]}
        stopped = threading.Event()
        worker = threading.Thread(target=sample, args=(engine, stopped), daemon=True)
        worker.start()
        print(f"Hourwing Live listening on {args.listen}:{args.port}", flush=True)
        try:
            server.serve_forever()
        finally:
            stopped.set()
            worker.join(6)


if __name__ == "__main__":
    main()

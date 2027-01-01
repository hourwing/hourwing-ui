#!/usr/bin/env python3
"""Zero-dependency local HTTP server for the Hourwing Native Console (/console/).

Serves the portal, measurement report and console from this checkout and proxies read-only GET
status/query endpoints to any running Hourwing node or gateway.

Usage:
    python3 serve_console.py --hourwing-url http://127.0.0.1:9201
"""
import argparse
import http.client
import os
import re
import signal
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent

CSP = (
    "default-src 'self'; script-src 'self'; style-src 'self'; "
    "img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; "
    "base-uri 'none'; form-action 'self'"
)

STATIC_ROUTES = {
    "/sitemap.xml": ("sitemap.xml", "application/xml; charset=utf-8"),
    "/": ("portal.html", "text/html; charset=utf-8"),
    "/portal.js": ("portal.js", "text/javascript; charset=utf-8"),
    "/portal.css": ("portal.css", "text/css; charset=utf-8"),
    "/cluster-comparison.json": ("cluster-comparison.json", "application/json; charset=utf-8"),
    "/cluster-comparison.js": ("cluster-comparison.js", "text/javascript; charset=utf-8"),
    "/cluster-comparison.css": ("cluster-comparison.css", "text/css; charset=utf-8"),
    "/bench/": ("index.html", "text/html; charset=utf-8"),
    "/bench/evolution.js": ("evolution.js", "text/javascript; charset=utf-8"),
    "/bench/live.css": ("live.css", "text/css; charset=utf-8"),
    "/bench/api/evolution": ("evolution.json", "application/json; charset=utf-8"),
    "/console/": ("console.html", "text/html; charset=utf-8"),
    "/console/console.css": ("console.css", "text/css; charset=utf-8"),
    "/console/console.js": ("console.js", "text/javascript; charset=utf-8"),
    "/blog/": ("blog/index.html", "text/html; charset=utf-8"),
    "/blog/zh/": ("blog/zh/index.html", "text/html; charset=utf-8"),
    "/blog/building-hourwing-with-ai/": ("blog/building-hourwing-with-ai/index.html", "text/html; charset=utf-8"),
    "/blog/zh/building-hourwing-with-ai/": ("blog/zh/building-hourwing-with-ai/index.html", "text/html; charset=utf-8"),
    "/blog/churn-memory/": ("blog/churn-memory/index.html", "text/html; charset=utf-8"),
    "/blog/zh/churn-memory/": ("blog/zh/churn-memory/index.html", "text/html; charset=utf-8"),
    "/blog/storage-engines-comparison/": ("blog/storage-engines-comparison/index.html", "text/html; charset=utf-8"),
    "/blog/zh/storage-engines-comparison/": ("blog/zh/storage-engines-comparison/index.html", "text/html; charset=utf-8"),
    "/blog/pod-rollout-new-series/": ("blog/pod-rollout-new-series/index.html", "text/html; charset=utf-8"),
    "/blog/zh/pod-rollout-new-series/": ("blog/zh/pod-rollout-new-series/index.html", "text/html; charset=utf-8"),
    "/blog/when-ai-manages-ai/": ("blog/when-ai-manages-ai/index.html", "text/html; charset=utf-8"),
    "/blog/zh/when-ai-manages-ai/": ("blog/zh/when-ai-manages-ai/index.html", "text/html; charset=utf-8"),
    "/blog/blog.css": ("blog/blog.css", "text/css; charset=utf-8"),
    "/blog/blog.js": ("blog/blog.js", "text/javascript; charset=utf-8"),
    "/roadmap/": ("roadmap/index.html", "text/html; charset=utf-8"),
    "/roadmap/roadmap.css": ("roadmap/roadmap.css", "text/css; charset=utf-8"),
    "/roadmap/roadmap.js": ("roadmap/roadmap.js", "text/javascript; charset=utf-8"),
    "/roadmap/data.json": ("roadmap/data.json", "application/json; charset=utf-8"),
    "/favicon.ico": ("brand/favicon.ico", "image/x-icon"),
    "/LICENSE": ("LICENSE", "text/plain; charset=utf-8"),
}

BRAND_MIME = {
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
}

PROXY_PATH_RE = re.compile(
    r"^/(?:-/ready|api/v1/status/(?:cluster|tsdb|cardinality)|(?:r/[^/]+/)?api/v1/(?:query|status/cardinality))$"
)
BODY_OPEN_RE = re.compile(rb"<body(\s[^>]*)?>", re.IGNORECASE)


class ConsoleServer(ThreadingHTTPServer):
    allow_reuse_address = True

    def __init__(self, address, upstream, bearer_token=None):
        super().__init__(address, ConsoleHandler)
        self.upstream = upstream
        self.bearer_token = bearer_token


class ConsoleHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def _send_bytes(self, status, body, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", CSP)
        self.end_headers()
        self.wfile.write(body)

    def _redirect(self, location, status=302):
        self.send_response(status)
        self.send_header("Location", location)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _proxy_get(self, target_path_with_query):
        scheme, host, port, base_path = self.server.upstream
        conn_cls = http.client.HTTPSConnection if scheme == "https" else http.client.HTTPConnection
        conn = conn_cls(host, port, timeout=10)
        headers = {"Accept": "application/json, text/plain"}
        if self.server.bearer_token:
            headers["Authorization"] = f"Bearer {self.server.bearer_token}"
        try:
            conn.request("GET", base_path + target_path_with_query, headers=headers)
            resp = conn.getresponse()
            body = resp.read(16 * 1024 * 1024)
            content_type = resp.getheader("Content-Type", "application/json; charset=utf-8")
            self._send_bytes(resp.status, body, content_type)
        except OSError as exc:
            msg = f'{{"status":"error","error":"upstream unreachable: {exc}"}}'.encode("utf-8")
            self._send_bytes(502, msg, "application/json; charset=utf-8")
        finally:
            conn.close()

    def do_GET(self):
        parsed = urlsplit(self.path)
        path = parsed.path
        if path in (
            "/console", "/bench", "/roadmap", "/blog", "/blog/zh",
            "/blog/building-hourwing-with-ai", "/blog/zh/building-hourwing-with-ai",
            "/blog/churn-memory", "/blog/zh/churn-memory",
            "/blog/storage-engines-comparison", "/blog/zh/storage-engines-comparison",
            "/blog/pod-rollout-new-series", "/blog/zh/pod-rollout-new-series",
            "/blog/when-ai-manages-ai", "/blog/zh/when-ai-manages-ai",
        ):
            target = f"{path}/?{parsed.query}" if parsed.query else f"{path}/"
            return self._redirect(target, 308)
        if path in STATIC_ROUTES:
            rel, mime = STATIC_ROUTES[path]
            file_path = HERE / rel
            if file_path.is_file():
                payload = file_path.read_bytes()
                if mime.startswith("text/html"):
                    payload = BODY_OPEN_RE.sub(
                        lambda m: m.group(0) if b"data-standalone" in m.group(0).lower()
                        else b"<body data-standalone" + (m.group(1) or b"") + b">",
                        payload,
                        count=1,
                    )
                return self._send_bytes(200, payload, mime)
            return self._send_bytes(404, b"Not found\n", "text/plain; charset=utf-8")
        if path.startswith("/brand/"):
            name = path[len("/brand/"):]
            if "/" not in name and not name.startswith("."):
                file_path = HERE / "brand" / name
                mime = BRAND_MIME.get(file_path.suffix.lower())
                if mime and file_path.is_file():
                    return self._send_bytes(200, file_path.read_bytes(), mime)
            return self._send_bytes(404, b"Not found\n", "text/plain; charset=utf-8")
        if PROXY_PATH_RE.match(path):
            full = f"{path}?{parsed.query}" if parsed.query else path
            return self._proxy_get(full)
        self._send_bytes(404, b"Not found\n", "text/plain; charset=utf-8")

    def log_message(self, fmt, *args):
        if len(args) >= 2 and str(args[1]).startswith(("4", "5")):
            super().log_message(fmt, *args)


def parse_upstream(raw):
    url = urlsplit(raw.rstrip("/"))
    if url.scheme not in ("http", "https") or not url.hostname:
        raise ValueError(f"invalid --hourwing-url: {raw!r} (expected http://host:port)")
    port = url.port or (443 if url.scheme == "https" else 80)
    return url.scheme, url.hostname, port, url.path.rstrip("/")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--hourwing-url",
        default="http://127.0.0.1:9201",
        help="Target Hourwing gateway or node HTTP URL (default: http://127.0.0.1:9201)",
    )
    parser.add_argument("--listen", default="127.0.0.1", help="Local bind address (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=18381, help="Local listen port (default: 18381)")
    parser.add_argument(
        "--bearer-token-file",
        type=Path,
        help="Optional file containing a Bearer token when connecting to a strict-auth Hourwing cluster",
    )
    args = parser.parse_args()
    try:
        upstream = parse_upstream(args.hourwing_url)
    except ValueError as exc:
        parser.error(str(exc))

    token = None
    if args.bearer_token_file:
        token = args.bearer_token_file.read_text(encoding="utf-8").strip()
        if not token:
            parser.error("--bearer-token-file is empty")

    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    with ConsoleServer((args.listen, args.port), upstream, bearer_token=token) as srv:
        print(
            f"Hourwing Native Console listening on http://{args.listen}:{args.port}/console/ "
            f"(upstream: {args.hourwing_url})",
            flush=True,
        )
        try:
            srv.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()

"""Run activate and rollback offline with isolated systemd and Nginx stand-ins."""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile
import threading
import unittest

ROOT = Path(__file__).resolve().parent
OLD = "a" * 40
NEW = "b" * 40
VHOST = "192.0.2.1"
PROXY = "proxy_pass http://127.0.0.1:19090;"
LEGACY = f'server {{ listen 10.0.0.2:80; server_name {VHOST}; location / {{ {PROXY} }} }}\n'


def dropin(release):
    return f'[Service]\nExecStart=\nExecStart=/usr/bin/python3 "{release}/server.py"\n'


class RollbackTest(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.base = Path(work.name).resolve()
        self.old = self.base / "ui-releases" / OLD
        self.new = self.old.parent / NEW
        self.old.mkdir(parents=True)
        self.new.mkdir()
        for name in ("server.py", "index.html", "live.css", "live.js", "benchmarks.json"):
            (self.old / name).write_text("old " + name)
        for name in ("server.py", "portal.html", "portal.js", "portal.css",
                     "cluster-comparison.json", "cluster-comparison.js", "cluster-comparison.css",
                     "index.html", "evolution.js", "evolution.json", "live.css",
                     "console.html", "console.css", "console.js"):
            (self.new / name).write_text("new " + name)
        shutil.copytree(ROOT / "deploy/prometheus-ui", self.new / "prometheus-ui")
        (self.base / "live.conf").write_text(LEGACY)
        (self.base / "workers.conf").write_text(LEGACY)
        self.dropin = self.base / "ui.conf"
        self.dropin.write_text(dropin(self.old))
        (self.base / "process").write_text(str(self.old))
        self.current = self.base / "ui-current"
        self.current.symlink_to(self.old)
        self.previous = self.base / "previous.tar"

        respond = self.response

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                status, location, body = respond(self.headers["Host"], self.path)
                self.send_response(status)
                if location:
                    self.send_header("Location", location)
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *_):
                pass

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        worker = threading.Thread(target=server.serve_forever)
        worker.start()
        self.addCleanup(server.server_close)
        self.addCleanup(worker.join)
        self.addCleanup(server.shutdown)
        deploy = self.base / "deploy"
        deploy.mkdir()
        shutil.copy(ROOT / "deploy/nginx.conf.in", deploy)
        (deploy / "ui_release.py").write_text(
            "import shutil, sys\nfrom pathlib import Path\n"
            "shutil.copytree(Path(__file__).resolve().parents[1] / 'ui-releases' / sys.argv[1], sys.argv[2])\n"
        )
        # Forward only the two known HTTP endpoints to the fixture. Exercise the real
        # rollback verifier; the separate full preview/engine verification is stubbed.
        (deploy / "verify-http.py").write_text(f"""
import http.client, runpy, sys
if sys.argv[1] == "rollback":
    base = http.client.HTTPConnection
    class LocalConnection(base):
        def __init__(self, host, port, **kwargs):
            assert (host, port) in [("10.0.0.2", 80), ("127.0.0.1", 19090)]
            super().__init__("127.0.0.1", {server.server_port}, **kwargs)
    http.client.HTTPConnection = LocalConnection
    sys.path.insert(0, {str(ROOT / 'deploy')!r})
    runpy.run_path({str(ROOT / 'deploy/verify-http.py')!r}, run_name="__main__")
""")
        install = deploy / "install-demo.sh"
        install.write_text(r'''#!/bin/bash
set -eu
release="$base/ui-releases/$1"
echo "[Service]" > "$base/ui.conf"
echo ExecStart= >> "$base/ui.conf"
echo "ExecStart=/usr/bin/python3 \"$release/server.py\"" >> "$base/ui.conf"
echo "$release" > "$base/process"
ln -sfn "$release" "$base/ui-current"
''')
        install.chmod(0o755)

    def response(self, host, route):
        active = (self.base / "workers.conf").read_text()
        has_bench = PROXY in active or "location = /bench/" in active
        if route == "/bench/api/run":
            return (200, None, b'{"state":"idle"}') if has_bench else (404, None, b"")
        if host == "127.0.0.1:19090":
            return 200, None, b"<title>Prometheus legacy</title>"
        if host != VHOST:
            return 403, None, b""
        if PROXY in active:
            if route == "/":
                return 302, "/query", b""
            if route == "/query":
                return 200, None, b"<title>Prometheus legacy</title>"
            root = Path((self.base / "process").read_text().strip())
            names = {"/bench/": "index.html", "/bench/api/benchmarks": "benchmarks.json"}
            path = root / names.get(route, route.removeprefix("/bench/"))
        else:
            if route.startswith("/bench") and not has_bench:
                return 404, None, b""
            root = Path(re.search(r'^\s*root "(.+)/prometheus-ui";', active, re.M)[1])
            names = {"/": "portal.html", "/console/": "console.html", "/query": "prometheus-ui/index.html"}
            if has_bench:
                names.update({"/bench/": "index.html", "/bench/api/evolution": "evolution.json"})
            path = root / names.get(route, route.split("/")[-1])
            if not path.is_file():
                path = root / "prometheus-ui" / route.lstrip("/")
        return (200, None, path.read_bytes()) if path.is_file() else (404, None, b"")

    def publish(self, *args, ok=True):
        shell = r'''
source "$TOOLS/publish-http.sh"
base=$FIXTURE
deploy="$base/deploy"
export base
live="$base/live.conf"
ui_current="$base/ui-current"
ui_dropin="$base/ui.conf"
previous="$base/previous.tar"
live_lock() { :; }
check_http_scope() { :; }
wait_for_routes() { :; }
curl() { test -s "$base/process"; }
systemctl() {
    if [[ $1 == restart ]]; then
        sed -n 's|^ExecStart=/usr/bin/python3 "\(.*\)/server.py"$|\1|p' "$ui_dropin" > "$base/process"
    fi
}
check_process_release() { [[ $(cat "$base/process") == "$1" ]]; }
load_nginx() {
    cp "$2" "$1" || return 1
    if [[ ! -f "$base/stale" ]] || ! grep -Fq ':19090;' "$1"; then cp "$1" "$base/workers.conf"; fi
}
# Implement the GNU mv -Tf used on the production Linux host on macOS as well.
mv() { [[ $1 == -Tf ]] && python3 -B -c 'import os, sys; os.replace(*sys.argv[1:])' "$2" "$3"; }
publish_http "$@"
'''
        result = subprocess.run(["bash", "-c", shell, "fixture", *args], capture_output=True, text=True,
                                env={**os.environ, "FIXTURE": str(self.base), "TOOLS": str(ROOT / "deploy")})
        if ok:
            self.assertEqual(result.returncode, 0, result.stderr)
        else:
            self.assertNotEqual(result.returncode, 0)
        return result

    def assert_release(self, target):
        self.assertEqual(self.current.readlink(), target)
        self.assertEqual(self.dropin.read_text(), dropin(target))
        self.assertEqual((self.base / "process").read_text().strip(), str(target))
        if target == self.old:
            self.assertEqual(self.response(VHOST, "/bench/")[2], (target / "index.html").read_bytes())
        else:
            self.assertEqual(self.response(VHOST, "/")[2], (target / "portal.html").read_bytes())
            self.assertEqual(self.response(VHOST, "/bench/")[0], 404)
        self.assertEqual((self.base / "live.conf").read_bytes(), (self.base / "workers.conf").read_bytes())

    def activate(self):
        self.publish("activate", "10.0.0.2", VHOST, NEW)
        self.assert_release(self.new)
        self.assertEqual(self.response(VHOST, "/")[2], (self.new / "portal.html").read_bytes())
        with tarfile.open(self.previous) as saved:
            self.assertEqual(saved.extractfile("nginx.conf").read().decode(), LEGACY)
            self.assertEqual(saved.extractfile("ui.conf").read().decode(), dropin(self.old))
            self.assertEqual(saved.extractfile("release").read().decode().strip(), str(self.old))

    def test_proxy_to_static_then_rollback(self):
        self.activate()
        self.publish("rollback")
        self.assert_release(self.old)
        self.assertEqual((self.base / "live.conf").read_text(), LEGACY)
        self.assertEqual(self.response(VHOST, "/")[:2], (302, "/query"))
        self.assertEqual(self.response(VHOST, "/query")[2], self.response("127.0.0.1:19090", "/query")[2])

    def test_same_sha_fast_path_rejects_running_service_drift(self):
        self.activate()
        self.publish("activate", "10.0.0.2", VHOST, NEW)
        (self.base / "process").write_text(str(self.old))
        self.publish("activate", "10.0.0.2", VHOST, NEW, ok=False)
        self.assertEqual(self.current.readlink(), self.new)
        self.assertEqual(self.response(VHOST, "/")[2], (self.new / "portal.html").read_bytes())
        self.assertEqual((self.base / "process").read_text(), str(self.old))

    def test_mixed_archive_is_rejected_before_switch(self):
        self.activate()
        saved = self.base / "mixed"
        saved.mkdir()
        shutil.copyfile(self.base / "live.conf", saved / "nginx.conf")
        (saved / "release").write_text(str(self.old) + "\n")
        (saved / "ui.conf").write_text(dropin(self.old))
        with tarfile.open(self.previous, "w") as archive:
            for path in saved.iterdir():
                archive.add(path, arcname=path.name)
        failure = self.publish("rollback", ok=False)
        self.assertIn("static path differs", failure.stderr)
        self.assert_release(self.new)

    def test_stale_public_workers_abort_rollback_and_recover_current(self):
        self.activate()
        (self.base / "stale").touch()
        failure = self.publish("rollback", ok=False)
        self.assertIn("returned HTTP 200, expected 302", failure.stderr)
        self.assert_release(self.new)

    def test_cluster_comparison_upgrade_and_rollback_between_portal_releases(self):
        prev_sha = "c" * 40
        prev_dir = self.old.parent / prev_sha
        prev_dir.mkdir()
        for name in ("server.py", "portal.html", "portal.js", "portal.css", "index.html", "evolution.js",
                     "evolution.json", "live.css", "console.html", "console.css", "console.js"):
            (prev_dir / name).write_text("prev " + name)
        shutil.copytree(ROOT / "deploy/prometheus-ui", prev_dir / "prometheus-ui")
        # Step 1: activate previous portal release (without cluster-comparison.{json,js,css})
        self.publish("activate", "10.0.0.2", VHOST, prev_sha)
        self.assert_release(prev_dir)
        for cc in ("/cluster-comparison.json", "/cluster-comparison.js", "/cluster-comparison.css"):
            self.assertEqual(self.response(VHOST, cc)[0], 404, f"prev release should not serve {cc}")
        # Step 2: upgrade forward to new release WITH cluster-comparison.{json,js,css}
        self.publish("activate", "10.0.0.2", VHOST, NEW)
        self.assert_release(self.new)
        for cc in ("cluster-comparison.json", "cluster-comparison.js", "cluster-comparison.css"):
            status, _, body = self.response(VHOST, "/" + cc)
            self.assertEqual(status, 200, f"upgraded release must serve /{cc}")
            self.assertEqual(body, (self.new / cc).read_bytes())
        # Step 3: rollback backward to previous release WITHOUT cluster-comparison.{json,js,css}
        self.publish("rollback")
        self.assert_release(prev_dir)
        for cc in ("/cluster-comparison.json", "/cluster-comparison.js", "/cluster-comparison.css"):
            self.assertEqual(self.response(VHOST, cc)[0], 404, f"rolled-back release must return 404 for {cc}")

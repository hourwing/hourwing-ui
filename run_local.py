#!/usr/bin/env python3
"""Run Hourwing Live with a dedicated local Hourwing engine."""
import argparse
import fcntl
import http.client
import os
import shutil
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent


def terminate(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=12)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--engine-bin", help="engine executable (default: hourwing on PATH)")
    parser.add_argument("--state-dir", type=Path, default=HERE / "runtime",
                        help="dedicated demo state (default: runtime/ beside this script)")
    parser.add_argument("--port", type=int, default=18381, help="loopback UI port")
    parser.add_argument("--engine-port", type=int, default=19381, help="loopback engine port")
    args = parser.parse_args()
    if args.engine_bin:
        engine_bin = shutil.which(os.path.expanduser(args.engine_bin))
    else:
        engine_bin = shutil.which("hourwing") or shutil.which("cardinaldb")
    if engine_bin is None:
        parser.error("pass the executable path with --engine-bin or add hourwing to PATH")
    engine_bin = str(Path(engine_bin).resolve())
    if args.port == args.engine_port or not all(1 <= p <= 65535 for p in (args.port, args.engine_port)):
        parser.error("choose two distinct ports between 1 and 65535")

    os.umask(0o077)
    state = args.state_dir.expanduser().resolve()
    state.mkdir(mode=0o700, parents=True, exist_ok=True)
    lock = (state / "run.lock").open("a")
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    for port in (args.engine_port, args.port):
        with socket.socket() as probe:
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            probe.bind(("127.0.0.1", port))
    command = [sys.executable, "-B", str(HERE / "server.py"), "--port", str(args.port),
               "--engine-port", str(args.engine_port), "--data-dir", str(state / "data"),
               "--benchmark-engine-bin", engine_bin]
    engine = subprocess.Popen([engine_bin, "--listen", f"127.0.0.1:{args.engine_port}",
                               "--data-dir", str(state / "data"), "--threads", "2"])
    try:
        for _ in range(60):
            if engine.poll() is not None:
                raise SystemExit("Private engine did not start")
            conn = http.client.HTTPConnection("127.0.0.1", args.engine_port, timeout=1)
            try:
                conn.request("GET", "/health")
                with conn.getresponse() as r:
                    if r.status == 200 and r.read() == b"OK":
                        break
            except OSError:
                pass
            finally:
                conn.close()
            time.sleep(0.1)
        else:
            raise SystemExit("Private engine health check timed out")
        if not (state / "seeded-v1").exists():
            subprocess.run([*command, "--seed-once"], check=True)
            (state / "seeded-v1").touch()
        page = subprocess.Popen(command)
        try:
            while page.poll() is None:
                if engine.poll() is not None:
                    raise SystemExit("Private engine stopped")
                time.sleep(1)
            return page.returncode
        finally:
            terminate(page)
    finally:
        terminate(engine)
        lock.close()


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda signum, frame: sys.exit(0))
    try:
        sys.exit(run())
    except KeyboardInterrupt:
        pass

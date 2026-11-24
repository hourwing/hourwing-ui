#!/bin/bash
set -euo pipefail

if [[ $# != 1 || ! $1 =~ ^[0-9a-f]{40}$ ]]; then
    echo "Usage: $0 UI_GIT_COMMIT" >&2
    exit 2
fi

deploy=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
source_root=$(dirname -- "$deploy")
source "$deploy/live-layout.sh"
base=/opt/hourwing-live
release="$base/ui-releases/$1"
service=hourwing-live.service
dropin_dir="/etc/systemd/system/$service.d"
dropin="$dropin_dir/40-hourwing-demo-release.conf"
live_lock
live_layout
live_engine
systemctl is-active --quiet "$service"
install -d -m 0755 "$base/ui-releases" "$dropin_dir"
scratch=$(mktemp -d "$base/ui-releases/.deploy.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT

ui_process() {
    local pid
    pid=$(systemctl show "$service" -p MainPID --value)
    python3 -B - "$1" "$pid" "$release/server.py" "$scratch/data.json" "$engine_bin" "$live_bench" "$disk_bench" "$disk_data" <<'PYTHON'
import argparse
import json
import os
import sys
from pathlib import Path


def unit_word(value):
    return json.dumps(value.replace("%", "%%").replace("$", "$$"), ensure_ascii=False)


mode, pid, entry, snapshot, engine_bin, bench_dir, disk_bench, disk_data = sys.argv[1:]
process = Path("/proc") / str(int(pid))
arguments = [os.fsdecode(word) for word in (process / "cmdline").read_bytes().rstrip(b"\0").split(b"\0")]
script = next((index for index, word in enumerate(arguments) if Path(word).name == "server.py"), None)
if script is None:
    raise SystemExit("Expected the standalone Hourwing Live UI process")
parser = argparse.ArgumentParser(add_help=False, allow_abbrev=False)
parser.add_argument("--data-dir", required=True)
parser.add_argument("--benchmark-engine-bin")
options, other_flags = parser.parse_known_args(arguments[script + 1:])
directory = Path(options.data_dir)
data = process / "root" / directory.relative_to("/") if directory.is_absolute() else process / "cwd" / directory
info = data.stat()
if not data.samefile(disk_data):
    raise SystemExit("The active UI does not use the expected Hourwing demo data directory")
identity = [options.data_dir, info.st_dev, info.st_ino]
snapshot = Path(snapshot)

if mode == "verify":
    if arguments[script] != entry or options.benchmark_engine_bin != engine_bin or identity != json.loads(snapshot.read_text()):
        raise SystemExit("The active UI release, benchmark executable or data directory did not match")
    environ = (process / "environ").read_bytes().split(b"\0")
    bench = process / "root" / bench_dir.lstrip("/")
    if os.fsencode(f"TMPDIR={bench_dir}") not in environ or not bench.samefile(disk_bench):
        raise SystemExit("The active UI benchmark directory is not on the demo data disk")
else:
    cwd = os.readlink(process / "cwd")
    if "\n" in cwd or "\r" in cwd:
        raise SystemExit("The active working directory cannot be written to a systemd unit")
    snapshot.write_text(json.dumps(identity))
    arguments = arguments[:script] + [entry, *other_flags, "--data-dir", options.data_dir,
                                      "--benchmark-engine-bin", engine_bin]
    print("[Service]")
    print("WorkingDirectory=" + cwd.replace("%", "%%"))
    print("ExecStartPre=/usr/bin/test -x " + unit_word(engine_bin))
    print("ExecStartPre=/usr/bin/install -d -m 0700 -- " + unit_word(bench_dir))
    print("Environment=" + unit_word(f"TMPDIR={bench_dir}"))
    print("ExecStart=")
    print("ExecStart=" + " ".join(map(unit_word, arguments)))
PYTHON
}

install -d -m 0755 "$scratch/release"
for file in server.py remote_write.py live_benchmark.py index.html live.css live.js benchmarks.json; do
    install -m 0644 "$source_root/$file" "$scratch/release/$file"
done
python3 -B "$deploy/prometheus_static.py" --verify
cp -R -- "$deploy/prometheus-ui" "$scratch/release/prometheus-ui"
find "$scratch/release/prometheus-ui" -type d -exec chmod 0755 {} +
find "$scratch/release/prometheus-ui" -type f -exec chmod 0644 {} +
python3 -B -c 'import sys; from pathlib import Path
for path in map(Path, sys.argv[1:]):
    compile(path.read_bytes(), str(path), "exec")' \
    "$scratch/release/server.py" "$scratch/release/remote_write.py" "$scratch/release/live_benchmark.py"
if [[ -d "$release" ]]; then
    diff -r "$scratch/release" "$release"
else
    mv -T "$scratch/release" "$release"
fi

if [[ -f "$dropin" ]]; then
    cp -p -- "$dropin" "$scratch/previous"
fi
ui_process render > "$scratch/next"
ln -s -- "$release" "$scratch/ui-current"

install -m 0644 "$scratch/next" "$dropin"
if ! systemd-analyze --man=no --recursive-errors=no verify "/etc/systemd/system/$service" ||
    ! systemctl daemon-reload || ! systemctl restart "$service" ||
    ! curl --noproxy '*' --fail --silent --show-error --retry 6 --retry-connrefused --retry-delay 1 \
        --max-time 6 --output /dev/null http://127.0.0.1:18382/api/run ||
    ! ui_process verify || ! mv -Tf "$scratch/ui-current" "$base/ui-current"; then
    if [[ -f "$scratch/previous" ]]; then
        install -m 0644 "$scratch/previous" "$dropin"
    else
        rm -f -- "$dropin"
    fi
    systemctl daemon-reload
    systemctl restart "$service"
    exit 1
fi
printf 'Demo UI release %s is healthy\n' "$1"

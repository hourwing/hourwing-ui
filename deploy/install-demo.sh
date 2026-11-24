#!/bin/bash
set -euo pipefail

if [[ $# != 1 || ! $1 =~ ^[0-9a-f]{40}$ ]]; then
    echo "Usage: $0 UI_GIT_COMMIT" >&2
    exit 2
fi

source_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
base=/opt/hourwing-live
release="$base/ui-releases/$1"
service=hourwing-live.service
dropin_dir="/etc/systemd/system/$service.d"
dropin="$dropin_dir/40-hourwing-demo-release.conf"

exec 9>/run/lock/hourwing-live-demo-install.lock
flock -x 9
systemctl is-active --quiet "$service"
pid=$(systemctl show "$service" -p MainPID --value)
overrides=$(python3 -B - "$pid" "$release/server.py" <<'PYTHON'
import json
import os
import sys
from pathlib import Path

def unit_word(value):
    return json.dumps(value.replace("%", "%%").replace("$", "$$"), ensure_ascii=False)


process = Path("/proc") / str(int(sys.argv[1]))
arguments = [os.fsdecode(word) for word in (process / "cmdline").read_bytes().rstrip(b"\0").split(b"\0")]
script = next((index for index, word in enumerate(arguments) if Path(word).name == "server.py"), None)
if script is None:
    raise SystemExit("Expected the standalone Hourwing Live UI process")
arguments[script] = sys.argv[2]
print("[Service]")
print("WorkingDirectory=" + unit_word(os.readlink(process / "cwd")))
print("ExecStart=")
print("ExecStart=" + " ".join(map(unit_word, arguments)))
PYTHON
)
install -d -m 0755 "$base/ui-releases" "$dropin_dir"
scratch=$(mktemp -d "$base/ui-releases/.deploy.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT

install -d -m 0755 "$scratch/release"
for file in server.py remote_write.py index.html live.css live.js benchmarks.json; do
    install -m 0644 "$source_root/$file" "$scratch/release/$file"
done
python3 -B -c 'import sys; from pathlib import Path
for path in map(Path, sys.argv[1:]):
    compile(path.read_bytes(), str(path), "exec")' "$scratch/release/server.py" "$scratch/release/remote_write.py"
if [[ -d "$release" ]]; then
    diff -r "$scratch/release" "$release"
else
    mv -T "$scratch/release" "$release"
fi

if [[ -f "$dropin" ]]; then
    cp -p -- "$dropin" "$scratch/previous"
fi
printf '%s\n' "$overrides" > "$scratch/next"

install -m 0644 "$scratch/next" "$dropin"
if ! systemctl daemon-reload || ! systemctl restart "$service" ||
    ! curl --noproxy '*' --fail --silent --show-error --retry 6 --retry-connrefused --retry-delay 1 \
        --max-time 6 --output /dev/null http://127.0.0.1:18382/api/stats; then
    if [[ -f "$scratch/previous" ]]; then
        install -m 0644 "$scratch/previous" "$dropin"
    else
        rm -f -- "$dropin"
    fi
    systemctl daemon-reload
    systemctl restart "$service"
    exit 1
fi
ln -sfn "$release" "$base/ui-current.new"
mv -Tf "$base/ui-current.new" "$base/ui-current"
printf 'Demo UI release %s is healthy\n' "$1"

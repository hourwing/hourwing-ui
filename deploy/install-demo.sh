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
cat > "$scratch/next" <<EOF
[Service]
WorkingDirectory=$release
ExecStart=
ExecStart=/usr/bin/python3 -B $release/server.py --listen 127.0.0.1 --port 18382 --engine-port 19381 --data-dir /var/lib/private/hourwing-live/data
EOF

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

#!/bin/bash
set -euo pipefail

source_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
unit=hourwing-live-ui-preview.service
state=/var/lib/private/hourwing-live
bench_dir=/var/lib/hourwing-live/benchmarks-preview
disk_dir=/data/hourwing/live
mountpoint -q /data/hourwing
test "$state" -ef "$disk_dir"
engine_pid=$(systemctl show hourwing-live-engine.service -p MainPID --value)
engine_bin=$(readlink -e -- "/proc/$engine_pid/exe")
test -x "$engine_bin"

if systemctl is-active --quiet "$unit"; then
    systemctl stop "$unit"
fi
systemd-run --unit="$unit" --collect \
    --property=Type=exec \
    --property=DynamicUser=yes \
    --property=User=hourwing-live \
    --property=StateDirectory=hourwing-live \
    --property=StateDirectoryMode=0700 \
    --property="RequiresMountsFor=$state" \
    --property="InaccessiblePaths=$state/data" \
    --property=ProtectSystem=strict \
    --property=ProtectHome=yes \
    --property=NoNewPrivileges=yes \
    --property=UMask=0077 \
    --setenv="TMPDIR=$bench_dir" \
    /usr/bin/bash -ec '
        test -x "$2"
        install -d -m 0700 -- "$TMPDIR"
        exec /usr/bin/python3 -B "$1" --listen 127.0.0.1 --port 18083 \
            --data-dir "$TMPDIR" --no-sampling --benchmark-engine-bin "$2"
    ' bash "$source_root/server.py" "$engine_bin"
curl --noproxy '*' --fail --silent --show-error --retry 6 --retry-connrefused --retry-delay 1 \
    --max-time 6 --output /dev/null http://127.0.0.1:18083/api/run
pid=$(systemctl show "$unit" -p MainPID --value)
test "/proc/$pid/root$bench_dir" -ef "$disk_dir/benchmarks-preview"

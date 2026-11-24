#!/bin/bash
set -euo pipefail

deploy=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
source_root=$(dirname -- "$deploy")
source "$deploy/live-layout.sh"
unit=hourwing-live-ui-preview.service
live_lock
live_layout
live_engine

if [[ "$disk_data" == /data/hourwing/db ]]; then
    state=hourwing-live-preview
    bench_dir=/var/lib/hourwing-live-preview
    mounts=(--property=RequiresMountsFor=/var/lib/private/hourwing-live-preview)
else
    state=hourwing-live
    bench_dir=/var/lib/hourwing-live/benchmarks-preview
    mounts=(--property="RequiresMountsFor=$live_state" --property="InaccessiblePaths=$live_data")
fi

if systemctl is-active --quiet "$unit"; then
    systemctl stop "$unit"
fi
systemd-run --unit="$unit" --collect \
    --property=Type=exec \
    --property=DynamicUser=yes \
    --property="User=$state" \
    --property="StateDirectory=$state" \
    --property=StateDirectoryMode=0700 \
    "${mounts[@]}" \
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
if ! curl --noproxy '*' --fail --silent --show-error --retry 6 --retry-connrefused --retry-delay 1 \
        --max-time 6 --output /dev/null http://127.0.0.1:18083/api/run ||
    ! pid=$(systemctl show "$unit" -p MainPID --value) ||
    ! test "/proc/$pid/root$bench_dir" -ef "$disk_preview" ||
    ! grep -zFxq -- "TMPDIR=$bench_dir" "/proc/$pid/environ"; then
    systemctl stop "$unit"
    echo 'Hourwing preview did not start with its dedicated benchmark directory' >&2
    exit 1
fi

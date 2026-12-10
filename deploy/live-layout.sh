# Sourced by the Linux deployment and preview scripts.
live_lock() {
    local lock=/run/lock/hourwing-live-demo-install.lock
    # publish-http passes its locked file description to install-demo.
    if [[ ! "$lock" -ef /proc/$$/fd/9 ]]; then
        exec 9>"$lock"
        flock -x 9
    fi
}

live_layout() {
    live_state=/var/lib/private/hourwing-live
    live_data="$live_state/data"
    live_bench=/var/lib/hourwing-live/benchmarks
    mountpoint -q /data/hourwing
    if [[ "$live_data" -ef /data/hourwing/live/db ]]; then
        disk_data=/data/hourwing/live/db
        disk_bench=/data/hourwing/live/benchmarks/production
        disk_preview=/data/hourwing/live/benchmarks/preview
    else
        echo 'Hourwing data directory is not on the expected cloud disk' >&2
        return 1
    fi
}

live_engine() {
    local pid
    pid=$(systemctl show hourwing-live-engine.service -p MainPID --value)
    engine_bin=$(readlink -e -- "/proc/$pid/exe")
    test -x "$engine_bin"
    python3 -B - "$pid" "$disk_data" <<'PYTHON'
import os
from pathlib import Path
import sys

process = Path("/proc") / sys.argv[1]
arguments = [os.fsdecode(word) for word in (process / "cmdline").read_bytes().split(b"\0")]
data = Path(arguments[arguments.index("--data-dir") + 1])
runtime = process / "root" / data.relative_to("/") if data.is_absolute() else process / "cwd" / data
if not runtime.samefile(sys.argv[2]):
    raise SystemExit("The running engine does not use the expected Hourwing data directory")
PYTHON
}

compare_ui_release() {
    local link
    [[ -d "$2" && ! -L "$2" ]] || return 1
    link=$(find "$2" -type l -print -quit) || return 1
    [[ -z "$link" ]] && diff -qr -- "$1" "$2"
}

check_http_scope() {
    # Callers use pipefail so an incomplete nginx dump cannot authorize a switch.
    /usr/sbin/nginx -T | python3 -B "$deploy/http_scope.py" "$@"
}

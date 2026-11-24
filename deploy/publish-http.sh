#!/bin/bash
set -euo pipefail

deploy=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
base=/opt/hourwing-live/prometheus
live=/etc/nginx/conf.d/hourwing-live-http.conf
stage=/etc/nginx/conf.d/hourwing-live-prometheus-stage.conf
legacy="$base/hourwing-live-http.legacy.conf"

exec 9>/run/lock/hourwing-live-http.lock
flock -x 9
case "${1:-}" in
    stage)
        [[ $# == 1 ]]
        target=$stage
        mode=stage
        listen=127.0.0.1
        host=$listen
        port=18080
        ;;
    activate)
        [[ $# == 3 ]]
        target=$live
        mode=public
        listen=$2
        host=$3
        port=80
        python3 -B -c 'import ipaddress, sys; ipaddress.IPv4Address(sys.argv[1]); ipaddress.IPv4Address(sys.argv[2])' "$listen" "$host"
        python3 -B "$deploy/verify-http.py" 127.0.0.1 18080 127.0.0.1:18080
        if [[ -f "$live" && ! -e "$legacy" ]]; then
            cp -- "$live" "$legacy"
        fi
        ;;
    rollback)
        [[ $# == 1 && -f "$legacy" ]]
        target=$live
        ;;
    *)
        echo "Usage: $0 stage | activate PRIVATE_IPV4 EIP_IPV4 | rollback" >&2
        exit 2
        ;;
esac

scratch=$(mktemp -d /etc/nginx/conf.d/.hourwing.XXXXXXXX)
trap 'rm -rf -- "$scratch"' EXIT
if [[ -f "$target" ]]; then
    cp -p -- "$target" "$scratch/previous"
fi
if [[ $1 == rollback ]]; then
    install -m 0644 "$legacy" "$scratch/next"
else
    sed -e "s/@MODE@/$mode/g" -e "s/@LISTEN@/$listen/g" \
        -e "s/@HOST@/$host/g" -e "s/@PORT@/$port/g" \
        "$deploy/nginx.conf.in" > "$scratch/next"
    chmod 0644 "$scratch/next"
fi
mv -Tf "$scratch/next" "$target"
if ! /usr/sbin/nginx -t || ! systemctl reload nginx.service; then
    if [[ -f "$scratch/previous" ]]; then
        mv -Tf "$scratch/previous" "$target"
    else
        rm -f -- "$target"
    fi
    /usr/sbin/nginx -t && systemctl reload nginx.service
    exit 1
fi

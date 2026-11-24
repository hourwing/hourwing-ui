#!/bin/bash
set -euo pipefail

deploy=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
base=/opt/hourwing-live
live=/etc/nginx/conf.d/hourwing-live-http.conf
stage=/etc/nginx/conf.d/hourwing-live-prometheus-stage.conf
service=hourwing-live.service
ui_dropin="/etc/systemd/system/$service.d/40-hourwing-demo-release.conf"
ui_current="$base/ui-current"
previous="$base/prometheus/hourwing-live-http.previous.tar"

exec 9>/run/lock/hourwing-live-http.lock
flock -x 9
archive=
scratch=$(mktemp -d /etc/nginx/conf.d/.hourwing.XXXXXXXX)
cleanup() {
    rm -rf -- "$scratch"
    if [[ -n "$archive" ]]; then rm -f -- "$archive"; fi
}
trap cleanup EXIT

render() {
    local mode=$1 listen=$2 host=$3 port=$4 bench_port=$5 origin=$6
    sed -e "s/@MODE@/$mode/g" -e "s/@LISTEN@/$listen/g" \
        -e "s/@HOST@/$host/g" -e "s/@PORT@/$port/g" -e "s/@BENCH_PORT@/$bench_port/g" -e "s|@ORIGIN@|$origin|g" \
        "$deploy/nginx.conf.in" > "$scratch/rendered.conf"
}

load_nginx() {
    local target=$1 config=$2
    if [[ -f "$config" ]]; then
        if cmp -s "$config" "$target"; then return 0; fi
        install -m 0644 "$config" "$scratch/nginx.new" && mv -Tf "$scratch/nginx.new" "$target" || return 1
    elif [[ -f "$target" ]]; then
        rm -f -- "$target" || return 1
    else
        return 0
    fi
    /usr/sbin/nginx -t && systemctl reload nginx.service
}

wait_for_bench_route() {
    curl --noproxy '*' --fail --silent --retry 5 --retry-all-errors --retry-delay 1 \
        --max-time 3 --header "Host: $3" --output /dev/null "http://$1:$2/bench/api/run"
}

snapshot_live() {
    local directory=$1
    mkdir -- "$directory"
    cp -p -- "$live" "$directory/nginx.conf"
    cp -p -- "$ui_dropin" "$directory/ui.conf"
    readlink -- "$ui_current" > "$directory/release"
}

restore_live() {
    local directory=$1 release pid
    release=$(<"$directory/release")
    install -m 0644 "$directory/ui.conf" "$ui_dropin" &&
        systemctl daemon-reload && systemctl restart "$service" &&
        curl --noproxy '*' --fail --silent --show-error --retry 6 --retry-connrefused --retry-delay 1 \
            --max-time 6 --output /dev/null http://127.0.0.1:18382/ || return 1
    pid=$(systemctl show "$service" -p MainPID --value) || return 1
    grep -zFxq -- "$release/server.py" "/proc/$pid/cmdline" || return 1
    ln -sfn -- "$release" "$base/ui-current.restore" &&
        mv -Tf "$base/ui-current.restore" "$ui_current" &&
        load_nginx "$live" "$directory/nginx.conf"
}

case "${1:-}" in
    stage|unstage)
        [[ $# == 1 ]]
        if [[ -f "$stage" ]]; then
            cp -p -- "$stage" "$scratch/old-stage.conf"
        fi
        if [[ $1 == stage ]]; then
            render stage 127.0.0.1 127.0.0.1 18080 18083 http://127.0.0.1:18080
        fi
        if ! load_nginx "$stage" "$scratch/rendered.conf"; then
            load_nginx "$stage" "$scratch/old-stage.conf"
            exit 1
        fi
        if [[ $1 == stage ]] && ! wait_for_bench_route 127.0.0.1 18080 127.0.0.1:18080; then
            load_nginx "$stage" "$scratch/old-stage.conf"
            exit 1
        fi
        if [[ $1 == unstage ]] && systemctl is-active --quiet hourwing-live-ui-preview.service; then
            systemctl stop hourwing-live-ui-preview.service
        fi
        ;;
    activate)
        [[ $# == 4 && $4 =~ ^[0-9a-f]{40}$ ]]
        python3 -B -c 'import ipaddress, sys; ipaddress.IPv4Address(sys.argv[1]); ipaddress.IPv4Address(sys.argv[2])' "$2" "$3"
        python3 -B "$deploy/verify-http.py" 127.0.0.1 18080 127.0.0.1:18080
        render public "$2" "$3" 80 18382 "http://$3"
        if [[ $(readlink "$ui_current") == "$base/ui-releases/$4" ]] && cmp -s "$scratch/rendered.conf" "$live"; then
            python3 -B "$deploy/verify-http.py" "$2" 80 "$3"
            exit 0
        fi
        snapshot_live "$scratch/before"
        archive=$(mktemp "$base/prometheus/.http-rollback.XXXXXXXX")
        tar -cf "$archive" -C "$scratch/before" nginx.conf ui.conf release
        "$deploy/install-demo.sh" "$4"
        if ! load_nginx "$live" "$scratch/rendered.conf" ||
            ! wait_for_bench_route "$2" 80 "$3" ||
            ! python3 -B "$deploy/verify-http.py" "$2" 80 "$3" ||
            ! mv -Tf "$archive" "$previous"; then
            restore_live "$scratch/before" || echo "Failed to restore the previous UI and HTTP configuration" >&2
            exit 1
        fi
        ;;
    rollback)
        [[ $# == 1 && -f "$previous" ]]
        snapshot_live "$scratch/before"
        mkdir -- "$scratch/previous"
        tar -xf "$previous" -C "$scratch/previous" nginx.conf ui.conf release
        if ! restore_live "$scratch/previous"; then
            restore_live "$scratch/before" || echo "Failed to restore the current UI and HTTP configuration" >&2
            exit 1
        fi
        ;;
    *)
        echo "Usage: $0 stage | activate PRIVATE_IPV4 EIP_IPV4 UI_GIT_COMMIT | rollback | unstage" >&2
        exit 2
        ;;
esac

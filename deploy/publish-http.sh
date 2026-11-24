#!/bin/bash
set -euo pipefail

deploy=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
source "$deploy/live-layout.sh"
base=/opt/hourwing-live
live=/etc/nginx/conf.d/hourwing-live-http.conf
stage=/etc/nginx/conf.d/hourwing-live-prometheus-stage.conf
service=hourwing-live.service
ui_dropin="/etc/systemd/system/$service.d/40-hourwing-demo-release.conf"
ui_current="$base/ui-current"
previous="$base/hourwing-live-http.previous.tar"

render() {
    local mode=$1 listen=$2 host=$3 port=$4 bench_port=$5 origin=$6 root=$7 reports=$8 path
    for path in "$root" "$reports"; do
        if [[ "$path" == *['$"\|&']* || "$path" == *$'\n'* || "$path" == *$'\r'* ]]; then
            echo 'Invalid Nginx static asset path' >&2
            return 1
        fi
    done
    sed -e "s/@MODE@/$mode/g" -e "s/@LISTEN@/$listen/g" \
        -e "s/@HOST@/$host/g" -e "s/@PORT@/$port/g" -e "s/@BENCH_PORT@/$bench_port/g" \
        -e "s|@ORIGIN@|$origin|g" -e "s|@UI_ROOT@|$root|g" -e "s|@REPORT_ROOT@|$reports|g" "$deploy/nginx.conf.in"
}

render_preview() {
    python3 -B "$deploy/prometheus_static.py" --verify >&2
    render stage 127.0.0.1 127.0.0.1 18080 18083 http://127.0.0.1:18080 "$deploy/prometheus-ui" "$(dirname -- "$deploy")"
}

if [[ ${1:-} == render-preview ]]; then
    [[ $# == 1 ]]
    render_preview
    exit 0
fi

live_lock
archive=
scratch=$(mktemp -d /etc/nginx/conf.d/.hourwing.XXXXXXXX)
cleanup() {
    rm -rf -- "$scratch"
    if [[ -n "$archive" ]]; then rm -f -- "$archive"; fi
}
trap cleanup EXIT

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

wait_for_routes() {
    local attempt url="http://$1:$2" report=report-2026-11-24.html
    local -a fetch=(curl --noproxy '*' --fail --silent --max-time 3 --header "Host: $3")
    "${fetch[@]}" --retry 5 --retry-all-errors --retry-delay 1 --output /dev/null "$url/bench/api/run" || return 1
    for attempt in {1..6}; do
        # A successful reload can return while old workers still handle new connections.
        if "${fetch[@]}" --dump-header - --output /dev/null "$url/query" | grep -iq '^Cache-Control: no-cache' &&
            "${fetch[@]}" "$url/bench/$report" | cmp -s - "$deploy/../$report" &&
            "${fetch[@]}" "$url/bench/api/benchmarks" | cmp -s - "$deploy/../benchmarks.json"; then
            return 0
        fi
        sleep 1
    done
    echo 'Nginx did not serve the expected query route and benchmark report files' >&2
    return 1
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
            render_preview > "$scratch/rendered.conf"
        fi
        if ! load_nginx "$stage" "$scratch/rendered.conf"; then
            load_nginx "$stage" "$scratch/old-stage.conf"
            exit 1
        fi
        if [[ $1 == stage ]] && ! wait_for_routes 127.0.0.1 18080 127.0.0.1:18080; then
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
        render public "$2" "$3" 80 18382 "http://$3" "$base/ui-releases/$4/prometheus-ui" "$base/ui-releases/$4" > "$scratch/rendered.conf"
        if [[ $(readlink "$ui_current") == "$base/ui-releases/$4" ]] && cmp -s "$scratch/rendered.conf" "$live"; then
            python3 -B "$deploy/verify-http.py" "$2" 80 "$3"
            exit 0
        fi
        snapshot_live "$scratch/before"
        cp -R -- "$scratch/before" "$scratch/rollback"
        if grep -Fq 'proxy_pass http://127.0.0.1:19090;' "$scratch/before/nginx.conf"; then
            # The first static deployment keeps the prior bench release as its rollback target.
            cp -- "$scratch/rendered.conf" "$scratch/rollback/nginx.conf"
        fi
        archive=$(mktemp "$base/.http-rollback.XXXXXXXX")
        tar -cf "$archive" -C "$scratch/rollback" nginx.conf ui.conf release
        "$deploy/install-demo.sh" "$4"
        if ! load_nginx "$live" "$scratch/rendered.conf" ||
            ! wait_for_routes "$2" 80 "$3" ||
            ! python3 -B "$deploy/verify-http.py" "$2" 80 "$3" ||
            ! mv -Tf "$archive" "$previous"; then
            restore_live "$scratch/before" || echo "Failed to restore the previous UI and HTTP configuration" >&2
            exit 1
        fi
        ;;
    report)
        [[ $# == 4 && $4 =~ ^[0-9a-f]{40}$ ]]
        python3 -B -c 'import ipaddress, sys; ipaddress.IPv4Address(sys.argv[1]); ipaddress.IPv4Address(sys.argv[2])' "$2" "$3"
        source_root="$base/ui-sources/$4"
        [[ "$deploy" -ef "$source_root/deploy" ]]
        release=$(readlink -e -- "$ui_current")
        [[ $(dirname -- "$release") == "$base/ui-releases" ]]
        # A report can share the active worker only when the executable code and
        # benchmark form are identical. A code change goes through activate.
        for file in "$release"/*.py "$release"/index.html "$release"/live.js "$release"/live.css; do
            cmp -- "$file" "$source_root/${file##*/}"
        done
        diff -qr -- "$release/prometheus-ui" "$deploy/prometheus-ui"
        pid=$(systemctl show "$service" -p MainPID --value)
        test "$pid" -gt 0
        render public "$2" "$3" 80 18382 "http://$3" "$release/prometheus-ui" "$source_root" > "$scratch/rendered.conf"
        if cmp -s "$live" "$scratch/rendered.conf"; then
            wait_for_routes "$2" 80 "$3"
            python3 -B "$deploy/verify-http.py" "$2" 80 "$3"
            exit 0
        fi
        cp -p -- "$live" "$scratch/before-report.conf"
        if ! load_nginx "$live" "$scratch/rendered.conf" ||
            ! wait_for_routes "$2" 80 "$3" ||
            ! python3 -B "$deploy/verify-http.py" "$2" 80 "$3" ||
            [[ $(systemctl show "$service" -p MainPID --value) != "$pid" ]] ||
            ! mv -Tf -- "$scratch/before-report.conf" "$base/hourwing-report.previous.conf"; then
            load_nginx "$live" "$scratch/before-report.conf"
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
        echo "Usage: $0 render-preview | stage | activate PRIVATE_IPV4 EIP_IPV4 UI_GIT_COMMIT | report PRIVATE_IPV4 EIP_IPV4 REPORT_GIT_COMMIT | rollback | unstage" >&2
        exit 2
        ;;
esac

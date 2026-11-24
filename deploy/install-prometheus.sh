#!/bin/bash
set -euo pipefail

if [[ $# != 1 || $(uname -m) != x86_64 ]]; then
    echo "Usage on Linux amd64: $0 /path/to/prometheus.linux-amd64.tar.gz" >&2
    exit 2
fi

deploy=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
base=/opt/hourwing-live/prometheus
config=/etc/hourwing-live-prometheus
service=hourwing-live-prometheus.service
archive=$(realpath -- "$1")
version=$(python3 -B "$deploy/prometheus_release.py" --version)
release="$base/releases/$version"

exec 9>/run/lock/hourwing-live-prometheus-install.lock
flock -x 9
python3 -B "$deploy/prometheus_release.py" --verify "$archive"
install -d -m 0755 "$base/releases" "$base/user" "$config"
scratch=$(mktemp -d "$base/releases/.extract.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT

prefix="prometheus-$version.linux-amd64"
tar -xzf "$archive" -C "$scratch" --strip-components=1 --no-same-owner --no-same-permissions \
    "$prefix/prometheus" "$prefix/promtool" "$prefix/LICENSE" "$prefix/NOTICE"
"$scratch/promtool" check config "$deploy/prometheus.yml"
if [[ -d "$release" ]]; then
    cmp "$scratch/prometheus" "$release/prometheus"
    cmp "$scratch/promtool" "$release/promtool"
else
    chmod 0755 "$scratch"
    mv -T "$scratch" "$release"
fi

ln -sfn /opt/hourwing-live/ui-current/index.html "$base/user/index.html"
install -m 0644 "$deploy/prometheus.yml" "$config/prometheus.yml"
ln -sfn "$release" "$base/current.new"
mv -Tf "$base/current.new" "$base/current"
install -m 0644 "$deploy/$service" "/etc/systemd/system/$service"

systemctl daemon-reload
systemctl enable "$service"
systemctl restart "$service"
"$release/prometheus" --version | sed -n '1p'

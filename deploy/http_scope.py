"""Validate the fixed-host HTTP publisher's scope before switching shared UI state."""

from pathlib import Path
import ipaddress
import re
import sys


LIVE = "/etc/nginx/conf.d/hourwing-live-http.conf"
ACME = "/etc/hourwing-g7/nginx-acme-location.conf"


def check_site(config):
    # Only the generated port-80 site and its known HTTP-01 include are managed.
    config = re.sub(r"#[^\n]*", "", config)
    directives = [s.strip().split() for s in re.split(r"[;{}]", config) if s.strip()]
    hosts = []
    listeners = []
    for words in directives:
        if words[0] == "server_name" and words[1:] != ['""']:
            hosts.append(ipaddress.IPv4Address(" ".join(words[1:])))
        if words[0] == "listen":
            listeners.append(words[1:])
        if ((words[0] == "include" and words[1:] != [ACME])
                or words[0].startswith("ssl") or "https:" in " ".join(words)):
            raise ValueError("HTTPS or externally managed Nginx configuration")
    if len(hosts) != 1 or not listeners:
        raise ValueError("Expected the fixed-host IPv4 HTTP site")
    addresses = set()
    for listener in listeners:
        if not listener or listener[1:] not in ([], ["default_server"]):
            raise ValueError("Unexpected Nginx listener options")
        address, port = listener[0].rsplit(":", 1)
        addresses.add(str(ipaddress.IPv4Address(address)))
        if port != "80":
            raise ValueError("Expected a port-80 listener")
    if len(addresses) != 1:
        raise ValueError("Expected one public IPv4 bind address")
    return addresses.pop(), str(hosts[0])


def check_active(dump):
    # nginx -T expands the active include graph and labels each file. A second
    # vhost using the same files/service would switch outside this transaction.
    sections = re.split(r"^# configuration file (.+):\n", dump, flags=re.M)
    configs = dict(zip(sections[1::2], sections[2::2]))
    if LIVE not in configs:
        raise ValueError("Managed HTTP site is absent from the effective Nginx configuration")
    bind, host = check_site(configs.pop(LIVE))
    addresses = {bind, host, "127.0.0.1", "localhost"}
    peers = "|".join(re.escape(host) for host in sorted(addresses))
    shared = re.compile(
        rf"/opt/hourwing/ui-(?:releases|current)\b|(?:{peers}):18382\b|"
        rf"""proxy_pass\s+["']?http://(?:{peers})(?::80)?(?=[/;\s"'])|"""
        rf"server\s+(?:{peers}):80\b"
    )
    for path, content in configs.items():
        if shared.search(re.sub(r"#[^\n]*", "", content)):
            raise ValueError(f"Another Nginx configuration uses the Hourwing UI: {path}")


if __name__ == "__main__":
    try:
        check_active(sys.stdin.read())
        for path in sys.argv[1:]:
            check_site(Path(path).read_text())
    except (ValueError, OSError) as exc:
        sys.exit(f"HTTP release refused: {exc}")

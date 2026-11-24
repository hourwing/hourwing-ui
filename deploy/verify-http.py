#!/usr/bin/env python3
"""Verify the Hourwing Live HTTP preview or the numeric-IP public virtual host."""

import argparse
import http.client
import json
import math
import re
from urllib.parse import urlencode


METRICS = {"hourwing_demo_signal", "hourwing_host_load1", "hourwing_probe_value"}
DEMO = 'hourwing_demo_signal{instance="s0000",source="simulated"}'
PROBE = 'hourwing_probe_value{instance="browser",source="visitor"}'


class Http:
    def __init__(self, address, port, host):
        self.address = address
        self.port = port
        self.host = host

    def request(self, path, *, expect=200, body=None, host=None, origin=None, content_type=None, method=None):
        headers = {"Host": host or self.host}
        if origin:
            headers["Origin"] = origin
        if content_type:
            headers["Content-Type"] = content_type
        connection = http.client.HTTPConnection(self.address, self.port, timeout=20)
        try:
            connection.request(method or ("POST" if body is not None else "GET"), path, body=body, headers=headers)
            response = connection.getresponse()
            payload = response.read()
            if response.status != expect:
                raise RuntimeError(f"{path.split('?')[0]} returned HTTP {response.status}, expected {expect}")
            return payload, response.headers
        finally:
            connection.close()

    def data(self, path, **kwargs):
        payload, _ = self.request(path, **kwargs)
        decoded = json.loads(payload)
        if decoded.get("status", "success") != "success":
            raise RuntimeError(f"{path.split('?')[0]} did not return successful JSON")
        return decoded["data"] if "status" in decoded else decoded


def redirect(http, path, target, code):
    _, headers = http.request(path, expect=code)
    require(headers.get("Location") == target, f"{path} should redirect to {target}")


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def seconds(timestamp):
    return f"{timestamp // 1000}.{timestamp % 1000:03d}"


def verify_routes(http):
    redirect(http, "/", "/query", 302)
    redirect(http, "/user/index.html", "/bench/", 302)
    redirect(http, "/bench", "/bench/", 308)
    http.request("/-/ready")
    html, _ = http.request("/query")
    require(b"<title>Prometheus" in html and b"/user/index.html" in html, "Original Prometheus UI or Consoles link missing")
    assets = set(re.findall(rb'=["\'](?:\./)?(/?assets/[^"\']+\.(?:js|css))["\']', html))
    require({asset.rsplit(b".", 1)[1] for asset in assets} == {b"css", b"js"}, "Prometheus JS or CSS missing")
    for asset in assets:
        payload, _ = http.request("/" + asset.decode().lstrip("/"))
        require(len(payload) > 100, "Prometheus asset response is incomplete")

    bench, headers = http.request("/bench/")
    require(b"<title>Hourwing Live" in bench and b'src="live.js"' in bench and b'href="live.css"' in bench,
            "Hourwing Live or its relative asset URLs are missing")
    require(headers.get("Content-Security-Policy"), "Hourwing Live CSP missing")
    for path in ("/bench/live.css", "/bench/live.js"):
        http.request(path)
    benchmarks = http.data("/bench/api/benchmarks")
    require([row["concurrency"] for row in benchmarks["r2"]["rows"]] == [8, 16, 64] and b'id="bench-r2"' in bench,
            "R2 benchmark table or snapshot is missing")
    require(http.data("/bench/api/stats")["series"] > 0, "Hourwing stats has no data")

    http.request("/", host="unexpected.invalid", expect=403)
    http.request("/bench/api/sample", body='{"value":1}', content_type="application/json",
                 origin="http://unexpected.invalid", expect=403)
    for path in ("/api/v1/read", "/api/v1/write", "/api/v1/status/config", "/-/reload", "/metrics"):
        http.request(path, expect=404)
    return {"prometheus_assets": len(assets), "native_consoles": True, "bench_assets_and_stats": True,
            "host_and_origin_checks": True, "internal_endpoints_filtered": True}


def verify_engine(http):
    require(METRICS <= set(http.data("/api/v1/label/__name__/values")), "Demo metric names missing")
    require({"__name__", "instance", "source"} <= set(http.data("/api/v1/labels")), "Demo labels missing")
    require("simulated" in http.data("/api/v1/label/source/values"), "Simulated source missing")
    selector = urlencode({"match[]": DEMO})
    series = http.data("/api/v1/series", body=selector, content_type="application/x-www-form-urlencoded")
    require(series == [{"__name__": "hourwing_demo_signal", "instance": "s0000", "source": "simulated"}],
            "Hourwing series discovery did not match the demo selector")
    metadata = http.data("/api/v1/metadata")
    for name in METRICS:
        require(any(row["type"] == "gauge" and row["help"] for row in metadata.get(name, [])),
                f"GAUGE/HELP missing for {name}")

    demo = http.data("/bench/api/series?kind=demo&instance=s0000&minutes=5")["points"]
    require(len(demo) >= 3, "Waiting for enough fresh Hourwing demo samples")
    stamp, value = demo[-1]
    instant = http.data("/api/v1/query?" + urlencode({"query": f"sum({DEMO})", "time": seconds(stamp)}))
    result = instant["result"]
    require(instant["resultType"] == "vector" and len(result) == 1, "PromQL instant result is empty or ambiguous")
    require(round(result[0]["value"][0] * 1000) == stamp and math.isclose(float(result[0]["value"][1]), value),
            "PromQL instant result differs from the Hourwing sample")
    params = urlencode({"query": DEMO, "start": seconds(stamp - 45_000), "end": seconds(stamp), "step": "15"})
    ranged = http.data("/api/v1/query_range", body=params, content_type="application/x-www-form-urlencoded")
    result = ranged["result"]
    require(ranged["resultType"] == "matrix" and len(result) == 1 and len(result[0]["values"]) >= 3,
            "PromQL range result lacks the demo series")
    require(round(result[0]["values"][-1][0] * 1000) == stamp and math.isclose(float(result[0]["values"][-1][1]), value),
            "PromQL range endpoint differs from the Hourwing sample")
    return {"metadata_gauges": sorted(METRICS), "labels_and_series": True, "instant": {"timestamp_ms": stamp, "value": value},
            "range_points": len(result[0]["values"])}


def verify_probe(http, value):
    receipt = http.data("/bench/api/sample", body=json.dumps({"value": value}), content_type="application/json",
                        origin=f"http://{http.host}")
    stamp = receipt["timestamp"]
    require(receipt["value"] == value, "Demo write receipt differs from the requested value")
    for expression, expected in ((PROBE, value), (f"timestamp({PROBE})", stamp / 1000)):
        query = urlencode({"query": expression, "time": seconds(stamp)})
        result = http.data("/api/v1/query?" + query)["result"]
        require(len(result) == 1 and round(result[0]["value"][0] * 1000) == stamp
                and float(result[0]["value"][1]) == expected, "PromQL did not recover the same probe value and timestamp")
    return {"timestamp_ms": stamp, "value": value, "promql_source_timestamp_matched": True}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("address")
    parser.add_argument("port", type=int)
    parser.add_argument("host")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--routes-only", action="store_true")
    mode.add_argument("--write-sample", type=float)
    args = parser.parse_args()
    http = Http(args.address, args.port, args.host)
    proof = verify_routes(http)
    if not args.routes_only:
        proof.update(verify_engine(http))
    if args.write_sample is not None:
        proof["demo_write"] = verify_probe(http, args.write_sample)
    print(json.dumps(proof, sort_keys=True))


if __name__ == "__main__":
    main()

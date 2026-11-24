#!/usr/bin/env python3
"""Verify the Hourwing Live HTTP preview or the numeric-IP public virtual host."""

import argparse
import http.client
import json
import math
import re
import time
from pathlib import Path
from urllib.parse import urlencode


SOURCE = Path(__file__).resolve().parent.parent
METRICS = {"hourwing_demo_signal", "hourwing_host_load1", "hourwing_probe_value"}
DEMO = 'hourwing_demo_signal{instance="s0000",source="simulated"}'
DEMO_LABELS = {"__name__": "hourwing_demo_signal", "instance": "s0000", "source": "simulated"}
FORM = "application/x-www-form-urlencoded"
TSDB = "/api/v1/status/tsdb"
BLOCKS = TSDB + "/blocks"
RANKINGS = (
    "seriesCountByMetricName", "labelValueCountByLabelName",
    "memoryInBytesByLabelName", "seriesCountByLabelValuePair",
)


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
    for _ in range(2):
        tsdb, _ = http.request("/tsdb-status")
        require(tsdb == html, "Direct TSDB Status navigation did not return the original Prometheus UI")
    feature_api = http.data("/api/v1/features").get("api", {})
    require(not feature_api.get("admin", False), "Prometheus admin controls must be disabled")
    assets = set(re.findall(rb'=["\'](?:\./)?(/?assets/[^"\']+\.(?:js|css))["\']', html))
    require({asset.rsplit(b".", 1)[1] for asset in assets} == {b"css", b"js"}, "Prometheus JS or CSS missing")
    for asset in assets:
        payload, _ = http.request("/" + asset.decode().lstrip("/"))
        require(len(payload) > 100, "Prometheus asset response is incomplete")

    bench, headers = http.request("/bench/")
    require(bench == (SOURCE / "index.html").read_bytes(), "Benchmark page does not match this release")
    require(b"<title>Hourwing Benchmarks" in bench and b'src="live.js"' in bench and b'href="live.css"' in bench,
            "Benchmark page or its relative asset URLs are missing")
    require(b'id="benchmark-form"' in bench and b'href="../query"' in bench, "Benchmark controls or PromQL link missing")
    require(headers.get("Content-Security-Policy"), "Benchmark page CSP missing")
    for filename in ("live.css", "live.js"):
        asset, _ = http.request("/bench/" + filename)
        require(asset == (SOURCE / filename).read_bytes(), "Benchmark asset does not match this release")
    benchmarks = http.data("/bench/api/benchmarks")
    require(benchmarks == json.loads((SOURCE / "benchmarks.json").read_bytes()), "Benchmark snapshot does not match this release")
    require([row["concurrency"] for row in benchmarks["r2"]["rows"]] == [8, 16, 64] and b'id="bench-r2"' in bench,
            "R2 benchmark table or snapshot is missing")
    require([row["concurrency"] for row in benchmarks["rows"]] == [8, 16, 32, 64], "Earlier benchmark snapshot is missing")
    run = http.data("/bench/api/run")
    require(run["state"] in {"idle", "starting", "running", "stopping", "completed", "failed"}, "Benchmark executor is unavailable")

    http.request("/", host="unexpected.invalid", expect=403)
    if http.port == 80:
        redirect(Http(http.address, 80, http.host.removesuffix(":80") + ":80"), "/", "/query", 302)
    http.request("/bench/api/run", body="{}", content_type="application/json",
                 origin="http://unexpected.invalid", expect=403)
    http.request("/bench/api/run", body="{}", content_type="application/json", expect=403)
    http.request("/bench/api/run", method="PUT", expect=405)
    for path in (TSDB, BLOCKS):
        http.request(path, method="POST", expect=405)
    for path in (
        "/bench/api/sample", "/bench/api/series", "/bench/api/stats", "/bench/api/run/other",
        "/api/v1/read", "/api/v1/write", "/api/v1/export", "/api/v1/status/config", BLOCKS + "/other",
        "/api/v1/admin/tsdb/delete_series", "/api/v1/admin/tsdb/clean_tombstones", "/-/reload", "/metrics",
    ):
        http.request(path, expect=404)
    http.request("/bench/api/sample", method="POST", expect=404)
    return {"prometheus_assets": len(assets), "native_consoles": True, "bench_assets_and_status": True,
            "native_tsdb_direct_and_refresh": True, "prometheus_admin_disabled": True,
            "host_and_origin_checks": True, "internal_endpoints_filtered": True}


def verify_tsdb(http, engine):
    state = http.data(TSDB)
    head = state["headStats"]
    require(all(type(head[key]) is int for key in ("numSeries", "numLabelPairs", "chunkCount", "minTime", "maxTime")),
            "TSDB head statistics must be integers")
    require(head["numSeries"] > 0 and head["numLabelPairs"] > 0 and head["chunkCount"] >= 0
            and 0 < head["minTime"] <= head["maxTime"], "TSDB head does not describe the Hourwing demo")
    for key in RANKINGS:
        rows = state[key]
        require(1 <= len(rows) <= 10 and all(isinstance(row["name"], str) and type(row["value"]) is int for row in rows),
                f"Malformed TSDB ranking: {key}")
    path = TSDB + "?limit=1"
    before = engine.data(path)
    limited = http.data(path)
    after = engine.data(path)
    # The sampler can advance the latest sample time while we query both listeners.
    require(all(len(limited[key]) == 1 and limited[key] == before[key] == after[key] for key in RANKINGS),
            "TSDB rankings or limit do not match Hourwing")
    for key in ("numSeries", "numLabelPairs", "chunkCount", "minTime", "maxTime"):
        low, high = sorted((before["headStats"][key], after["headStats"][key]))
        require(low <= limited["headStats"][key] <= high, f"TSDB head {key} does not match Hourwing")

    before = engine.data(BLOCKS)
    blocks = http.data(BLOCKS)
    require(blocks == before or blocks == engine.data(BLOCKS), "TSDB blocks do not match Hourwing")
    require(isinstance(blocks["blocks"], list), "Malformed TSDB block list")
    for block in blocks["blocks"]:
        require(isinstance(block["id"], str) and re.fullmatch("[0-7][0-9A-HJKMNP-TV-Z]{25}", block["ulid"])
                and type(block["version"]) is int and type(block["sizeBytes"]) is int and block["sizeBytes"] > 0
                and type(block["minTime"]) is int and type(block["maxTime"]) is int and block["minTime"] < block["maxTime"]
                and all(type(block["stats"][key]) is int for key in ("numSeries", "numSamples", "numFloatSamples", "numChunks"))
                and block["stats"]["numFloatSamples"] == block["stats"]["numSamples"]
                and block["compaction"]["generationMin"] <= block["compaction"]["generationMax"],
                "Malformed persisted Hourwing part")
    return {"head": head, "rankings": len(RANKINGS), "persisted_parts": len(blocks["blocks"]), "matches_hourwing": True}


def verify_engine(http, engine):
    require(METRICS <= set(http.data("/api/v1/label/__name__/values")), "Demo metric names missing")
    require({"__name__", "instance", "source"} <= set(http.data("/api/v1/labels")), "Demo labels missing")
    require("simulated" in http.data("/api/v1/label/source/values"), "Simulated source missing")
    selector = urlencode({"match[]": DEMO})
    require(set(http.data("/api/v1/labels", body=selector, content_type=FORM)) == DEMO_LABELS.keys(),
            "Filtered label names did not match the demo series")
    require(http.data("/api/v1/label/instance/values?" + selector) == ["s0000"]
            and http.data("/api/v1/label/source/values", body=selector, content_type=FORM) == ["simulated"],
            "Filtered label values did not match the demo series")
    for series in (http.data("/api/v1/series?" + selector), http.data("/api/v1/series", body=selector, content_type=FORM)):
        require(series == [DEMO_LABELS], "Hourwing series discovery did not match the demo selector")
    metadata = http.data("/api/v1/metadata")
    for name in METRICS:
        require(any(row["type"] == "gauge" and row["help"] for row in metadata.get(name, [])),
                f"GAUGE/HELP missing for {name}")

    export = urlencode({"match[]": DEMO, "start": seconds(time.time_ns() // 1_000_000 - 120_000)})
    raw, _ = engine.request("/api/v1/export?" + export)
    demo = [json.loads(line) for line in raw.splitlines()]
    require(len(demo) == 1 and demo[0]["metric"] == DEMO_LABELS and len(demo[0]["timestamps"]) >= 3,
            "Waiting for enough fresh Hourwing demo samples")
    stamp, value = demo[0]["timestamps"][-1], demo[0]["values"][-1]
    for offset, expected in ((0, [DEMO_LABELS]), (1, [])):
        window = {"match[]": DEMO, "start": seconds(stamp + offset), "end": seconds(stamp + offset)}
        require(http.data("/api/v1/series?" + urlencode(window)) == expected,
                "Hourwing series discovery did not respect the exact timestamp window")
    for expression, expected in ((f"sum({DEMO})", value), (f"timestamp({DEMO})", stamp / 1000)):
        instant = http.data("/api/v1/query?" + urlencode({"query": expression, "time": seconds(stamp)}))
        result = instant["result"]
        require(instant["resultType"] == "vector" and len(result) == 1, "PromQL instant result is empty or ambiguous")
        require(round(result[0]["value"][0] * 1000) == stamp and float(result[0]["value"][1]) == expected,
                "PromQL instant result differs from the Hourwing sample")
    params = urlencode({"query": DEMO, "start": seconds(stamp - 45_000), "end": seconds(stamp), "step": "15"})
    ranged = http.data("/api/v1/query_range", body=params, content_type=FORM)
    result = ranged["result"]
    require(ranged["resultType"] == "matrix" and len(result) == 1 and len(result[0]["values"]) >= 3,
            "PromQL range result lacks the demo series")
    require(round(result[0]["values"][-1][0] * 1000) == stamp and float(result[0]["values"][-1][1]) == value,
            "PromQL range endpoint differs from the Hourwing sample")
    return {"metadata_gauges": sorted(METRICS), "labels_and_series": True,
            "instant": {"timestamp_ms": stamp, "value": value, "source_timestamp_matched": True},
            "range_points": len(result[0]["values"]), "tsdb": verify_tsdb(http, engine)}


def verify_live_smoke(http):
    parameters = {"series": 1, "interval_seconds": 1, "duration_seconds": 2}
    request = {"body": json.dumps(parameters), "content_type": "application/json", "origin": f"http://{http.host}"}
    receipt = http.data("/bench/api/run", expect=202, **request)
    require(receipt["state"] == "starting" and receipt["run_id"], "Benchmark did not return a starting receipt")
    deadline = time.monotonic() + 12
    while time.monotonic() < deadline:
        result = http.data("/bench/api/run")
        require(result["run_id"] == receipt["run_id"], "The preview benchmark run changed")
        if result["state"] in {"completed", "failed"}:
            break
        time.sleep(0.2)
    require(result["state"] == "completed", f"Preview benchmark did not complete: {result.get('error') or result['state']}")
    require(all(result[key] == value for key, value in parameters.items()), "Benchmark ran with different parameters")
    require(result["acknowledged_requests"] == result["sent_requests"] > 0
            and result["acknowledged_samples"] == result["sent_samples"] > 0 and result["failed_requests"] == 0,
            "Preview benchmark did not confirm all submitted samples")
    require(math.isfinite(result["samples_per_second"]) and result["samples_per_second"] > 0
            and math.isfinite(result["p95_ack_ms"]) and result["p95_ack_ms"] > 0, "Preview benchmark metrics are missing")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("address")
    parser.add_argument("port", type=int)
    parser.add_argument("host")
    parser.add_argument("--routes-only", action="store_true")
    parser.add_argument("--live-smoke", action="store_true", help="run one tiny fixture through the loopback preview only")
    args = parser.parse_args()
    if args.live_smoke and (args.address, args.port, args.host) != ("127.0.0.1", 18080, "127.0.0.1:18080"):
        parser.error("--live-smoke requires the dedicated loopback preview on port 18080")
    http = Http(args.address, args.port, args.host)
    proof = verify_routes(http)
    if not args.routes_only:
        proof.update(verify_engine(http, Http("127.0.0.1", 19381, "127.0.0.1:19381")))
    if args.live_smoke:
        proof["preview_live_smoke"] = verify_live_smoke(http)
    print(json.dumps(proof, sort_keys=True))


if __name__ == "__main__":
    main()

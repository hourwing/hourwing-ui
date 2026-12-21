# Hourwing UI

[![Hourwing](brand/hourwing-og.png)](https://hourwing.com/)

Public web portal, structured benchmark report, and zero-dependency native cluster console for **[Hourwing](https://github.com/hourwing/hourwing)** — an open source time series database with single-node and cluster modes.

English | [简体中文](README.zh-CN.md)

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-0b6856.svg)](LICENSE)
[![CI](https://github.com/hourwing/hourwing-ui/actions/workflows/ci.yml/badge.svg)](https://github.com/hourwing/hourwing-ui/actions/workflows/ci.yml)

**Live Deployment:** [Portal](https://hourwing.com/) · [Benchmark Report](https://hourwing.com/bench/) · [Native Console](https://hourwing.com/console/) · [Grafana Explore](https://hourwing.com/grafana/explore)

---

## Quickstart: Run the Native Console Locally

### Option 1 — Bundled with Hourwing Docker Compose (Recommended)

In the [Hourwing](https://github.com/hourwing/hourwing) repository, `deploy/docker-compose/` bundles the home page, console, and read-only benchmark report alongside the three-node RF=2 cluster, Prometheus, and Grafana.

```bash
git clone https://github.com/hourwing/hourwing.git
cd hourwing/deploy/docker-compose
docker compose up -d --build --wait
# Open http://localhost:18381/console/#query and http://localhost:3000/d/hourwing-overview
```

[Home](http://localhost:18381/), [Benchmarks](http://localhost:18381/bench/), and [Console](http://localhost:18381/console/) stay local. The benchmark report uses checked-in results and cannot submit work to your cluster.

### Option 2 — Connect to an Hourwing HTTP endpoint

Point the Python 3 server at a running single node, query ingress or gateway. There is no Node build step.

```bash
git clone https://github.com/hourwing/hourwing-ui.git
cd hourwing-ui
python3 serve_console.py --hourwing-url http://127.0.0.1:9201 --port 18381
# Open http://127.0.0.1:18381/console/#query
```

For clusters with strict Bearer authentication (`require_route_key: true`), pass `--bearer-token-file /path/to/admin.token`.

---

## Pages & Entry Points

All pages support instant `EN / 中文` switching (including `?lang=en|zh`), enforce a strict `Content-Security-Policy` (no inline scripts or styles), and require zero frontend build step:

- [Home](https://hourwing.com/) shows the [10M-series audit](https://hourwing.com/#scale), [memory growth with 10× the history](https://hourwing.com/#history), the new-series write test, and [churn alerting freshness & pushdown](https://hourwing.com/#alerting). Switch between same-day and multi-day history and inspect the median or any of the three paired runs. Each experiment links to its source report.
  - Each workload ran separately. Check the [W1 report](https://github.com/hourwing/hourwing/blob/240885db28e6c7a5f6da20da67ec0b309375e7ea/docs/evidence/2026-12-18-w1-churn-baseline.md) and [receipts](https://github.com/hourwing/hourwing/blob/240885db28e6c7a5f6da20da67ec0b309375e7ea/docs/evidence/2026-12-18-w1-churn-baseline.json) under `w1a_verified`, `rebaseline_8d8dd6b8.compare`, `s3_w1bc_20261220` and `b3["48"]` (the chart takes the median of the per-pair increases), the [W3 churn-alerting report](https://github.com/hourwing/hourwing/blob/240885db28e6c7a5f6da20da67ec0b309375e7ea/docs/evidence/2026-12-20-w3-churn-alerts.md) and [receipts](https://github.com/hourwing/hourwing/blob/240885db28e6c7a5f6da20da67ec0b309375e7ea/docs/evidence/2026-12-20-w3-churn-alerts.json), the [W2c disk-bytes report](https://github.com/hourwing/hourwing/blob/240885db28e6c7a5f6da20da67ec0b309375e7ea/docs/evidence/2026-12-13-product-path-disk-bytes.md#6-w2c-paired-re-measurement-after-adaptive-leaf-catalog-fix-2026-12-20), the [W4 PromQL report](https://github.com/hourwing/hourwing/blob/240885db28e6c7a5f6da20da67ec0b309375e7ea/docs/evidence/2026-12-15-promql-p0.md#w4-closure-verification-2026-12-20), and the [W6 recovery report](https://github.com/hourwing/hourwing/blob/240885db28e6c7a5f6da20da67ec0b309375e7ea/docs/evidence/2026-12-13-rolling-upgrade.md#6-w6-recovery-under-sustained-load-2026-12-20).
- The home page also compares deployment modes and includes copyable quickstart commands. The replica simulation only changes the illustration. [Backfill measurements](https://hourwing.com/#memory) and [earlier comparisons](https://hourwing.com/#victoriametrics) cover memory during backfill, ingest, tenant isolation and disk usage.
- [Console](https://hourwing.com/console/#overview) shows active series, memory, and replica health by node. A single-node report shows the primary only. A cluster missing its secondary reports a problem. Select a tablet to inspect its lease, epoch, and committed positions. Open [Governance](https://hourwing.com/console/#governance) to inspect Top-N active series and new-series rates by tenant, product, metric, and label, plus windowed changing-label churn attribution (`/api/v1/status/cardinality`). Open [PromQL](https://hourwing.com/console/#query) to run `hourwing_self_up` on an engine with self-monitoring enabled.
- [Benchmarks](https://hourwing.com/bench/) reads the checked-in [evolution.json](evolution.json). Select a stage to inspect series distribution, or switch between p50 and p99. The download includes the engine revision, binary digest, request latencies, and each collection deadline.
- [Grafana](https://hourwing.com/grafana/) provides range queries on the hosted site. The standalone Python server hides this link.

The Python command above serves [Home](http://127.0.0.1:18381/), [Benchmarks](http://127.0.0.1:18381/bench/) and [PromQL](http://127.0.0.1:18381/console/#query) on one port. The first two pages load from static files. The console requires a reachable Hourwing instance. The optional sample writer is only available through a local benchmark backend with an isolated runner.

---

## Configuration & Deployment

### Native Console Proxy (`serve_console.py`)

| CLI Flag | Default | Description |
| --- | --- | --- |
| `--hourwing-url` | `http://127.0.0.1:9201` | Target Hourwing gateway or storage node HTTP URL. |
| `--listen` | `127.0.0.1` | Local bind address. |
| `--port` | `18381` | Local HTTP port serving `/console/`. |
| `--bearer-token-file` | *(optional)* | Path to a Bearer token file for strict-auth clusters. |

### Benchmark Backend Service (`server.py`)

`server.py` serves `/bench/` assets, `/bench/api/evolution`, and the optional isolated visitor acceptance runner (`/bench/api/run`):

| CLI Flag | Default | Description |
| --- | --- | --- |
| `--listen` | `127.0.0.1` | Private or loopback IPv4 bind address (public wildcard binds are rejected). |
| `--port` | `18381` | HTTP listen port behind Nginx. |
| `--engine-port` | `19381` | Local Hourwing HTTP port for optional demo sampling. |
| `--data-dir` | *(required)* | Existing dedicated data directory for the demo engine. |
| `--benchmark-engine-bin` | *(optional)* | Path to `hourwing` binary used to run isolated visitor small-sample acceptance tests. |
| `--no-sampling` | `false` | Serve the benchmark report without starting background demo sampling. |
| `--seed-once` | `false` | Write 10,000 synthetic demo series and exit. |

### Edge Gateway & HTTPS Topology

See **[deploy/LIGHTHOUSE_GATEWAY.md](deploy/LIGHTHOUSE_GATEWAY.md)** for the full separated edge-gateway architecture (Nginx TLS termination + static UI + independent external Prometheus/Grafana connected over private VPC or least-privilege SSH port-forwarding to the Hourwing storage cluster) and `deploy/nginx.conf.in` for reverse proxy headers and CSP rules.

---

## Local Verification & Tests

```bash
# Run the native tests with the current tablet engine from a sibling checkout
export HOURWING_TEST_ENGINE="$PWD/../hourwing/engine/target/debug/hourwing"
node test_console.cjs
# Run Python unit, release-packaging, rollback, and benchmark tests
python3 -m unittest test_ui_release.py test_http_rollback.py test_live_benchmark.py -v

# Check JavaScript syntax
node --check portal.js
node --check evolution.js
node --check console.js
```

The browser tests load local fixtures. Install the test runner separately and set the path to Chrome. The site has no runtime dependency on Playwright.

```bash
runner=$(mktemp -d)
npm install --prefix "$runner" --ignore-scripts --no-fund --no-audit --no-package-lock playwright-core@1.57.0
HOURWING_PLAYWRIGHT="$runner/node_modules/playwright-core" \
HOURWING_CHROMIUM="$(command -v google-chrome)" node deploy/test-ui.mjs
```

## License

Apache-2.0 — see [LICENSE](LICENSE).

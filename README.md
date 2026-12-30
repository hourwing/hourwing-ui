# Hourwing UI

[![Hourwing](brand/hourwing-og.png)](https://hourwing.com/)

Public web portal, structured benchmark report, and zero-dependency native cluster console for **[Hourwing](https://github.com/hourwing/hourwing)** — an open source time series database with single-node and cluster modes.

English | [简体中文](README.zh-CN.md)

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-0b6856.svg)](LICENSE)
[![CI](https://github.com/hourwing/hourwing-ui/actions/workflows/ci.yml/badge.svg)](https://github.com/hourwing/hourwing-ui/actions/workflows/ci.yml)

**Public Site:** [Home](https://hourwing.com/) · [Roadmap](https://hourwing.com/roadmap/) · [Blog](https://hourwing.com/blog/)

> The Native Console (`/console/`), local benchmark report (`/bench/`), and Grafana are local-only tools (via Docker Compose or `serve_console.py`) and are intentionally disabled on the public gateway.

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

- [Home](https://hourwing.com/) presents Hourwing's design pillars, the [2026-12-30 shared Linux Kubernetes cluster comparison](https://hourwing.com/#cluster-comparison) (backed by [cluster-comparison.json](cluster-comparison.json), with same-scale visual takeaways and an expandable full verification layer), [earlier single-host measurements archived by date](https://hourwing.com/#historical-archive), deployment modes, copyable quickstart commands, and an interactive RF=2 write durability illustration (the toggle changes the illustration only).
- [Roadmap](https://hourwing.com/roadmap/) renders the v0.1.0 Developer Preview delivery board, hourly/daily progress history, M1–M4 product roadmap across 11 global workstreams (`roadmap/data.json`), the shared [2026-12-30 cluster comparison](https://hourwing.com/roadmap/#cluster-comparison), and the dated [evidence timeline](https://hourwing.com/roadmap/#timeline).
- [Blog](https://hourwing.com/blog/) publishes bilingual engineering logs and storage internals deep dives.
- **Local Native Console** (`http://127.0.0.1:18381/console/#overview` when run locally) shows active series, memory, and replica health by node. A single-node report shows the primary only. A cluster missing its secondary reports a problem. Select a tablet to inspect its lease, epoch, and committed positions. Open `#governance` to inspect Top-N active series and new-series rates by tenant, product, metric, and label, plus windowed changing-label churn attribution (`/api/v1/status/cardinality`). Open `#query` to run `hourwing_self_up` on an engine with self-monitoring enabled.
- **Local Benchmark Report** (`http://127.0.0.1:18381/bench/` when run locally; returns `404` on the public gateway) reads the checked-in [evolution.json](evolution.json) single-host 3→6 expansion run.
- **Local Grafana** is bundled with Docker Compose (`http://localhost:3000/d/hourwing-overview`). The standalone Python server hides Grafana links.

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

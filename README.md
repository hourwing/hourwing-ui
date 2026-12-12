# Hourwing UI

Public web portal, structured benchmark report, and zero-dependency native cluster console for **[Hourwing](https://github.com/hourwing/hourwing)** — a strong-durability distributed time series database written in Rust.

English | [简体中文](README.zh-CN.md)

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-0b6856.svg)](LICENSE)
[![CI](https://github.com/hourwing/hourwing-ui/actions/workflows/ci.yml/badge.svg)](https://github.com/hourwing/hourwing-ui/actions/workflows/ci.yml)

**Live Deployment:** [Portal](https://hourwing.com/) · [Benchmark Report](https://hourwing.com/bench/) · [Native Console](https://hourwing.com/console/) · [Grafana Explore](https://hourwing.com/grafana/explore)

---

## Quickstart: Run the Native Console Locally

### Option 1 — Bundled with Hourwing Docker Compose (Recommended)

In the [Hourwing](https://github.com/hourwing/hourwing) repository, `deploy/docker-compose/` bundles the native console directly alongside the 3-node RF=2 cluster, Prometheus, and Grafana:

```bash
git clone https://github.com/hourwing/hourwing.git
cd hourwing/deploy/docker-compose
docker compose up -d --build --wait
# Open http://localhost:18381/console/ and http://localhost:3000/d/hourwing-overview
```

### Option 2 — Attach to Any Running Hourwing Node or Gateway (Zero Dependencies)

If you run Hourwing natively (single-process dev mode or a 3-host cluster), serve `/console/` directly with Python 3 (no Node/npm build step, no Docker required):

```bash
git clone https://github.com/hourwing/hourwing-ui.git
cd hourwing-ui
python3 serve_console.py --hourwing-url http://127.0.0.1:9201 --port 18381
# Open http://127.0.0.1:18381/console/
```

For clusters with strict Bearer authentication (`require_route_key: true`), pass `--bearer-token-file /path/to/admin.token`.

---

## Pages & Entry Points

All pages support instant `EN / 中文` switching (including `?lang=en|zh`), enforce a strict `Content-Security-Policy` (no inline scripts or styles), and require zero frontend build step:

- **`/` (`portal.html`, `portal.js`, `portal.css`)** — Project overview, required vs optional component architecture, durability contract & verification boundary, multi-mode deployment quickstart (Docker Compose / Binary / Kubernetes), architecture comparison, and live benchmark cards synced from `/bench/api/evolution`.
- **`/bench/` (`index.html`, `evolution.js`, `live.css`, `evolution.json`)** — Structured benchmark report comparing Hourwing vs VictoriaMetrics Cluster across 2M-series 60s post-cold-write ingest, write p99, CPU/RSS efficiency, prefilled 5m instant `sum()` & 10× multi-tenant isolation, 30-minute soak + live Retention TTL, SHA-256 evidence fingerprints, and an optional small-sample visitor acceptance run (`POST /bench/api/run`).
- **`/console/` (`console.html`, `console.js`, `console.css`)** — Zero-dependency native cluster console reading `/api/v1/status/cluster` and the isolated `hourwing-internal` self-monitoring scope directly to inspect Gateway/Storage roles, Raft consensus, RF=2 tablet placement, RouteKey cardinality, and live PromQL queries.
- **`/grafana/`** — Proxied to an independent external Prometheus + Grafana stack for live curves and anonymous read-only PromQL Explore (`/grafana/explore`).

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

## License

Apache-2.0 — see [LICENSE](LICENSE).

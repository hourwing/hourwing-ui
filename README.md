# Hourwing UI

Public web portal, structured benchmark report, and zero-dependency native cluster console for [Hourwing](https://hourwing.com/) — a strong-durability distributed time series database written in Rust.

## Pages & Entry Points

All pages are **English-First** with instant `EN / 中文` switching, strict `Content-Security-Policy` (no inline scripts or styles), and zero build step:

- **`/` (`portal.html`, `portal.js`, `portal.css`)** — Project overview, durability contract & verification boundary, deployment workflow preview, architecture comparison, and live benchmark cards synced from `/bench/api/evolution`.
- **`/bench/` (`index.html`, `evolution.js`, `live.css`, `evolution.json`)** — Structured benchmark report comparing Hourwing vs VictoriaMetrics Cluster across 2M-series 60s post-cold-write ingest, write p99, CPU/RSS efficiency, 5k-series instant PromQL & 10× multi-tenant isolation, 30-minute soak + live Retention TTL, SHA-256 evidence fingerprints, and an optional small-sample visitor acceptance run (`POST /bench/api/run`).
- **`/console/` (`console.html`, `console.js`, `console.css`)** — Zero-dependency native cluster console reading `/api/v1/status/cluster` and the isolated `hourwing-internal` self-monitoring scope directly to inspect Gateway/Storage roles, Raft consensus, RF=2 tablet placement, RouteKey cardinality, and live PromQL queries.
- **`/grafana/`** — Proxied to an independent external Prometheus + Grafana stack for live curves and anonymous read-only PromQL Explore (`/grafana/explore`).

## Local Preview & Verification

```bash
# Run unit & release packaging tests
python3 -m unittest test_ui_release.py test_http_rollback.py -v

# Check JavaScript syntax
node --check portal.js
node --check evolution.js
node --check console.js
```

## License

Apache-2.0 — see [LICENSE](LICENSE).

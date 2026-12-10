# Hourwing UI

**[Hourwing](https://github.com/hourwing/hourwing)** 的公开产品门户、结构化基准报告与零依赖原生集群控制台。

[English](README.md) | 简体中文

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-0b6856.svg)](LICENSE)
[![CI](https://github.com/hourwing/hourwing-ui/actions/workflows/ci.yml/badge.svg)](https://github.com/hourwing/hourwing-ui/actions/workflows/ci.yml)

**在线地址：** [产品首页](https://hourwing.com/) · [基准报告](https://hourwing.com/bench/) · [原生控制台](https://hourwing.com/console/) · [Grafana Explore](https://hourwing.com/grafana/explore)

---

## 页面与入口

所有页面均为 **English-First**，支持一键 `EN / 中文` 切换（支持 `?lang=en|zh`）、严格 `Content-Security-Policy`（零内联脚本/样式），且无需前端构建步骤：

- **`/`（`portal.html`、`portal.js`、`portal.css`）** — 产品介绍、持久化契约与验证边界、部署流程预览、架构对比，以及直接从 `/bench/api/evolution` 同步的基准卡片。
- **`/bench/`（`index.html`、`evolution.js`、`live.css`、`evolution.json`）** — Hourwing 与 VictoriaMetrics Cluster 的结构化对照报告（200 万序列冷写后 60 秒写入、p99、CPU/RSS、预填 5 分钟瞬时 `sum()` 与 10× 租户隔离、30 分钟长测与 Retention TTL、SHA-256 证据指纹及访客小样本验收 `POST /bench/api/run`）。
- **`/console/`（`console.html`、`console.js`、`console.css`）** — 零依赖原生集群控制台，直读 `/api/v1/status/cluster` 与 `hourwing-internal` 自监控租户，实时巡检 Gateway/Storage 角色、Raft 共识、RF=2 Tablet 分布、RouteKey 基数并执行 PromQL 查询。
- **`/grafana/`** — 反向代理至独立外部 Prometheus + Grafana 栈，提供实时长测曲线与匿名只读 PromQL Explore（`/grafana/explore`）。

---

## 配置与部署

- **`server.py` 后端参数**：支持 `--listen`（仅限回环/私网 IPv4）、`--port`、`--engine-port`、`--data-dir`、`--benchmark-engine-bin`、`--no-sampling`、`--seed-once`；详见 [README.md](README.md#configuration--deployment)。
- **公网网关与 HTTPS 架构**：参考 **[deploy/LIGHTHOUSE_GATEWAY.md](deploy/LIGHTHOUSE_GATEWAY.md)** 与 `deploy/nginx.conf.in`。

---

## 本地测试

```bash
python3 -m unittest test_ui_release.py test_http_rollback.py test_live_benchmark.py -v
node --check portal.js evolution.js console.js
```

## 许可证

采用 [Apache-2.0](LICENSE) 开源协议。

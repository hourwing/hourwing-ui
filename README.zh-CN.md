# Hourwing UI

**[Hourwing](https://github.com/hourwing/hourwing)** 的公开产品门户、结构化基准报告与零依赖原生集群控制台。

[English](README.md) | 简体中文

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-0b6856.svg)](LICENSE)
[![CI](https://github.com/hourwing/hourwing-ui/actions/workflows/ci.yml/badge.svg)](https://github.com/hourwing/hourwing-ui/actions/workflows/ci.yml)

**在线地址：** [产品首页](https://hourwing.com/) · [基准报告](https://hourwing.com/bench/) · [原生控制台](https://hourwing.com/console/) · [Grafana Explore](https://hourwing.com/grafana/explore)

---

## 快速启动本地原生控制台

### 方式一：随 Hourwing Docker Compose 一键启动（推荐）

[Hourwing](https://github.com/hourwing/hourwing) 主仓的 `deploy/docker-compose/` 已直接内置原生控制台，与 3 节点 RF=2 集群、Prometheus、Grafana 一起拉起：

```bash
git clone https://github.com/hourwing/hourwing.git
cd hourwing/deploy/docker-compose
docker compose up -d --build --wait
# 浏览器打开 http://localhost:18381/console/ 与 http://localhost:3000/d/hourwing-overview
```

### 方式二：零依赖独立挂接到任意 Hourwing 节点或网关

如果你是直接用二进制/源码启动的 Hourwing（单进程本地开发或三机集群），直接用 Python 3 运行内置代理脚本即可打开 `/console/`（无需 Node 构建、无需 Docker）：

```bash
git clone https://github.com/hourwing/hourwing-ui.git
cd hourwing-ui
python3 serve_console.py --hourwing-url http://127.0.0.1:9201 --port 18381
# 浏览器打开 http://127.0.0.1:18381/console/
```

如果目标集群开启了严格 Bearer 鉴权（`require_route_key: true`），追加 `--bearer-token-file /path/to/admin.token` 即可。

---

## 页面与入口

支持一键 `EN / 中文` 双语切换（及 `?lang=en|zh`）、严格 `Content-Security-Policy`（零内联脚本/样式），且无需前端构建步骤：

- **`/`（`portal.html`、`portal.js`、`portal.css`）** — 产品介绍、必选/可选组件架构图、持久化契约与验证边界、多形态安装部署指南（Docker Compose / 二进制 / Kubernetes）、架构对比，以及直接从 `/bench/api/evolution` 同步的基准卡片。
- **`/bench/`（`index.html`、`evolution.js`、`live.css`、`evolution.json`）** — Hourwing 与 VictoriaMetrics Cluster 的结构化对照报告（200 万序列冷写后 60 秒写入、p99、CPU/RSS、预填 5 分钟瞬时 `sum()` 与 10× 租户隔离、30 分钟长测与 Retention TTL、SHA-256 证据指纹及访客小样本验收 `POST /bench/api/run`）。
- **`/console/`（`console.html`、`console.js`、`console.css`）** — 零依赖原生集群控制台，直读 `/api/v1/status/cluster` 与 `hourwing-internal` 自监控租户，实时巡检 Gateway/Storage 角色、Raft 共识、RF=2 Tablet 分布、RouteKey 基数并执行 PromQL 查询。
- **`/grafana/`** — 反向代理至独立外部 Prometheus + Grafana 栈，提供实时长测曲线与匿名只读 PromQL Explore（`/grafana/explore`）。

---

## 配置与部署

- **本地控制台脚本 `serve_console.py`**：支持 `--hourwing-url`、`--listen`、`--port`、`--bearer-token-file`。
- **`server.py` 后端参数**：支持 `--listen`（仅限回环/私网 IPv4）、`--port`、`--engine-port`、`--data-dir`、`--benchmark-engine-bin`、`--no-sampling`、`--seed-once`；详见 [README.md](README.md#configuration--deployment)。
- **公网网关与 HTTPS 架构**：参考 **[deploy/LIGHTHOUSE_GATEWAY.md](deploy/LIGHTHOUSE_GATEWAY.md)** 与 `deploy/nginx.conf.in`。

---

## 本地测试

```bash
export HOURWING_TEST_ENGINE="$PWD/../hourwing/engine/target/debug/hourwing"
python3 -m unittest test_ui_release.py test_http_rollback.py test_live_benchmark.py -v
node --check portal.js && node --check evolution.js && node --check console.js
node test_console.cjs
```

## 许可证

采用 [Apache-2.0](LICENSE) 开源协议。

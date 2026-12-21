# Hourwing UI

[![Hourwing](brand/hourwing-og.png)](https://hourwing.com/)

**[Hourwing](https://github.com/hourwing/hourwing)** 的公开产品门户、结构化基准报告与零依赖原生集群控制台。

[English](README.md) | 简体中文

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-0b6856.svg)](LICENSE)
[![CI](https://github.com/hourwing/hourwing-ui/actions/workflows/ci.yml/badge.svg)](https://github.com/hourwing/hourwing-ui/actions/workflows/ci.yml)

**在线地址：** [产品首页](https://hourwing.com/) · [基准报告](https://hourwing.com/bench/) · [原生控制台](https://hourwing.com/console/) · [Grafana Explore](https://hourwing.com/grafana/explore)

---

## 快速启动本地原生控制台

### 方式一：随 Hourwing Docker Compose 一键启动（推荐）

[Hourwing](https://github.com/hourwing/hourwing) 主仓的 `deploy/docker-compose/` 已内置首页、原生控制台和只读压测报告。它们会随三节点双副本集群、Prometheus 和 Grafana 一起启动。

```bash
git clone https://github.com/hourwing/hourwing.git
cd hourwing/deploy/docker-compose
docker compose up -d --build --wait
# 浏览器打开 http://localhost:18381/console/#query 与 http://localhost:3000/d/hourwing-overview
```

[首页](http://localhost:18381/?lang=zh)、[压测报告](http://localhost:18381/bench/?lang=zh)和[控制台](http://localhost:18381/console/?lang=zh)都在本机。压测报告读取仓库中的实测记录，不会向你的集群提交压测任务。

### 方式二　连接已有的 Hourwing 查询入口

用 Python 3 启动本地服务，将它指向单机版的 HTTP 入口、集群查询节点或网关。无需安装 Node 或 Docker。

```bash
git clone https://github.com/hourwing/hourwing-ui.git
cd hourwing-ui
python3 serve_console.py --hourwing-url http://127.0.0.1:9201 --port 18381
# 浏览器打开 http://127.0.0.1:18381/console/#query
```

如果目标集群开启了严格 Bearer 鉴权（`require_route_key: true`），追加 `--bearer-token-file /path/to/admin.token` 即可。

---

## 页面与入口

支持一键 `EN / 中文` 双语切换（及 `?lang=en|zh`）、严格 `Content-Security-Policy`（零内联脚本/样式），且无需前端构建步骤：

- [首页](https://hourwing.com/?lang=zh)展示[千万序列校验](https://hourwing.com/?lang=zh#scale)、[历史序列增长 10 倍的内存对照](https://hourwing.com/?lang=zh#history)、新序列写入实测，以及[换代场景告警新鲜度与聚合下推](https://hourwing.com/?lang=zh#alerting)。切换同日或跨日，可以查看三轮中位数和每一轮的结果。每组数据都链接到对应的实验记录。
  - 各组测试分别运行。核对数字时，请查看 [W1 测试报告](https://github.com/hourwing/hourwing/blob/240885db28e6c7a5f6da20da67ec0b309375e7ea/docs/evidence/2026-12-18-w1-churn-baseline.md)和[原始数据](https://github.com/hourwing/hourwing/blob/240885db28e6c7a5f6da20da67ec0b309375e7ea/docs/evidence/2026-12-18-w1-churn-baseline.json)中的 `w1a_verified`、`rebaseline_8d8dd6b8.compare`、`s3_w1bc_20261220` 与 `b3["48"]`（内存图按轮计算增幅再取中位数），以及 [W3 告警实测报告](https://github.com/hourwing/hourwing/blob/240885db28e6c7a5f6da20da67ec0b309375e7ea/docs/evidence/2026-12-20-w3-churn-alerts.md)和[原始数据](https://github.com/hourwing/hourwing/blob/240885db28e6c7a5f6da20da67ec0b309375e7ea/docs/evidence/2026-12-20-w3-churn-alerts.json)、[W2c 磁盘占用报告](https://github.com/hourwing/hourwing/blob/240885db28e6c7a5f6da20da67ec0b309375e7ea/docs/evidence/2026-12-13-product-path-disk-bytes.md#6-w2c-paired-re-measurement-after-adaptive-leaf-catalog-fix-2026-12-20)、[W4 PromQL 报告](https://github.com/hourwing/hourwing/blob/240885db28e6c7a5f6da20da67ec0b309375e7ea/docs/evidence/2026-12-15-promql-p0.md#w4-closure-verification-2026-12-20)与 [W6 恢复报告](https://github.com/hourwing/hourwing/blob/240885db28e6c7a5f6da20da67ec0b309375e7ea/docs/evidence/2026-12-13-rolling-upgrade.md#6-w6-recovery-under-sustained-load-2026-12-20)。
- 首页还提供单机版和集群版部署说明、可复制的快速启动命令与双副本写入演示。演示只改变示意图。[回填实测](https://hourwing.com/?lang=zh#memory)和[早期对照](https://hourwing.com/?lang=zh#victoriametrics)分别展示历史回填内存，以及早期版本的写入、租户隔离和磁盘占用。
- [控制台](https://hourwing.com/console/?lang=zh#overview)按节点展示活跃序列、内存和副本健康度。单机版只展示主副本，集群缺少备副本时会告警。点选分片能看到租约、任期和提交水位。打开[Churn 治理](https://hourwing.com/console/?lang=zh#governance)可按租户、产品、指标、标签查看活跃序列与新序列速率 Top-N，以及窗口内变化标签的 Churn 归因（`/api/v1/status/cardinality`）。直接打开[查询页](https://hourwing.com/console/?lang=zh#query)会执行 `hourwing_self_up`。自监控需要在引擎上开启。
- [压测报告](https://hourwing.com/bench/?lang=zh)读取仓库中的 [evolution.json](evolution.json)。点选扩容阶段可查看序列分布，切换 P50 和 P99 可比较各阶段延迟。下载文件含源码提交、二进制校验和、逐请求耗时和每一轮的逾期记录。
- [Grafana](https://hourwing.com/grafana/) 提供独立的时间范围查询。只运行本地 Python 服务时隐藏此入口。

本地预览使用同一个 HTTP 端口。运行上面的 Python 命令后，打开[首页](http://127.0.0.1:18381/?lang=zh)、[压测页](http://127.0.0.1:18381/bench/?lang=zh)或[查询页](http://127.0.0.1:18381/console/?lang=zh#query)。前两个页面使用静态文件，控制台需要可访问的 Hourwing。写入验证仅在已配置隔离执行器的本地压测后端开放。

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

浏览器回归只使用本地数据。先安装 Playwright Core，设置 Chrome 可执行文件的路径，然后运行测试。应用运行时不依赖这些工具。

```bash
runner=$(mktemp -d)
npm install --prefix "$runner" --ignore-scripts --no-fund --no-audit --no-package-lock playwright-core@1.57.0
HOURWING_PLAYWRIGHT="$runner/node_modules/playwright-core" \
HOURWING_CHROMIUM="$(command -v google-chrome)" node deploy/test-ui.mjs
```

## 许可证

采用 [Apache-2.0](LICENSE) 开源协议。

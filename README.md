# Hourwing UI

广州数字 IP 提供原版 Prometheus 网页和时羽基准页。用 Prometheus 执行 PromQL，查看标签、序列和 TSDB 状态。用基准页查看已有 R2 对照和早期结果，或按指定节奏在共享广州机上运行一次独立的轻量实测。

## 广州入口

- [Prometheus 查询页](http://106.53.40.137/query) 可试用 `hourwing_demo_signal{instance="s0000"}`。
- [Prometheus TSDB Status](http://106.53.40.137/tsdb-status) 展示 Hourwing 的序列数、时间范围和四组基数排名。可直接打开或刷新。
- [时羽基准](http://106.53.40.137/bench/) 也可从 Prometheus 导航栏的 **Consoles** 打开。实测表单可配置序列数、上报间隔和时长，显示 Hourwing 确认的吞吐、批次 ACK P95、进度和错误。

Nginx 将 `/query`、`/tsdb-status` 网页和 PromQL 交给回环地址 `127.0.0.1:19090` 上的原版 Prometheus。Prometheus 使用 `read_recent: true` 从 `127.0.0.1:19381/api/v1/read` 读取演示数据，抓取任务为空。标签、标签值、序列、指标元数据以及 TSDB 状态 JSON 直接由 Hourwing 提供。

`GET /api/v1/status/tsdb` 提供状态页数据。`GET /api/v1/status/tsdb/blocks` 单独列出已持久化的 Hourwing part。原版状态页读取状态和 Prometheus 的 `/api/v1/features`。基准页由 `127.0.0.1:18382` 上的 UI 服务提供，实测状态与启动共用同源的 `GET` 和 `POST /bench/api/run`。

## 广州部署

查询服务使用 [官方 Prometheus 3.16.0 Linux amd64 发行包](https://github.com/prometheus/prometheus/releases/tag/v3.16.0)。`deploy/prometheus_release.py --verify ARCHIVE` 校验离线原包的大小和 SHA-256。首次安装查询服务时，以 root 运行 `deploy/install-prometheus.sh ARCHIVE`。

在已有独立 UI、查询和引擎服务的广州机上，以 root 从待发布的 UI 提交运行预览。引擎须支持回环动态端口、Prometheus Remote Read、标签发现和 TSDB 状态接口。

```sh
deploy/start-preview.sh
deploy/publish-http.sh stage
python3 -B deploy/verify-http.py 127.0.0.1 18080 127.0.0.1:18080 --live-smoke
```

预览使用回环 18080，下游 UI 使用 18083。复验核对 Prometheus 查询值和原始毫秒时间戳、标签发现、三种演示指标的 GAUGE 和说明，以及与引擎回环相符的 TSDB 数据。`--live-smoke` 只接受回环预览，在独立临时库中运行 1 条序列、1 秒间隔、2 秒时长。省略该选项只核验功能和路由。

预览通过后，用已核验的内网和弹性公网 IPv4 及 UI 完整提交 SHA 激活。发布会核对进程中的实际 UI 版本、引擎可执行文件、演示库目录和实测目录，再复验数字 IP 虚拟主机。

```sh
deploy/publish-http.sh activate PRIVATE_IPV4 EIP_IPV4 UI_GIT_COMMIT
deploy/publish-http.sh unstage
```

如需恢复，`deploy/publish-http.sh rollback` 会同时恢复前一版公网虚拟主机和 UI 发布。正式实测进程的 `TMPDIR` 是 `/var/lib/hourwing-live/benchmarks`，预览是 `/var/lib/hourwing-live/benchmarks-preview`。两者经已有挂载指向 `/data/hourwing/live/` 下对应的目录，每轮结束后清理自己的临时库。

## 本机运行

准备 Python 3.9 或更高版本，以及能在 `127.0.0.1:0` 启动并报告实际端口的时羽单机引擎。页面与实测执行器使用 Python 标准库。可用已构建的 `hourwing` 可执行文件启动。

```sh
python3 run_local.py --engine-bin /path/to/hourwing
```

打开 [本机基准页](http://127.0.0.1:18381/)。启动器把页面和专用引擎绑定在回环，默认端口分别是 18381 和 19381。首启在 `runtime/` 建立演示数据，Ctrl+C 退出后可复用。可通过 `--state-dir`、`--port` 和 `--engine-port` 为另一份实例指定独立目录和端口。执行器单测使用小型替身进程。

```sh
python3 -B -m unittest -v test_live_benchmark
```

## 数据来源

- 自动采样器每 15 秒更新 `hourwing_demo_signal` 与 `hourwing_host_load1`。随写入重报这两个指标以及历史 `hourwing_probe_value` 的 GAUGE 来源说明，供 Prometheus Metrics Explorer 展示。只停 `hourwing-live.service` 即可暂停采样，独立引擎继续提供查询。
- `benchmarks.json` 的 R2 主表来自 2026 年 11 月 24 日广州独立负载机和数据库机验证，记录 8、16、64 路确认吞吐、运行 60 秒后和重启后的占盘及双方 ACK 语义。折叠区保留早期基准、32 路和稳态内存采样。[引擎验收报告](https://github.com/hourwing/hourwing/blob/eac4519f828f180e318c48f19df0b293b6cbb956/engine/bench/RESULTS-2026-11-24.md)

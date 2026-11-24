# Hourwing UI

**Hourwing Live** 提供时羽的性能观察与写入演示。广州测试入口使用数字公网 IP 根路径打开原版 Prometheus 查询页，从导航栏的 **Consoles** 进入 Hourwing Live。性能观察页也可以在 macOS 或 Linux 上连接本机的时羽单机引擎。

## 广州部署

从 [Prometheus 查询页](http://106.53.40.137/) 执行 PromQL，从 [Hourwing Live](http://106.53.40.137/bench/) 查看性能、宿主机数据和写入回执。可以在 Prometheus 中试用 `hourwing_demo_signal{instance="s0000"}`。

Nginx 将 `/api/v1/query` 和 `/api/v1/query_range` 交给回环地址 `127.0.0.1:19090` 上的 Prometheus。Prometheus 的抓取任务为空，使用 `read_recent: true` 从 `127.0.0.1:19381/api/v1/read` 查询现有 Hourwing 演示数据。Nginx 将标签、标签值、序列和指标元数据查询直接交给 Hourwing。性能页及其 API 继续由 `127.0.0.1:18382` 上的 UI 服务提供。

部署使用 [官方 Prometheus 3.16.0 Linux amd64 发行包](https://github.com/prometheus/prometheus/releases/tag/v3.16.0)。`deploy/prometheus_release.py` 固定原始包的大小和 SHA-256，可在网络通畅的机器取包，也可用 `--verify ARCHIVE` 校验离线副本。

在已有独立 UI 和引擎服务的广州机上，以 root 从同一份 UI 仓库版本执行。UI 安装程序沿用运行中服务的启动参数和数据路径，重启后核对实际进程版本和数据目录。将 `UI_GIT_COMMIT` 替换为当前提交的完整 SHA，将 `ARCHIVE` 替换为已校验压缩包的路径。

```sh
deploy/install-demo.sh UI_GIT_COMMIT
deploy/install-prometheus.sh ARCHIVE
deploy/publish-http.sh stage
python3 -B deploy/verify-http.py 127.0.0.1 18080 127.0.0.1:18080
```

预览使用回环端口 18080。验收将真实的瞬时和范围查询结果同 Hourwing 的采样对照，并检查三种演示指标的 GAUGE 与 HELP。预览通过后，将 `PRIVATE_IPV4` 和 `EIP_IPV4` 替换为已核验的实例内网和弹性公网地址。

```sh
deploy/publish-http.sh activate PRIVATE_IPV4 EIP_IPV4
python3 -B deploy/verify-http.py PRIVATE_IPV4 80 EIP_IPV4
```

需要演示写入时，为验收脚本附加 `--write-sample 42.125`，同时核对 PromQL 查到的值和原始样本时间戳。若要恢复旧公网首页，运行 `deploy/publish-http.sh rollback`。

## 本机运行

准备 Python 3.9 或更高版本，以及兼容的时羽引擎。已验证的引擎提交为 `d9d14ab`，该版本的可执行文件名为 `cardinaldb`。页面服务仅使用 Python 标准库。

已有引擎可执行文件时，从本仓库运行以下命令。

```sh
python3 run_local.py --engine-bin /path/to/cardinaldb
```

如需构建相同版本的引擎，可在本仓库目录执行以下命令。该步骤需要引擎私有仓库的读取权限和 Rust 工具链。

```sh
git clone --branch codex/single-node-acceptance https://github.com/hourwing/hourwing.git ../hourwing-engine
git -C ../hourwing-engine switch --detach d9d14ab448e5525f8a8969d24c922386aa1cc298
cargo build --release --locked --manifest-path ../hourwing-engine/engine/Cargo.toml -p cardinaldb
python3 run_local.py --engine-bin ../hourwing-engine/engine/target/release/cardinaldb
```

启动器将页面和专用引擎绑定在本机回环地址，默认端口分别是 18381 和 19381。首次启动会在 `runtime/` 中创建演示数据库。按 Ctrl+C 停止服务，再次启动会打开同一份数据。可用 `--state-dir`、`--port` 和 `--engine-port` 为另一份实例指定独立目录和端口。[打开本机观察页](http://127.0.0.1:18381/)

## 页面里的数据

- 首次运行会预置一万条模拟序列。`s0000` 和实测的主机一分钟平均负载每 15 秒各更新一次。
- 访客可以向一条共享演示序列写入数值。页面等引擎确认后，按相同的毫秒时间戳读回并核对数值。
- 采样器随每批样本重报模拟信号、主机负载、访客写入三种 GAUGE 的来源说明，供 Prometheus Metrics Explorer 展示。停止 `hourwing-live.service` 会暂停定期写入，独立引擎服务继续运行。
- 页面展示已登记序列数、本次引擎启动后的确认点数、最近写入速度和数据目录的实际占盘。
- 基准主表使用 2026 年 11 月 24 日广州 R2 的 8、16、64 路确认吞吐、运行态和重启占盘。早期吞吐、32 路与内存采样单列在折叠区。页面读取仓库中的 `benchmarks.json` 快照。[引擎验收报告](https://github.com/hourwing/hourwing/blob/eac4519f828f180e318c48f19df0b293b6cbb956/engine/bench/RESULTS-2026-11-24.md)

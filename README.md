# Hourwing UI

**Hourwing Live** 是时羽的实时观察页，公开站点域名为 `live.hourwing.com`。同一套页面也可以在 macOS 或 Linux 上连接本机的时羽单机引擎。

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
- 页面展示已登记序列数、本次引擎启动后的确认点数、最近写入速度和数据目录的实际占盘。
- 基准表取自 2026 年 11 月 23 日至 24 日的 Linux 单机对照实验，使用仓库中的 `benchmarks.json` 快照。引擎仓库记录了 8、16、64 路并发的逐项数据。[引擎验收报告](https://github.com/hourwing/hourwing/blob/bf77eede26faf2d151966968c62a4343e101ff52/engine/bench/RESULTS-2026-11-24.md)

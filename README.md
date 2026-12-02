# Hourwing UI

广州演示站提供原版 Prometheus 网页和时羽基准页。单机 Rust 引擎 Hourwing 执行 PromQL，并提供标签、序列和 TSDB 状态。基准页收录公开报告，也可以在广州固定机上启动一轮独立的持续读写测试。

## 广州入口

将下列地址中的 `EIP_IPV4` 替换为部署时配置的公网 IPv4。

- Prometheus 查询页 `http://EIP_IPV4/query` 可试用 `hourwing_demo_signal{instance="s0000"}`。
- Prometheus TSDB Status `http://EIP_IPV4/tsdb-status` 展示 Hourwing 的序列数、时间范围和四组基数排名。可直接打开或刷新。
- 时羽基准 `http://EIP_IPV4/bench/` 也可从 Prometheus 导航栏的 **Consoles** 打开。在同一页可启动实测或阅读公开基准报告 `http://EIP_IPV4/bench/report-2026-11-24.html`。

标准长测默认每 15 秒上报 10 万条序列，持续 1 小时，使用 4 个写入线程和 1 个独立查询线程。可选 30 秒上报及 3 或 6 小时的时长，写入和查询并发分别可调。默认配置计划写入 2,400 万点。页面把计划点数与实际发送、收到 HTTP 204 确认以及缺少的点数分别列出。

每轮使用独立的 Hourwing 临时库。查询线程按已确认的批次校验最近一小时的实例曲线、服务请求速率、标签值和序列发现。新库的实际历史覆盖时长从首笔到末笔已确认样本计算。页面同时显示写查 P95/P99、引擎和负载进程的资源采样、运行及重启后的占盘，以及重启后的抽样读回结果。选择“小样本验收”可先验证整条路径。固定机上的访客实测与报告中使用独立负载机的 R2 对照各有自己的测试条件。

Nginx 从发布目录提供原版 Prometheus 3.16.0 网页、脚本和字体。浏览器通过同源的 `/api/v1/` 调用 `127.0.0.1:19381` 上的 Hourwing，执行查询、语法分析和格式化，并读取标签、指标元数据和服务器状态。TSDB 页面使用 `/api/v1/status/tsdb`，持久化 part 可从 `/api/v1/status/tsdb/blocks` 查看。读写入口、导出、管理和重载接口仅供内部使用。

基准页由 `127.0.0.1:18382` 上的 `hourwing-live.service` 提供，实测状态与启动共用同源的 `GET` 和 `POST /bench/api/run`。数字 IP 的 Host 限制及实测 POST 的 Origin、方法和请求体限制由 Nginx 和基准服务共同执行。

## 离线打包

`deploy/prometheus-ui/` 随 UI 提交发布。其中的原版文件来自 [官方 Prometheus 3.16.0 Linux amd64 发行包](https://github.com/prometheus/prometheus/releases/tag/v3.16.0)。提取器只填充官方 HTML 的五个服务端占位符，脚本、样式、字体、图标及上游许可证保留原始内容。Codicon 的 CC BY 4.0 许可证也随包提供。[Codicons 许可证](https://github.com/microsoft/vscode-codicons/blob/main/LICENSE)

部署、重启和重装所需的静态文件都在 Git 提交内。发布包仅需分发该 UI 提交，可用 `git archive --format=tar.gz --output=/tmp/hourwing-ui.tar.gz UI_GIT_COMMIT` 生成。每次发布校验完整文件清单和 SHA-256。

已有官方离线包时，可用 Python 3.9+ 和 Go 工具链直接复建并比对。提取过程只读 Linux 二进制的嵌入文件表，可在 macOS 执行。

```sh
python3 -B deploy/prometheus_static.py --verify
python3 -B deploy/prometheus_static.py --extract /path/to/prometheus-3.16.0.linux-amd64.tar.gz /tmp/prometheus-ui-reproduced
diff -r deploy/prometheus-ui /tmp/prometheus-ui-reproduced
```

## 广州部署

在固定广州机上，以 root 从待发布的 UI 提交执行。需要 Nginx、已运行的 `hourwing-live.service` 和监听 `127.0.0.1:19381` 的 `hourwing-live-engine.service`。引擎应支持原生 PromQL、语法、元数据、标签发现和状态接口。

```sh
deploy/start-preview.sh
deploy/publish-http.sh stage
python3 -B deploy/verify-http.py 127.0.0.1 18080 127.0.0.1:18080
```

预览使用回环 18080，下游基准服务使用 18083。HTTP 验收核对原版各页面的直达与刷新、静态文件指纹、字体和许可证、查询值和原始毫秒时间戳、语法、标签发现、指标元数据、TSDB 状态及访问限制。需要验证实测执行器时，可追加 `--live-smoke`，一次只在该回环预览的独立临时库写入 1 条序列，间隔 1 秒，持续 2 秒。

预览通过后，用已核验的内网和弹性公网 IPv4 及 UI 完整提交 SHA 激活。

```sh
deploy/publish-http.sh activate PRIVATE_IPV4 EIP_IPV4 UI_GIT_COMMIT
deploy/publish-http.sh unstage
```

发布将静态文件安装到 `/opt/hourwing/ui-releases/UI_GIT_COMMIT/prometheus-ui`。Nginx 直接引用该目录。安装脚本检查运行中的引擎二进制、演示库实际目录、基准进程的 `TMPDIR` 和发布 SHA。激活失败时自动恢复当前公网配置和 UI。成功发布后，`deploy/publish-http.sh rollback` 可恢复上一个 UI 发布和对应的 Nginx 配置。首次静态发布的手动回退继续使用已验证的静态页面和 Hourwing API，并恢复上一版基准服务。发布和回退共用部署锁，不搬迁数据库。Nginx、引擎和基准服务各自可独立重启，静态版本上线后的验证使用以上 HTTP 验收命令。

每个发布目录自带公开报告和 `benchmarks.json`。Nginx 和基准服务直接使用 `/opt/hourwing/ui-releases/UI_GIT_COMMIT`，`/opt/hourwing/ui-current` 指向已激活的版本。更新报告或其 JSON 数据时，提交后按上面的预览和 `activate` 流程发布新版本。激活会重启基准服务，正在进行的实测会中断。

首次迁移前，线上 Nginx 可能仍从 `ui-sources` 提供报告和 JSON。首次激活新版本时，旧配置会被保存到回退包。确认线上配置和回退包都已改用发布目录后，才可以清理旧源码目录。

云盘挂载在 `/data/hourwing`，程序放在 `/opt/hourwing`。正式引擎和采样服务通过兼容路径访问 `/data/hourwing/live/db`。实测进程的 `TMPDIR=/var/lib/hourwing-live/benchmarks` 对应 `/data/hourwing/live/benchmarks/production`。预览使用独立 DynamicUser 和 `StateDirectory=hourwing-live-preview`，进程内 `TMPDIR=/var/lib/hourwing-live-preview` 对应 `/data/hourwing/live/benchmarks/preview`。构建和测试目录放在 `/data/hourwing/build`。每轮实测结束后清理自己的临时库。

## 本机离线预览

准备 Python 3.9+、Nginx 和支持原生 PromQL API 的 `hourwing` 二进制。先创建本机专用目录，再启动引擎及基准服务。首次运行会在隔离目录生成演示数据。

```sh
preview=$(mktemp -d)
mkdir -p "$preview/benchmarks" "$preview/logs"
TMPDIR="$preview/benchmarks" python3 -B run_local.py --engine-bin /path/to/hourwing \
  --state-dir "$preview/state" --port 18083
```

在另一个终端，使用上一步的目录启动仅监听回环的 Nginx。

```sh
preview=/path/to/the/same/preview-directory
deploy/publish-http.sh render-preview > "$preview/site.conf"
cat > "$preview/nginx.conf" <<'NGINX'
pid nginx.pid;
error_log stderr;
events {}
http { include site.conf; }
NGINX
nginx -p "$preview/" -c "$preview/nginx.conf" -g 'daemon off;'
```

打开 [本机 PromQL 查询页](http://127.0.0.1:18080/query)、[TSDB 状态](http://127.0.0.1:18080/tsdb-status)或[基准页](http://127.0.0.1:18080/bench/)。首次运行的本机演示库只含模拟序列和负载监测样本，HTTP 验收使用 `--local-fixture`。两项进程均可用 Ctrl+C 停止，隔离数据可供下一次预览复用。

已安装 Node.js、Playwright 和 Chromium 时，可自动复验原版浏览器交互。脚本只允许访问指定站点，检查查询表、图、格式化、语法树、元数据、各状态页、字体及 Consoles 链接。可用 `HOURWING_PLAYWRIGHT` 指定已有 Playwright 包路径，用 `HOURWING_CHROMIUM` 指定已有浏览器的可执行文件。

```sh
python3 -B deploy/verify-http.py 127.0.0.1 18080 127.0.0.1:18080 --local-fixture
node deploy/verify-browser.mjs http://127.0.0.1:18080
python3 -B -m unittest -v test_live_benchmark
```

## 数据来源

- 自动采样器每 15 秒更新 `hourwing_demo_signal` 与 `hourwing_host_load1`。随写入重报这两个指标以及历史 `hourwing_probe_value` 的 GAUGE 来源说明，供 Prometheus Metrics Explorer 展示。只停 `hourwing-live.service` 即可暂停采样，独立引擎继续提供查询。
- `benchmarks.json` 的 R2 主表来自 2026 年 11 月 24 日广州独立负载机和数据库机验证，记录 8、16、64 路确认吞吐、运行 60 秒后和重启后的占盘及双方 ACK 语义。折叠区保留早期基准、32 路和稳态内存采样。[引擎验收报告](https://github.com/hourwing/hourwing/blob/eac4519f828f180e318c48f19df0b293b6cbb956/engine/bench/RESULTS-2026-11-24.md)

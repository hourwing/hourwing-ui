"use strict";

const I18N = {
  zh: {
    page_title: "Hourwing — 双盘落盘再确认的分布式时序数据库（Rust）",
    nav_home: "首页",
    nav_bench: "压测报告",
    nav_grafana: "真实数据 (Grafana)",
    nav_console: "控制台",
    hero_kicker: "RUST 分布式时序数据库 · 单二进制 · RF=2 同步落盘确认",
    hero_title: "双盘落盘再确认的分布式时序数据库",
    hero_lead:
      "面向 Prometheus 与 Grafana 生态的单二进制 Rust 时序数据库：每批写入均在主备双副本完成 WAL 持久化后再返回 HTTP 204，内置原生 PromQL 引擎与多租户隔离，可单机一体部署或按需拆分无状态网关与存储节点。",
    cta_bench: "查看性能与可靠性证据",
    cta_console: "体验在线控制台",
    cta_quick: "30 秒快速开始",
    badge_license: "Apache-2.0 · GitHub 已开源 ↗",
    badge_promql: "PromQL 3.16.0 官方语料 2,434 / 2,434 (100%)",
    badge_role: "按需存算分离 (--role=all|gateway|storage)",
    badge_tla: "TLA+ / TLC + 23,000 故障种子仿真",
    kpi1_label: "200 万序列 · 冷写后 60 秒平均吞吐",
    kpi1_delta: "完整 60s 窗口较 VM v1.158.0 高 +23.2%（后 30s 子窗 504.3k vs VM 574.7k/s）",
    kpi2_label: "同 60 秒窗口写入尾延迟 p99",
    kpi2_delta: "较 VM (3,462.9 ms) 降低约 91.3% · 3/3 轮写入 0 错误",
    kpi3_label: "5k 序列瞬时 sum() 聚合 & 10× 隔离",
    kpi3_delta: "预填 5m 历史 /api/v1/query 瞬时聚合快 VM 4.28× · 10× 邻居冲击 1.072×",
    kpi4_label: "60 秒窗口末 CPU 与内存效率",
    kpi4_delta: "6.80 µs/点 · 窗口末 RSS 4.28 GiB（较 VM 4.90 GiB 省 12.7%）",
    arch_kicker: "ARCHITECTURE & COMPONENTS",
    arch_title: "组件拓扑：核心必选与按需可选一览",
    arch_more: "查看逐轮证据与 SHA-256 指纹 →",
    svg_leg_req: "必选 — 核心单二进制（3 节点 RF=2 集群）",
    svg_leg_opt: "可选 — 同二进制扩容与运维组件",
    svg_leg_ext: "外部生态 — 复用现有监控栈",
    svg_bypass: "一体化模式（--role=all）：客户端直连存储节点，无需额外部署无状态网关",
    cm_h_comp: "组件",
    cm_h_req: "必选 / 可选",
    cm_h_what: "职责说明",
    cm_h_when: "适用时机",
    req_required: "必选",
    req_prod: "生产必选",
    req_optional: "可选",
    req_external: "外部生态",
    cm_r1_what: "核心单一 Rust 二进制：内嵌 OpenRaft 控制面、PacificA RF=2 双盘 WAL fdatasync、32 Tablet、按租户隔离 L0/L1 合并、PromQL 引擎与原子 Retention TTL。",
    cm_r1_when: "始终必选。生产跨三台独立主机/磁盘部署实现 RF=2 高可用；本地开发可用 --tablet-cluster-dir 单进程启动。",
    cm_r2_what: "内置 hourwing cert 子命令，生成集群 CA 与各节点/网关的双向 TLS 1.3 证书，加密节点间 RPC 通信。",
    cm_r2_when: "多进程集群必选（Docker Compose 自动签发；单进程本地开发模式无需配置）。",
    cm_r3_what: "同一二进制、零本地盘、零 Raft 投票：负责 HTTP 接入、RouteKey 租户路由、严格 Bearer RBAC 鉴权与分布式 PromQL 扇出汇聚。",
    cm_r3_when: "初期小规模可省掉（--role=all 直接承接 HTTP）；查询并发升高或需要存算隔离扩容时按需增加。",
    cm_r4_what: "零外部依赖的静态控制台与内置 CLI，直读 /api/v1/status/cluster 与隔离的 hourwing-internal 自监控租户。",
    cm_r4_when: "推荐用于日常巡检与故障排查，不依赖外部 Prometheus，避免循环依赖。",
    cm_r5_what: "现有采集器推送 Remote Write 1.0/2.0，看板/告警执行 PromQL，并可选用独立外部 Prometheus 抓取 /metrics。",
    cm_r5_when: "直接复用团队现有 Prometheus / OTel 与 Grafana（Docker Compose 中已预置联动体验）。",
    p1_title: "RF=2 同步 WAL 确认，不以异步 ACK 换数字",
    p1_desc:
      "采用嵌入式 OpenRaft 控制面与 PacificA 主备复制协议：每批写入必须在主备双副本完成共享 WAL 组提交与 fdatasync 后才返回 HTTP 204；缺少第二个可持久化副本时按 fail-closed 拒绝写入，避免静默降级为内存确认。",
    p2_title: "一等公民 RouteKey 多租户隔离",
    p2_desc:
      "通过 /r/<tenant>、X-Hourwing-Route-Key 或 X-Scope-OrgID 在 L0 分段、L1 单作用域块与自适应合并层物理隔离租户；在预填 5m 历史的同机实测中，邻居写入增至 10× 时，受影响租户瞬时 sum() 查询 p99 从 12.86 升至 13.79 ms（1.072×），写入 p99 从 16.08 升至 20.60 ms（1.281×）。",
    p3_title: "官方 PromQL 3.16.0 求值语料 100% 通过",
    p3_desc:
      "通过 Prometheus 3.16.0 官方 PromQL 求值测试语料 2,434 / 2,434 项（0 跳过、0 差异、23,312 项逐点断言），支持分布式局部聚合与 rate() 下推，以及指数桶 / 自定义桶原生直方图（RW1 + RW2）。",
    p4_title: "单二进制按需存算分离 + 独立自监控",
    p4_desc:
      "同一二进制支持 --role=all|gateway|storage 灵活拆解无状态网关与存储节点；内置隔离租户 hourwing-internal、hourwing status CLI、原生 /console/ 与 --retention-period 原子回收，零外部强依赖。",
    contract_kicker: "DURABILITY CONTRACT & VERIFICATION BOUNDARY",
    contract_title: "持久化契约、基准部署方式与已验证故障范围",
    c1_t: "1. 产品协议与一致性契约",
    c1_d: "写入在主备双副本完成 WAL fdatasync 后返回 HTTP 204；已确认样本从主节点入口立即可读，切换主备时通过 Raft Lease Fencing 隔离旧主；当第二个可持久化副本不可用时 fail-closed 拒绝写入。",
    c2_t: "2. 当前基准测试部署口径",
    c2_d: "公开的 VictoriaMetrics 对照与 30 分钟长测均运行在单台 4 vCPU / 16 GiB Linux 主机同盘环境（3 个逻辑节点控制变量对照）。同机多目录或本地 Docker 卷不代表独立物理磁盘故障域。",
    c3_t: "3. 已验证故障模型与下一步",
    c3_d: "当前已公开验证：TLA+/TLC 形式化模型检验、23,000 种子故障仿真，以及真实三节点进程 SIGKILL / SIGTERM 与原盘重启恢复零丢数；跨物理机断电、永久失盘与广域网络分区将在独立三机集群阶段公开验证。",
    quick_kicker: "QUICKSTART & DEPLOYMENT",
    quick_title: "快速安装与部署：Docker Compose / 二进制 / Kubernetes",
    download_json: "下载结构化基准结果 JSON ↓",
    quick_desc:
      "Apache-2.0 源码已在 GitHub（github.com/hourwing/hourwing）开放，多平台预编译包与 GHCR 镜像将随 v0.1.0 发布。可按场景切换：Docker Compose 30 秒体验本地 3 节点 RF=2 集群（单机 3 独立卷仅用于体验，不等同物理三盘故障域）、二进制/源码启动单进程本地开发或三机 mTLS 集群，或参考 Kubernetes StatefulSet + 无状态网关编排。",
    tab_compose: "Docker Compose",
    tab_binary: "二进制 / 源码",
    tab_k8s: "Kubernetes",
    quick_config_link: "完整配置与 mTLS 手册 ↗",
    code1_title: "1. 克隆仓库并启动本地 3 节点 RF=2 集群 + 原生控制台 + Grafana",
    code2_title: "2. 跨节点查回、容器内 CLI 巡检与单节点强停恢复",
    code3_title: "1. 编译单二进制并零配置启动单进程本地开发模式",
    code4_title: "2. 生产三机 Peer mTLS 集群与按需存算分离部署",
    code5_title: "1. 存储层 StatefulSet（3 副本独立 PVC + mTLS）",
    code6_title: "2. 无状态计算/查询网关 Deployment（水平扩缩容）",
    copy_btn: "复制",
    copied_btn: "已复制",
    cmp_kicker: "POSITIONING",
    cmp_title: "与主流时序方案的核心取舍对比",
    col_dim: "维度",
    row1_k: "写入确认与持久语义",
    row1_hw: "RF=2 双副本同步 WAL fdatasync 后返回 HTTP 204；缺副本 fail-closed 拒写",
    row1_vm: "默认异步内存缓冲确认（可选 RF=2 复制，非双副本同步 fsync 确认）",
    row1_mimir: "Classic 模式为 Ingester 多数内存确认 + 对象存储异步刷盘；Ingest-Storage 模式依赖 Kafka 持久化",
    row1_thanos: "按 Hashring 复制确认（官方文档 RF=2 默认写入 quorum=1，RF=3 为 quorum=2）+ 异步上传对象存储",
    row2_k: "部署形态与存算分离",
    row2_hw: "单二进制按需分离（--role=all 一体化，或 gateway 无状态扩容 + storage 专用存储）",
    row2_vm: "vminsert / vmstorage / vmselect 三个独立二进制",
    row2_mimir: "多微服务 + 对象存储 + Memberlist（可选 Kafka）",
    row2_thanos: "Receive / Querier / Store Gateway / Compactor 多组件 + 对象存储",
    row3_k: "PromQL 兼容性",
    row3_hw: "Prometheus 3.16.0 官方求值语料 100%（2,434/2,434，0 跳过）+ 原生直方图",
    row3_vm: "MetricsQL（高兼容，但部分边界与原生 PromQL 语义不同）",
    row3_mimir: "复用上游 Prometheus PromQL 引擎",
    row3_thanos: "复用上游 Prometheus PromQL 引擎",
    row4_k: "多租户隔离",
    row4_hw: "RouteKey 物理分片 + 独立合并（v8 · 10× 突发下瞬时查询 p99 1.072×，写入 p99 1.281×）",
    row4_vm: "按 AccountID 区分数据，底层共享存储合并队列",
    row4_mimir: "按 X-Scope-OrgID 隔离块、Ingester 限流与配额",
    row4_thanos: "按 THANOS-TENANT 头隔离 TSDB 与软/硬租户路由",
    row5_k: "同机实测（2M 序列冷写后 60s 窗 / 4 vCPU）",
    row5_hw: "529.5k/s（后 30s 504.3k）· 写 p99 301.9 ms · 5k 瞬时查询 12.86 ms · 4.28 GiB",
    row5_vm: "429.7k/s（后 30s 574.7k）· 写 p99 3,462.9 ms · 5k 瞬时查询 55.08 ms · 4.90 GiB",
    row5_mimir: "面向大规模云集群部署（本次 4 vCPU 单机对照未纳入）",
    row5_thanos: "面向多集群对象存储汇聚（本次 4 vCPU 单机对照未纳入）",
    exp_kicker: "EXPLORE LIVE",
    exp_title: "在线体验与公开证据",
    exp1_t: "完整性能压测报告",
    exp1_d: "查看 200 万序列写入、5k 瞬时 PromQL 查询、10× 多租户隔离、30 分钟长测（99.35% 成功 / 0.58% 503 / 0.07% 故障窗错）与 SHA-256 指纹。",
    exp1_cta: "进入 /bench/ →",
    exp2_t: "真实数据与 PromQL 探索 (Grafana)",
    exp2_d: "由独立外部 Prometheus + Grafana 承载 30 分钟长测原始曲线、TTL 占盘收敛图、实时节点抓取与交互式 PromQL Explore。",
    exp2_cta: "打开 /grafana/ →",
    exp3_t: "Hourwing 原生管理控制台",
    exp3_d: "零外部依赖实时巡检 Gateway/Storage 存算拓扑、Raft 共识、RF=2 Tablet 水位、RouteKey 租户与内置自监控指标。",
    exp3_cta: "进入 /console/ →",
  },
  en: {
    page_title: "Hourwing — Distributed TSDB Where Every Write ACK Is Dual-Disk Durable",
    nav_home: "Home",
    nav_bench: "Benchmarks",
    nav_grafana: "Live Data (Grafana)",
    nav_console: "Console",
    hero_kicker: "DISTRIBUTED TSDB IN RUST · SINGLE BINARY · SYNCHRONOUS RF=2 WAL ACK",
    hero_title: "A Distributed TSDB Where Every Write ACK Is Dual-Disk Durable",
    hero_lead:
      "A single-binary Rust time series database for Prometheus and Grafana: every write returns HTTP 204 only after both primary and secondary replicas durably persist their WAL, with native PromQL, multi-tenant isolation, and optional compute/storage role separation.",
    cta_bench: "View Benchmarks & Reliability",
    cta_console: "Open Live Console",
    cta_quick: "30s Quickstart",
    badge_license: "Apache-2.0 · Open Source on GitHub ↗",
    badge_promql: "PromQL 3.16.0 Official Eval Corpus 2,434 / 2,434 (100%)",
    badge_role: "Optional Role Split (--role=all|gateway|storage)",
    badge_tla: "TLA+ / TLC + 23,000-Seed Fault Simulation",
    kpi1_label: "2M-Series 60s Post-Cold-Write Avg Ingest",
    kpi1_delta: "+23.2% vs VM v1.158.0 across full 60s window (trailing 30s sub-window: 504.3k vs VM 574.7k/s)",
    kpi2_label: "60s Window Write Tail Latency (p99)",
    kpi2_delta: "91.3% lower than VM (3,462.9 ms) · 0 write errors (3/3 blocks)",
    kpi3_label: "5k-Series Instant sum() & 10× Isolation",
    kpi3_delta: "Prefilled 5m instant /api/v1/query 4.28× faster than VM · 1.072× under 10× surge",
    kpi4_label: "End-of-Window CPU & Memory Efficiency",
    kpi4_delta: "6.80 µs/sample · 4.28 GiB RSS at window end (12.7% below VM 4.90 GiB)",
    arch_kicker: "ARCHITECTURE & COMPONENTS",
    arch_title: "Component Topology: What Is Required vs Optional",
    arch_more: "Inspect per-round receipts & SHA-256 fingerprints →",
    svg_leg_req: "REQUIRED — Core single binary (3-node RF=2 cluster)",
    svg_leg_opt: "OPTIONAL — Same-binary scale-out & ops UI",
    svg_leg_ext: "EXTERNAL — Existing ecosystem (BYO)",
    svg_bypass: "Converged mode (--role=all): clients connect directly to Storage nodes — no separate Gateway required",
    cm_h_comp: "Component",
    cm_h_req: "Requirement",
    cm_h_what: "What It Does",
    cm_h_when: "When You Need It",
    req_required: "Required",
    req_prod: "Required in Prod",
    req_optional: "Optional",
    req_external: "External (BYO)",
    cm_r1_what: "Core single Rust binary: embedded OpenRaft consensus, PacificA RF=2 dual-disk WAL fdatasync, 32 tablets, per-scope L0/L1 compaction, PromQL engine, and manifest-atomic Retention TTL.",
    cm_r1_when: "Always. Deploy 3 nodes across independent disks/hosts for RF=2 HA, or 1 process with --tablet-cluster-dir for local dev.",
    cm_r2_what: "Built-in hourwing cert subcommand generating a cluster CA plus per-node and gateway mutual-TLS 1.3 certificates for encrypted inter-node RPCs.",
    cm_r2_when: "Required for multi-process clusters (auto-provisioned in Docker Compose; not needed in single-process dev mode).",
    cm_r3_what: "Same binary with zero disk and zero Raft voting: handles HTTP ingress, RouteKey routing, strict Bearer RBAC, and distributed PromQL fanout.",
    cm_r3_when: "Skip when starting simple (--role=all handles HTTP directly); add when scaling query concurrency or isolating compute from storage.",
    cm_r4_what: "Zero-dependency static web UI and built-in CLI inspecting /api/v1/status/cluster and isolated hourwing-internal self-monitoring metrics.",
    cm_r4_when: "Recommended for day-2 ops and troubleshooting without circular dependency on external Prometheus.",
    cm_r5_what: "Metric scrapers pushing Remote Write 1.0/2.0, dashboards/alerting querying PromQL, and optional independent external Prometheus scraping /metrics.",
    cm_r5_when: "Bring your existing Prometheus/OTel & Grafana stack (bundled pre-wired in Docker Compose for instant local evaluation).",
    p1_title: "Synchronous RF=2 WAL ACK, Never Async Memory Buffering",
    p1_desc:
      "Built on embedded OpenRaft control plane and PacificA primary-backup replication: every batch returns HTTP 204 only after both replicas complete shared WAL group commit and fdatasync. When a second durable replica is unavailable, writes fail closed rather than silently degrading.",
    p2_title: "First-Class RouteKey Tenant Isolation",
    p2_desc:
      "Tenants routed via /r/<tenant>, X-Hourwing-Route-Key, or X-Scope-OrgID receive physically isolated L0 sections, single-scope L1 parts, and independent compaction. On a prefilled 5m history same-host benchmark, a 10× neighbor surge moved instant sum() p99 from 12.86 to 13.79 ms (1.072×) and write p99 from 16.08 to 20.60 ms (1.281×).",
    p3_title: "100% Pass Rate on Official PromQL 3.16.0 Eval Corpus",
    p3_desc:
      "Passes 2,434 / 2,434 tests in the upstream Prometheus 3.16.0 PromQL evaluation suite (0 skipped, 0 diffs, 23,312 value assertions), with distributed local pushdown and exponential + custom-bucket native histograms (RW1 & RW2).",
    p4_title: "Single-Binary Role Separation + Self-Monitoring",
    p4_desc:
      "One binary runs --role=all, stateless --role=gateway (zero disk), or dedicated --role=storage. Includes built-in hourwing-internal self-monitoring, hourwing status CLI, native /console/, and manifest-atomic --retention-period TTL.",
    contract_kicker: "DURABILITY CONTRACT & VERIFICATION BOUNDARY",
    contract_title: "Durability Contract, Benchmark Deployment & Verified Fault Scope",
    c1_t: "1. Protocol & Consistency Contract",
    c1_d: "Writes return HTTP 204 after primary + secondary WAL fdatasync; acknowledged samples are immediately readable via the primary; Raft lease fencing isolates stale primaries during failover; writes fail closed if a second durable replica cannot persist.",
    c2_t: "2. Benchmark Deployment Scope",
    c2_d: "Published VictoriaMetrics comparisons and the 30-minute soak run 3 logical nodes on a single 4 vCPU / 16 GiB Linux host sharing one SSD for apples-to-apples control. Local directories or Docker volumes on one host are not independent physical failure domains.",
    c3_t: "3. Verified Fault Model & Next Stage",
    c3_d: "Publicly verified today: TLA+/TLC model checking, 23,000 deterministic fault-fs seeds, and real 3-node SIGKILL / SIGTERM + in-place restart recovery with 0 acknowledged loss. Physical multi-host power loss, permanent disk loss, and real WAN partitions belong to the upcoming 3-host cluster validation.",
    quick_kicker: "QUICKSTART & DEPLOYMENT",
    quick_title: "Get Started: Docker Compose, Binary, or Kubernetes",
    download_json: "Download Structured Benchmark Results JSON ↓",
    quick_desc:
      "Apache-2.0 source is open on GitHub (github.com/hourwing/hourwing); tagged prebuilt binaries & GHCR images (v0.1.0) will publish once active M1 development wraps up. Choose Docker Compose for a 30-second local RF=2 cluster (3 local volumes on one host — not physical multi-disk failure domains), build the single binary for local dev or 3-host mTLS production, or inspect the Kubernetes StatefulSet + stateless Gateway topology.",
    tab_compose: "Docker Compose",
    tab_binary: "Binary / Source",
    tab_k8s: "Kubernetes",
    quick_config_link: "Full Config & mTLS Reference ↗",
    code1_title: "1. Clone & start local 3-node RF=2 cluster + Console + Grafana",
    code2_title: "2. Verify cross-node query, CLI status & single-node crash survival",
    code3_title: "1. Build single binary & run zero-config single-process dev mode",
    code4_title: "2. Production 3-host cluster with Peer mTLS & optional role split",
    code5_title: "1. Storage StatefulSet (3 replicas, dedicated PVCs & mTLS)",
    code6_title: "2. Stateless Gateway Deployment (horizontal query & ingest scaling)",
    copy_btn: "Copy",
    copied_btn: "Copied",
    cmp_kicker: "POSITIONING",
    cmp_title: "Architectural Trade-Offs at a Glance",
    col_dim: "Dimension",
    row1_k: "Write Durability Semantics",
    row1_hw: "Synchronous RF=2 dual-replica WAL fdatasync before HTTP 204; fail-closed if second replica is unavailable",
    row1_vm: "Async in-memory buffer ACK by default (optional RF=2 replication without synchronous dual-disk fsync ACK)",
    row1_mimir: "Classic mode: quorum ingester memory ACK + async object-store flush; Ingest-Storage mode relies on Kafka durability",
    row1_thanos: "Hashring replication ACK (official docs: write quorum=1 at RF=2, quorum=2 at RF=3) + async object-store upload",
    row2_k: "Deployment & Compute/Storage Split",
    row2_hw: "Single binary with optional --role=all|gateway|storage separation (stateless gateways + storage nodes)",
    row2_vm: "Three separate binaries: vminsert / vmstorage / vmselect",
    row2_mimir: "Multi-service stack + object storage + Memberlist (optional Kafka)",
    row2_thanos: "Receive / Querier / Store Gateway / Compactor components + object storage",
    row3_k: "PromQL Compatibility",
    row3_hw: "100% official Prometheus 3.16.0 PromQL eval corpus (2,434/2,434, 0 skipped) + Native Histograms",
    row3_vm: "MetricsQL (broadly compatible with subtle semantic differences)",
    row3_mimir: "Upstream Prometheus PromQL engine",
    row3_thanos: "Upstream Prometheus PromQL engine",
    row4_k: "Multi-Tenant Isolation",
    row4_hw: "Per-RouteKey physical parts & independent compaction (v8, 10× surge: instant query p99 1.072×, write p99 1.281×)",
    row4_vm: "AccountID partitioning sharing underlying storage merge queues",
    row4_mimir: "Per-org block isolation, ingester limits & quotas via X-Scope-OrgID",
    row4_thanos: "TSDB isolation & soft/hard tenant routing via THANOS-TENANT header",
    row5_k: "Same-Host Measured (2M Series 60s Post-Cold / 4 vCPU)",
    row5_hw: "529.5k/s (last 30s 504.3k) · write p99 301.9 ms · 5k instant query 12.86 ms · 4.28 GiB",
    row5_vm: "429.7k/s (last 30s 574.7k) · write p99 3,462.9 ms · 5k instant query 55.08 ms · 4.90 GiB",
    row5_mimir: "Targeted at multi-node cloud clusters (not in this 4 vCPU single-host benchmark)",
    row5_thanos: "Targeted at multi-cluster object-store aggregation (not in this 4 vCPU single-host benchmark)",
    exp_kicker: "EXPLORE LIVE",
    exp_title: "Live Demos & Structured Evidence",
    exp1_t: "Full Benchmark Report",
    exp1_d: "Inspect 2M-series 60s ingest, 5k instant PromQL latency, 10× isolation, 30-min soak (99.35% OK / 0.58% 503 / 0.07% fault-window) & SHA-256 fingerprints.",
    exp1_cta: "Open /bench/ →",
    exp2_t: "Live Data & PromQL Explorer (Grafana)",
    exp2_d: "Inspect real 30-minute soak curves, TTL disk convergence, independent external scrapes, and interactive PromQL Explore in Grafana.",
    exp2_cta: "Open /grafana/ →",
    exp3_t: "Hourwing Native Console",
    exp3_d: "Zero-dependency live view of Gateway/Storage roles, Raft consensus, RF=2 tablet watermarks, RouteKeys, and built-in self-monitoring.",
    exp3_cta: "Open /console/ →",
  },
};

const LANG_STORAGE_KEY = "hourwing_lang_pref";

function currentLang() {
  try {
    // Clear legacy pre-English-First auto-saved key so returning visitors start in English.
    localStorage.removeItem("hourwing_lang");
    const param = new URLSearchParams(window.location.search).get("lang");
    if (param === "en" || param === "zh") return param;
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === "en" || saved === "zh") return saved;
  } catch {
    // ignore storage errors
  }
  return "en";
}

function applyLang(lang, persist = false) {
  const dict = I18N[lang] || I18N.en;
  document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
  document.title = dict.page_title;
  document.querySelectorAll("[data-i18n]").forEach((node) => {
    const key = node.getAttribute("data-i18n");
    if (key && dict[key]) {
      node.textContent = dict[key];
    }
  });
  const btn = document.getElementById("lang-toggle");
  if (btn) btn.textContent = lang === "en" ? "中文" : "EN";
  if (persist) {
    try {
      localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // ignore
    }
  }
}

function renderLiveNumbers(data, lang) {
  const comp = data.comparisons.find(c => c.id === data.latest_comparison_id);
  const hw = comp?.candidates.find(c => c.key === comp.version) || comp?.candidates.find(c => c.highlight);
  const vm = comp?.candidates.find(c => c.key === "vm");
  const isolation = data.isolation_comparison?.candidates || [];
  const hwQuery = isolation.find(c => c.key === hw?.key);
  const vmQuery = isolation.find(c => c.key === "vm");
  if (!hw || !vm || !hwQuery || !vmQuery) return;

  const en = lang === "en";
  const format = (value, digits) => value.toLocaleString(en ? "en-US" : "zh-CN", {
    minimumFractionDigits: digits, maximumFractionDigits: digits,
  });
  const set = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  };
  const gain = format((hw.steady_sps / vm.steady_sps - 1) * 100, 1);
  const vmName = "VM " + vm.version.replace(/-cluster$/, "");
  const hwLast30 = format(hw.last30_sps / 1000, 1) + "k";
  const vmLast30 = format(vm.last30_sps / 1000, 1) + "k";

  set("kpi-write-sps", format(hw.steady_sps, 0) + " /s");
  set("kpi-write-delta", en
    ? `+${gain}% vs ${vmName} across full 60s window (trailing 30s sub-window: ${hwLast30} vs VM ${vmLast30}/s)`
    : `完整 60s 窗口较 ${vmName} 高 +${gain}%（后 30s 子窗 ${hwLast30} vs VM ${vmLast30}/s）`);

  set("kpi-write-p99", format(hw.steady_p99_ms, 1) + " ms");
  const vmP99 = format(vm.steady_p99_ms, 1) + " ms";
  const reduction = format((1 - hw.steady_p99_ms / vm.steady_p99_ms) * 100, 1);
  set("kpi-write-p99-delta", en
    ? `${reduction}% lower than VM (${vmP99}) · ${hw.steady_errors_total} write errors (3/3 blocks)`
    : `较 VM (${vmP99}) 降低约 ${reduction}% · 3/3 轮写入 ${hw.steady_errors_total} 错误`);

  set("kpi-query-p99", format(hwQuery.query_alone_ms, 2) + " ms");
  const speed = format(vmQuery.query_alone_ms / hwQuery.query_alone_ms, 2);
  const noise = format(hwQuery.query_b10_ratio, 3);
  set("kpi-query-delta", en
    ? `Prefilled 5m instant /api/v1/query ${speed}× faster than VM · ${noise}× under 10× surge`
    : `预填 5m 历史 /api/v1/query 瞬时聚合快 VM ${speed}× · 10× 邻居冲击 ${noise}×`);

  const cpu = format(hw.steady_cpu_us, 2);
  const rss = format(hw.rss_steady_gib, 2);
  const vmRss = format(vm.rss_steady_gib, 2);
  const saved = format((1 - hw.rss_steady_gib / vm.rss_steady_gib) * 100, 1);
  set("kpi-efficiency", format((hw.steady_cpu_us / vm.steady_cpu_us - 1) * 100, 1) + "% CPU");
  set("kpi-eff-delta", en
    ? `${cpu} µs/sample · ${rss} GiB RSS at window end (${saved}% below VM ${vmRss} GiB)`
    : `${cpu} µs/点 · 窗口末 RSS ${rss} GiB（较 VM ${vmRss} GiB 省 ${saved}%）`);

  for (const [key, candidate, query] of [["hw", hw, hwQuery], ["vm", vm, vmQuery]]) {
    const l30 = format(candidate.last30_sps / 1000, 1) + "k";
    const metrics = [
      format(candidate.steady_sps / 1000, 1) + "k/s" + (en ? ` (last 30s ${l30})` : `（后 30s ${l30}）`),
      (en ? "write p99 " : "写 p99 ") + format(candidate.steady_p99_ms, 1) + " ms",
      (en ? "5k instant query " : "5k 瞬时查询 ") + format(query.query_alone_ms, 2) + " ms",
      format(candidate.rss_steady_gib, 2) + " GiB",
    ];
    const cell = document.querySelector(`[data-i18n="row5_${key}"]`);
    if (cell) cell.textContent = metrics.join(" · ");
  }
}

function wireQuickstartTabs() {
  const tabs = document.querySelectorAll(".quick-tab");
  const panels = document.querySelectorAll("[data-quick-panel]");
  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.getAttribute("data-quick-tab");
      tabs.forEach((btn) => {
        btn.setAttribute("aria-pressed", btn === tab ? "true" : "false");
      });
      panels.forEach((panel) => {
        panel.hidden = panel.getAttribute("data-quick-panel") !== target;
      });
    });
  });
}

function wireCopyButtons() {
  document.querySelectorAll(".copy-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const targetId = btn.getAttribute("data-copy-target");
      const target = targetId ? document.getElementById(targetId) : null;
      if (!target) return;
      try {
        await navigator.clipboard.writeText(target.textContent || "");
        const lang = document.documentElement.lang === "en" ? "en" : "zh";
        btn.textContent = I18N[lang].copied_btn;
        setTimeout(() => {
          const cur = document.documentElement.lang === "en" ? "en" : "zh";
          btn.textContent = I18N[cur].copy_btn;
        }, 1500);
      } catch {
        // Clipboard unavailable on insecure context
      }
    });
  });
}

document.addEventListener("DOMContentLoaded", () => {
  let lang = currentLang();
  applyLang(lang);
  let data;
  fetch("/bench/api/evolution", { cache: "no-store", signal: AbortSignal.timeout(5000) })
    .then(response => response.ok ? response.json() : null)
    .then(result => {
      if (result) {
        renderLiveNumbers(result, lang);
        data = result;
      }
    })
    .catch(() => {}); // The HTML and translations include the last verified figures.
  wireQuickstartTabs();
  wireCopyButtons();

  const toggle = document.getElementById("lang-toggle");
  if (toggle) {
    toggle.addEventListener("click", () => {
      lang = lang === "en" ? "zh" : "en";
      applyLang(lang, true);
      if (data) renderLiveNumbers(data, lang);
    });
  }
});

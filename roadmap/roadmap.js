"use strict";

/**
 * Hourwing Product Progress & Evolution Roadmap (data-driven renderer).
 *
 * Maintenance guide:
 * - To record a new verified milestone, append an entry to TIMELINE_MILESTONES
 *   with exact date, workload/environment limits, and public GitHub evidence links.
 * - To update a capability or forward-stage status, edit CAPABILITIES or ROADMAP_HORIZON.
 * - Strict CSP: never use inline styles or innerHTML; render via DOM helpers only.
 */

const byId = id => document.getElementById(id);
const LANG_STORAGE_KEY = "hourwing_lang_pref";

const SITE_FILINGS = {
  hosts: ["hourwing.com", "www.hourwing.com"],
  icp: {
    number: "粤ICP备2026208134号-1",
    url: "https://beian.miit.gov.cn/",
  },
  psb: {
    number: "粤公网安备44030002021539号",
    code: "44030002021539",
    icon: "/brand/mps-beian.png",
  },
};

function psbFilingUrl(code) {
  const digits = typeof code === "string" ? code.trim() : "";
  return /^\d+$/.test(digits)
    ? "https://beian.mps.gov.cn/#/query/webSearch?code=" + digits
    : "";
}

function renderSiteFilings(container, hostname, config = SITE_FILINGS) {
  if (!container) return false;
  const host = String(hostname || "").toLowerCase();
  const hosts = Array.isArray(config?.hosts) ? config.hosts : [];
  if (!hosts.includes(host)) {
    container.hidden = true;
    return false;
  }
  const items = [];
  const icpNumber = typeof config.icp?.number === "string" ? config.icp.number.trim() : "";
  const icpUrl = typeof config.icp?.url === "string" ? config.icp.url.trim() : "";
  if (icpNumber && /^https:\/\/beian\.miit\.gov\.cn(?:\/.*)?$/i.test(icpUrl)) {
    const link = document.createElement("a");
    link.dataset.filing = "icp";
    link.href = icpUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.lang = "zh-CN";
    link.textContent = icpNumber;
    items.push(link);
  }
  const psbNumber = typeof config.psb?.number === "string" ? config.psb.number.trim() : "";
  const psbUrl = psbFilingUrl(config.psb?.code);
  if (psbNumber && psbUrl) {
    const link = document.createElement("a");
    link.dataset.filing = "psb";
    link.href = psbUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.lang = "zh-CN";
    const icon = typeof config.psb?.icon === "string" ? config.psb.icon.trim() : "";
    if (/^\/brand\/[a-zA-Z0-9._-]+\.(?:png|svg)$/.test(icon)) {
      const img = document.createElement("img");
      img.className = "filing-icon";
      img.src = icon;
      img.width = 15;
      img.height = 16;
      img.alt = "";
      img.setAttribute("aria-hidden", "true");
      link.append(img);
    }
    link.append(document.createTextNode(psbNumber));
    items.push(link);
  }
  container.replaceChildren(...items);
  container.hidden = items.length === 0;
  return !container.hidden;
}

const STATUS_META = {
  verified: { en: "Verified in stated scope", zh: "已在注明范围验证" },
  validating: { en: "Under validation", zh: "候选验证中" },
  open: { en: "Open", zh: "仍开放" },
  planned: { en: "Planned", zh: "规划中" },
};

const TIMELINE_CATEGORIES = [
  { id: "all", en: "All", zh: "全部" },
  { id: "durability", en: "Durability & Recovery", zh: "持久与恢复" },
  { id: "scale", en: "Scale & Memory", zh: "扩容与内存" },
  { id: "promql", en: "PromQL & Alerts", zh: "查询与告警" },
  { id: "governance", en: "Governance & Core", zh: "治理与源码" },
];

const REMAINING_ITEMS = [
  { en: "Integrated-build tests and same-commit CI", zh: "整合版回归与同版 CI" },
  { en: "Same-build history memory and fixed-window query re-tests", zh: "同版历史内存与固定窗查询复测" },
  { en: "First-start readback convergence after restore", zh: "恢复后首次启动读回收敛" },
  { en: "Reconciling write benchmarks with the public record", zh: "写入实测与公开记录核对" },
];

const CAPABILITIES = [
  {
    id: "promql-alerts-governance",
    status: "verified",
    publicReport: { en: "Published", zh: "已公开", tone: "verified" },
    independentCheck: { en: "Scenario-verified", zh: "场景已验证", tone: "verified" },
    title: {
      en: "PromQL, Alerts & Cardinality Governance",
      zh: "PromQL 查询、告警与基数治理",
    },
    summary: {
      en: "Fixed PromQL suites pass in both single-node and local-cluster modes: 2,434/2,434 pinned Prometheus 3.16.0 replay directives and 539/539 scored Compliance cases, alongside alert pushdown, churn freshness, and cardinality rankings with churn attribution.",
      zh: "单机与本地集群模式均已通过固定 PromQL 测试集：固定版本 Prometheus 3.16.0 回放 2,434/2,434 条指令、PromQL Compliance 计分项 539/539 项；同时验证了告警聚合下推、换代新鲜度以及基数排行与 Churn 归因。",
    },
    boundary: {
      en: "Scoped strictly to pinned compliance and replay suites—not a claim of full Prometheus feature compatibility.",
      zh: "仅代表上述固定测试集与对应场景通过，不代表全量兼容 Prometheus 所有特性。",
    },
  },
  {
    id: "write-durability-recovery",
    status: "validating",
    publicReport: { en: "Published", zh: "已公开", tone: "verified" },
    independentCheck: { en: "Partial · Local", zh: "部分 · 本地", tone: "validating" },
    title: {
      en: "Write Durability & Crash Recovery",
      zh: "写入持久性与故障恢复",
    },
    summary: {
      en: "Evidence covers bounded TLA+ formal models, 1,000-seed / 100,000-step deterministic single-tablet fault simulation, local process restarts, and acknowledged-point readback audits.",
      zh: "已有证据涵盖有界 TLA+ 形式化模型检验、1,000 种子 / 100,000 步单分片确定性故障仿真、本地进程重启及已确认样本的逐点核对。",
    },
    boundary: {
      en: "Real power-loss recovery across independent physical hosts remains open.",
      zh: "跨独立物理主机的真实断电恢复验证仍未完成。",
    },
  },
  {
    id: "expansion-backup-slowdisk",
    status: "validating",
    publicReport: { en: "Published", zh: "已公开", tone: "verified" },
    independentCheck: { en: "Candidate checks", zh: "候选核验中", tone: "validating" },
    title: {
      en: "Expansion, Backup & Slow-Disk Recovery",
      zh: "在线扩容、备份恢复与慢盘切主",
    },
    summary: {
      en: "Online joins, draining, voter relocation, consistent online backup cuts, and primary evacuation from slow disks (5.87 s primary / 40.6 s secondary under an injected 85 ms sync stall; 2,459/2,459 acked samples verified) are implemented.",
      zh: "已实现在线扩容加入、节点排空、投票者迁移、一致性在线备份切点及慢盘切主（注入 85 ms 同步停顿下主副本 5.87 s / 从副本 40.6 s 疏散，2,459/2,459 条已确认样本核对一致）。",
    },
    boundary: {
      en: "Slow-disk timing is a single-scenario observation—not a recovery SLA. First-start readback convergence after restore remains under review.",
      zh: "慢盘耗时为单场景实测观测值，不作为恢复 SLA；备份恢复后的首次启动读回收敛仍在复核中。",
    },
  },
  {
    id: "high-cardinality-memory",
    status: "validating",
    publicReport: { en: "Published", zh: "已公开", tone: "verified" },
    independentCheck: { en: "Candidate checks", zh: "候选核验中", tone: "validating" },
    title: {
      en: "High-Cardinality Memory & Soaks",
      zh: "高基数内存控制与稳态长测",
    },
    summary: {
      en: "Large-series readback (10M active series on one development host) and scenario-specific fixed/rotating soaks have been exercised.",
      zh: "已完成单台开发机 1,000 万活跃序列写入重启逐点核对，并跑过多场景固定/轮换稳态长测。",
    },
    boundary: {
      en: "Same-build history memory and fixed-window query re-tests continue; 10% relative history RSS growth remains an optimization goal.",
      zh: "同版历史内存与固定窗口查询复测仍在进行；历史内存相对增幅 ≤10% 仍为优化目标。",
    },
  },
  {
    id: "write-path-shared-wal",
    status: "open",
    publicReport: { en: "Open target", zh: "公开目标仍开放", tone: "open" },
    independentCheck: { en: "Candidate runs", zh: "候选实测中", tone: "validating" },
    title: {
      en: "Write Path & Shared WAL",
      zh: "写入路径与共享 WAL",
    },
    summary: {
      en: "New candidate runs exercise 2M active series and shared-WAL write paths, but the published shared-WAL benchmark target (0.95× single-tablet baseline; Dec 15 run reached 0.948×, 11/12 checks) remains open.",
      zh: "最新候选实测已覆盖 200 万序列与共享 WAL 写入路径，但已公开的共享 WAL 基准目标（相对单分片基线 0.95×；12 月 15 日实测为 0.948×、11/12 项通过）仍未闭环。",
    },
    boundary: {
      en: "Candidate write runs are still being reconciled against the published public record.",
      zh: "新候选写入实测数据仍需与公开记录统一核对。",
    },
  },
  {
    id: "tenant-isolation",
    status: "open",
    publicReport: { en: "Open", zh: "仍开放", tone: "open" },
    independentCheck: { en: "Deferred", zh: "已后移", tone: "open" },
    title: {
      en: "Tenant Isolation",
      zh: "多租户隔离",
    },
    summary: {
      en: "Per-tenant quotas and overload protection controls are available in the codebase to bound runaway cardinality and burst writes.",
      zh: "已提供多租户配额与过载保护控制能力，用于约束失控基数与突发写入。",
    },
    boundary: {
      en: "Tail-latency isolation under noisy neighbors remains unverified; experimental scheduling is off by default and isolation validation is deferred.",
      zh: "吵闹邻居下的尾延迟隔离尚未验证；实验性调度默认关闭，隔离验证已后移。",
    },
  },
];

const TIMELINE_MILESTONES = [
  {
    id: "2026-12-28-console-dual-rankings",
    date: "2026-12-28",
    dateKind: { en: "UI & CI", zh: "界面与 CI" },
    category: "governance",
    title: {
      en: "Standalone Console: Dual Active & New-Series Rate Rankings",
      zh: "独立控制台上线活跃序列与新增速率双榜",
    },
    summary: {
      en: "Standalone console main branch added separate rankings for active series and new-series rates; both console CI jobs passed while the integrated engine remains under test.",
      zh: "独立控制台主干新增「活跃序列」与「新增速率」独立双榜；控制台两项 CI 任务全部通过，整合版引擎仍在测试中。",
    },
    metrics: [
      { value: { en: "2 rankings", zh: "2 套独立排行" }, label: { en: "Independent active + new-series rate views", zh: "活跃序列与新增速率独立双榜" } },
      { value: { en: "2 / 2 CI", zh: "2 / 2 项 CI" }, label: { en: "Standalone console CI jobs passed", zh: "独立控制台 CI 任务通过" } },
    ],
    limit: {
      en: "Compatibility job ran against the public engine main branch at the time; integrated engine validation continues.",
      zh: "兼容性任务当时针对公开引擎主干运行；整合版引擎回归仍在推进。",
    },
    links: [
      {
        label: { en: "Console CI run", zh: "控制台 CI 记录" },
        href: "https://github.com/hourwing/hourwing-ui/actions/runs/52209201045",
      },
      {
        label: { en: "Public roadmap", zh: "公开路线图文档" },
        href: "https://github.com/hourwing/hourwing/blob/e90f052f54c3fa921ec3cf4d96657c6023fe95df/ROADMAP.md",
      },
    ],
  },
  {
    id: "2026-12-20-alerts-pushdown-governance",
    date: "2026-12-20",
    dateKind: { en: "Evidence", zh: "实测证据" },
    category: "promql",
    title: {
      en: "Alert Pushdown, Churn Freshness & Cardinality Attribution",
      zh: "告警聚合下推、换代新鲜度与基数归因验证",
    },
    summary: {
      en: "Single-host 3-process RF=2 runs demonstrated storage-side pushdown for strong-reduction instant queries, sub-second visibility under 20% series churn, and full new-series attribution in a separate governance test.",
      zh: "单机三进程 RF=2 实测验证了强归约瞬时查询的存储侧聚合下推、20% 序列换代下的亚秒级可见性，以及独立治理测试中的新增序列全量归因。",
    },
    metrics: [
      { value: "−99.07%", label: { en: "Peer response bytes (52,127,390 B → 482,400 B, 60 queries)", zh: "节点间响应字节降幅（52,127,390 B → 482,400 B，60 次瞬时查询）" } },
      { value: "3.37 ms", label: { en: "ACK→visible P50 (60/60 cycles < 1 s at 20% churn)", zh: "确认到可见 P50（20% 换代下 60/60 轮 < 1 s）" } },
      { value: "2,500 / 2,500", label: { en: "New series attributed in governance test", zh: "基数治理测试新增序列归因命中" } },
    ],
    limit: {
      en: "Single host only; peer body reduction is not total network traffic reduction, and ACK-to-visibility is not end-to-end alert notification latency.",
      zh: "仅限单主机三进程；节点间响应体降幅不等同于总网络流量降幅，ACK 到可见耗时也不等同于端到端告警送达延迟。",
    },
    links: [
      {
        label: { en: "Churn alerts report", zh: "换代告警与下推报告" },
        href: "https://github.com/hourwing/hourwing/blob/e90f052f54c3fa921ec3cf4d96657c6023fe95df/docs/evidence/2026-12-20-w3-churn-alerts.md",
      },
      {
        label: { en: "Churn governance report", zh: "基数治理归因报告" },
        href: "https://github.com/hourwing/hourwing/blob/e90f052f54c3fa921ec3cf4d96657c6023fe95df/docs/evidence/2026-12-20-w8-churn-governance.md",
      },
    ],
  },
  {
    id: "2026-12-19-10x-retired-memory-comparison",
    date: "2026-12-19",
    dateKind: { en: "Evidence", zh: "实测证据" },
    category: "scale",
    title: {
      en: "10× Retired History Paired Memory Comparison (Historical Build)",
      zh: "10 倍退役历史配对内存对照（历史构建）",
    },
    summary: {
      en: "Holding 200,000 active series steady while growing retired history from 200,000 to 2,000,000 across three alternating pairs on one development host.",
      zh: "在单台开发机上保持 20 万活跃序列不变，将退役历史从 20 万扩至 200 万（10 倍），完成三对交替配对的存储层内存对照。",
    },
    metrics: [
      { value: "+12.10% / +14.46%", label: { en: "Hourwing 3-pair median storage RSS (same-day / across-day)", zh: "Hourwing 三对中位存储 RSS 增幅（同日 / 跨日）" } },
      { value: "+156.28% / +152.05%", label: { en: "VictoriaMetrics Cluster v1.158.0 (same-day / across-day)", zh: "VictoriaMetrics Cluster v1.158.0 增幅（同日 / 跨日）" } },
    ],
    limit: {
      en: "Historical builds; different acknowledgement semantics (Hourwing syncs both WALs vs VM async ACK); three storage processes only; the historical 10% target was missed.",
      zh: "基于历史构建；两者写入确认语义不同（Hourwing 双副本同步 WAL 落盘 vs VM 异步确认）；仅统计三个存储进程；当时未达 10% 增幅目标。",
    },
    links: [
      {
        label: { en: "High-cardinality baseline report", zh: "高基数内存对照报告" },
        href: "https://github.com/hourwing/hourwing/blob/e90f052f54c3fa921ec3cf4d96657c6023fe95df/docs/evidence/2026-12-18-w1-churn-baseline.md",
      },
    ],
  },
  {
    id: "2026-12-18-10m-active-series-audit",
    date: "2026-12-18",
    dateKind: { en: "Evidence", zh: "实测证据" },
    category: "scale",
    title: {
      en: "10 Million Active Series Readback Audit",
      zh: "千万活跃序列写入与重启逐点核对",
    },
    summary: {
      en: "On one 48 GiB development machine with three processes and two replicas, 10 million active series (two points each) were written and verified point-for-point before and after restart.",
      zh: "在一台 48 GiB 开发机上以三进程双副本模式写入 1,000 万条活跃序列（每条 2 个样本点），并在进程重启前后完成逐点一致性核对。",
    },
    metrics: [
      { value: "20,000,000 / 20,000,000", label: { en: "Points matched before & after restart (10,000,000 active series)", zh: "重启前后逐点核对一致（1,000 万活跃序列）" } },
      { value: "2.10 GiB", label: { en: "Steady RSS (3 processes combined)", zh: "三进程合计稳态 RSS" } },
      { value: "4.21 GiB", label: { en: "Sum of individual process peaks", zh: "三进程各自峰值之和" } },
    ],
    limit: {
      en: "Single 48 GiB development host; sum of individual process peaks is not a simultaneous cluster peak and not a production capacity guarantee.",
      zh: "单台 48 GiB 开发机实测；单进程峰值之和不等于集群同时峰值，也不构成生产容量承诺。",
    },
    links: [
      {
        label: { en: "10M series baseline report", zh: "千万序列基线报告" },
        href: "https://github.com/hourwing/hourwing/blob/e90f052f54c3fa921ec3cf4d96657c6023fe95df/docs/evidence/2026-12-18-w1-churn-baseline.md",
      },
    ],
  },
  {
    id: "2026-12-15-promql-compliance-shared-wal",
    date: "2026-12-15",
    dateKind: { en: "Evidence", zh: "实测证据" },
    category: "promql",
    title: {
      en: "Dual-Mode PromQL Compliance & Linux Shared-WAL Benchmark",
      zh: "双模式 PromQL 合规通过与 Linux 共享 WAL 基准",
    },
    summary: {
      en: "Both single-node and local-cluster modes passed all 539 scored PromQL Compliance cases; on the same day, the Linux shared-WAL benchmark passed 11 of 12 checks with single-writer 32-tablet throughput at 0.948× the single-tablet baseline.",
      zh: "单机与本地集群双模式均通过全部 539 项 PromQL Compliance 计分测试；同日 Linux 共享 WAL 基准通过 11/12 项检查，单写入器 32 分片吞吐达到单分片基线的 0.948×。",
    },
    metrics: [
      { value: "539 / 539", label: { en: "PromQL Compliance (single-node & local-cluster)", zh: "PromQL Compliance（单机与本地集群双模式）" } },
      { value: "11 / 12", label: { en: "Linux shared-WAL benchmark checks passed", zh: "Linux 共享 WAL 基准检查项通过" } },
      { value: "0.948× vs 0.95×", label: { en: "32-tablet single-writer throughput vs target", zh: "32 分片单写入器吞吐对比目标" } },
    ],
    limit: {
      en: "Shared-WAL target remained open (0.948× < 0.95×); the later 2,434/2,434 Prometheus 3.16.0 replay milestone is tracked separately and not backfilled to Dec 15.",
      zh: "共享 WAL 目标当时未达线（0.948× < 0.95×）；后续完成的 2,434/2,434 Prometheus 3.16.0 回放单独追踪，不回填至 12 月 15 日。",
    },
    links: [
      {
        label: { en: "PromQL compliance report", zh: "PromQL 合规报告" },
        href: "https://github.com/hourwing/hourwing/blob/e90f052f54c3fa921ec3cf4d96657c6023fe95df/docs/evidence/2026-12-15-promql-p0.md",
      },
      {
        label: { en: "Engine performance & catalog report", zh: "引擎性能与目录基准报告" },
        href: "https://github.com/hourwing/hourwing/blob/e90f052f54c3fa921ec3cf4d96657c6023fe95df/docs/evidence/2026-12-15-engine-performance-and-catalog.md",
      },
    ],
  },
  {
    id: "2026-12-13-otlp-exemplars-parity",
    date: "2026-12-13",
    dateKind: { en: "Evidence", zh: "实测证据" },
    category: "promql",
    title: {
      en: "OTLP Metrics & Exemplars Parity Check",
      zh: "OTLP 指标与 Exemplar 协议对照",
    },
    summary: {
      en: "Local OTLP metrics ingestion matched Prometheus 3.17.0 across plain and gzip payloads for all 22 series, samples, and five exemplars.",
      zh: "本地 OTLP 指标写入在明文与 gzip 载荷（各 2 轮）下与 Prometheus 3.17.0 逐项对照，22 条序列与样本及 5 条 Exemplar 全部一致。",
    },
    metrics: [
      { value: "22 / 22", label: { en: "Series & samples matched vs Prometheus 3.17.0", zh: "序列与样本与 Prometheus 3.17.0 一致" } },
      { value: "5 / 5", label: { en: "Exemplars matched (plain & gzip × 2 rounds)", zh: "Exemplar 核对一致（明文与 gzip 各 2 轮）" } },
    ],
    limit: {
      en: "Functional parity check only; no native log or trace storage.",
      zh: "仅覆盖指标与 Exemplar 协议功能对照，不包含原生日志或链路存储。",
    },
    links: [
      {
        label: { en: "OTLP & exemplars report", zh: "OTLP 与 Exemplar 对照报告" },
        href: "https://github.com/hourwing/hourwing/blob/e90f052f54c3fa921ec3cf4d96657c6023fe95df/docs/evidence/2026-12-13-otlp-and-exemplars.md",
      },
    ],
  },
  {
    id: "2026-12-12-online-3-to-6-expansion",
    date: "2026-12-12",
    dateKind: { en: "Evidence", zh: "实测证据" },
    category: "scale",
    title: {
      en: "Online 3 → 6 Process Expansion Under Live Load",
      zh: "持续读写下的 3→6 在线扩容验证",
    },
    summary: {
      en: "On one host using real disks and loopback networking, the initial trial missed two write deadlines; after optimization, three consecutive runs met all 18 transition wave deadlines with full readback parity.",
      zh: "在单主机真实磁盘与环回网络下，初版试跑出现 2 轮写入逾期；优化后连续 3 轮 3→4→5→6 在线扩容全部 18 轮切换窗口均按时达标，并完成全量样本回读一致校验。",
    },
    metrics: [
      { value: "18 / 18", label: { en: "Transition waves on time across 3 optimized runs", zh: "连续 3 轮优化实测切换窗口全部按时" } },
      { value: "16,800,000 / 16,800,000", label: { en: "Points verified across 3 runs (200,000 active series)", zh: "3 轮合计逐点回读一致（20 万活跃序列）" } },
    ],
    limit: {
      en: "Single host only (no six-host claim). A separate recorded single run covers 5.6 million points and is not added to the 16.8 million total.",
      zh: "仅限单主机多进程，不等同于六台独立主机实测；另有一份单独记录的单轮 560 万样本文件，不计入 1,680 万合计。",
    },
    links: [
      {
        label: { en: "Online expansion report", zh: "在线扩容延迟报告" },
        href: "https://github.com/hourwing/hourwing/blob/e90f052f54c3fa921ec3cf4d96657c6023fe95df/docs/evidence/2026-12-12-online-scale-latency.md",
      },
      {
        label: { en: "Single-run raw JSON", zh: "单轮原始 JSON 记录" },
        href: "https://github.com/hourwing/hourwing-ui/blob/b255ed356d7c79c803cd6795a9179beeede13981/evolution.json",
      },
    ],
  },
  {
    id: "2026-12-10-first-public-source-snapshot",
    date: "2026-12-10",
    dateKind: { en: "Snapshot", zh: "源码开放" },
    category: "governance",
    title: {
      en: "First Public Source Snapshot",
      zh: "公开仓库首批核心源码开放",
    },
    summary: {
      en: "Published the initial Rust time-series storage engine and distributed cluster implementation to the public GitHub repository.",
      zh: "向公开 GitHub 仓库推送首批 Rust 时序存储引擎与 RF=2 分布式集群核心源码。",
    },
    metrics: [
      { value: "Apache-2.0", label: { en: "Open-source license", zh: "开源协议" } },
      { value: "Rust TSDB + RF=2", label: { en: "Storage engine & cluster source snapshot", zh: "存储引擎与双副本集群源码快照" } },
    ],
    limit: {
      en: "Source availability milestone only—not a released product version.",
      zh: "仅为源码公开节点，不代表正式产品版本发布。",
    },
    links: [
      {
        label: { en: "Initial public commit", zh: "首批公开提交" },
        href: "https://github.com/hourwing/hourwing/commit/29416b91",
      },
    ],
  },
  {
    id: "2026-12-08-30m-linux-mixed-soak",
    date: "2026-12-08",
    dateKind: { en: "Evidence", zh: "实测证据" },
    category: "durability",
    title: {
      en: "30-Minute Linux Mixed-Load Soak with Fault Windows",
      zh: "Linux 单机 30 分钟混合负载与故障窗口稳态实测",
    },
    summary: {
      en: "A 30-minute mixed-load run on one Linux host with three RF=2 processes acknowledged 12 million samples with zero write errors while exercising retention TTL and fault windows.",
      zh: "在单台 Linux 主机三进程 RF=2 环境下连续运行 30 分钟混合读写并叠加保留期 TTL 与故障窗口，累计确认 1,200 万条样本且写入零报错。",
    },
    metrics: [
      { value: "12,000,000", label: { en: "Samples acknowledged · 0 write errors", zh: "已确认样本 · 0 写入报错" } },
      { value: "43,723 / 44,011", label: { en: "Queries succeeded (including fault windows)", zh: "查询成功数（含注入故障窗口）" } },
    ],
    limit: {
      en: "Single Linux host with three local processes; query total includes intentional fault windows.",
      zh: "单台 Linux 主机三进程环境；查询分母包含计划内的故障注入窗口。",
    },
    links: [
      {
        label: { en: "30-minute soak & TTL report", zh: "30 分钟稳态与 TTL 报告" },
        href: "https://github.com/hourwing/hourwing/blob/e90f052f54c3fa921ec3cf4d96657c6023fe95df/docs/evidence/2026-12-08-m1-g7-v9-retention-ttl-and-30m-soak.md",
      },
    ],
  },
  {
    id: "2026-12-01-pacifica-fault-simulation",
    date: "2026-12-01",
    dateKind: { en: "Simulation", zh: "故障仿真" },
    category: "durability",
    title: {
      en: "Single-Tablet Replication Deterministic Fault Simulation",
      zh: "单分片复制协议确定性故障仿真",
    },
    summary: {
      en: "Deterministic replication fault simulation exercised 3-, 4-, and 5-node topologies across 1,000 seeds and 100,000 steps with zero checked invariant violations.",
      zh: "在 3 / 4 / 5 节点拓扑下完成 1,000 组随机种子与 100,000 步确定性故障仿真，所检查的不变式保持零违背。",
    },
    metrics: [
      { value: { en: "1,000 seeds · 100,000 steps", zh: "1,000 种子 · 100,000 步" }, label: { en: "3-, 4-, and 5-node topologies", zh: "覆盖 3 / 4 / 5 节点拓扑" } },
      { value: { en: "0 violations", zh: "0 违背" }, label: { en: "Checked replication invariants", zh: "已检复制协议不变式违背" } },
    ],
    limit: {
      en: "Deterministic simulation only—not physical power-loss testing.",
      zh: "仅限确定性协议仿真，不等同于物理主机真实断电测试。",
    },
    links: [
      {
        label: { en: "PacificA simulation report", zh: "PacificA 复制仿真报告" },
        href: "https://github.com/hourwing/hourwing/blob/e90f052f54c3fa921ec3cf4d96657c6023fe95df/docs/evidence/2026-12-01-m1-g4-pacifica-sim-acceptance.md",
      },
    ],
  },
  {
    id: "2026-11-30-contract-unit-tla-checks",
    date: "2026-11-30",
    dateKind: { en: "Verification", zh: "形式检验" },
    category: "durability",
    title: {
      en: "Storage Contract Unit Suite & Bounded Model Checking",
      zh: "存储契约单测与有界形式化模型检验",
    },
    summary: {
      en: "Verified the core tablet storage contract with 37 unit tests and bounded formal model checking before expanding the cluster runtime.",
      zh: "在扩展集群运行时之前，以 37 项契约单元测试与有界 TLA+ 形式化模型检验锁定了核心分片存储契约。",
    },
    metrics: [
      { value: "37 / 37", label: { en: "Storage contract unit tests passed", zh: "存储契约单元测试通过" } },
      { value: { en: "TLA+ bounded", zh: "TLA+ 有界检验" }, label: { en: "Bounded formal model checks passed", zh: "有界形式化模型检验通过" } },
    ],
    limit: {
      en: "Guarantees are limited strictly to the checked bounded models.",
      zh: "形式化保证严格限于已检验的有界模型状态空间。",
    },
    links: [
      {
        label: { en: "Contract & model-check report", zh: "契约单测与模型检验报告" },
        href: "https://github.com/hourwing/hourwing/blob/e90f052f54c3fa921ec3cf4d96657c6023fe95df/docs/evidence/2026-11-30-m1-g1-g2-acceptance.md",
      },
    ],
  },
  {
    id: "2026-11-09-earliest-prototype-trials",
    date: "2026-11-09",
    dateKind: { en: "Early log", zh: "早期记录" },
    category: "scale",
    title: {
      en: "Earliest Recorded Prototype Trials",
      zh: "早期原型试跑与可行性摸底",
    },
    summary: {
      en: "Earliest archived engineering record: local container trials logged 100,000 series, while an early 10-million-series cloud preflight produced no valid result and directly shaped the later architecture.",
      zh: "最早可追溯的工程试跑记录：本地容器完成 10 万序列试跑，早期千万序列云端摸底未能产出有效结果，这些暴露的问题直接推动了后续存储架构重构。",
    },
    metrics: [
      { value: { en: "100,000 series", zh: "100,000 序列" }, label: { en: "Local container prototype trial", zh: "本地容器原型试跑" } },
      { value: { en: "No valid result", zh: "无有效结果" }, label: { en: "Early 10M-series cloud preflight", zh: "早期千万序列摸底未产出有效结果" } },
    ],
    limit: {
      en: "Earliest traceable benchmark record—not claimed as the project founding date.",
      zh: "仅为最早可追溯的工程压测记录，不声称为项目立项或启动日期。",
    },
    links: [
      {
        label: { en: "Early trial record", zh: "早期摸底记录" },
        href: "https://github.com/hourwing/hourwing/blob/e90f052f54c3fa921ec3cf4d96657c6023fe95df/docs/evidence/2026-11-09-existing-results.md",
      },
    ],
  },
];

const ROADMAP_HORIZON = [
  {
    id: "stage-preview",
    step: "01",
    active: true,
    status: "validating",
    shortTitle: { en: "Developer Preview", zh: "开发者预览版" },
    title: { en: "Developer Preview", zh: "开发者预览版" },
    stageStatusLabel: { en: "Under validation", zh: "候选验证中" },
    shortFocus: { en: "Core engine & local cluster baseline", zh: "核心引擎与本地集群基线" },
    dependency: { en: "Active milestone · closing pre-release checks", zh: "当前推进阶段 · 收口发版前验证项" },
    currentState: {
      en: "Single-node and local-cluster PromQL suites, online expansion mechanics, backup cuts, and standalone console rankings are built; integrated-build CI, memory/query re-tests, restore convergence, and write benchmark reconciliation remain open.",
      zh: "单机与本地集群 PromQL 测试集、在线扩容机制、备份切点与独立控制台双榜已就绪；整合版同版 CI、历史内存/固定窗复测、恢复首次启动读回收敛与写入基准核对仍在收口。",
    },
    goals: {
      en: "Establishes the first rolling-upgrade compatibility baseline alongside verified single-node and local-cluster functionality.",
      zh: "交付经过验证的单机与本地集群核心能力，并建立首个滚动升级兼容基线。",
    },
    nonClaims: {
      en: "Not yet released. Tenant tail-latency isolation validation is deferred, and no release date has been announced.",
      zh: "尚未发布；租户尾延迟隔离验证已后移，且不承诺具体发版日期。",
    },
  },
  {
    id: "stage-v1",
    step: "02",
    active: false,
    status: "open",
    shortTitle: { en: "v1.0 Production", zh: "v1.0 生产可用" },
    title: { en: "v1.0 Production Readiness", zh: "v1.0 生产可用阶段" },
    stageStatusLabel: { en: "Open", zh: "仍开放" },
    shortFocus: { en: "3-host durability & 6-host expansion", zh: "三机耐久断电与六机在线扩容" },
    dependency: { en: "Depends on Developer Preview closure", zh: "依赖开发者预览版验证闭环" },
    currentState: {
      en: "Multi-process single-host soaks and 3→6 expansion trials exist, while multi-host physical validation has not been completed.",
      zh: "已完成单主机多进程稳态长测与 3→6 在线扩容试验，但跨独立物理主机的正式验证尚未完成。",
    },
    goals: {
      en: "Independent 3-host 10M-series durability and real power-loss recovery, independent 6-host online expansion (balance ±10% and throughput ≥1.7× are targets, not yet measured), backup and migration workflows, and a published compatibility policy.",
      zh: "完成三台独立主机 1,000 万序列耐久与真实断电恢复验证、六台独立主机在线扩容验证（均衡度 ±10% 与吞吐 ≥1.7× 为目标值，尚未实测）、备份迁移流程以及正式版本兼容策略。",
    },
    nonClaims: {
      en: "Independent-host availability has not been established; 6-host balance and throughput figures are target criteria, not measured outcomes.",
      zh: "当前尚无独立主机可用性保证；六主机均衡与吞吐数值均为目标门槛，非实测结果。",
    },
  },
  {
    id: "stage-m2",
    step: "03",
    active: false,
    status: "validating",
    shortTitle: { en: "M2 Cold Storage", zh: "M2 冷热分层存储" },
    title: { en: "M2 · Cold Storage & Scale", zh: "M2 · 冷热分层存储与更大规模" },
    stageStatusLabel: { en: "Local dev", zh: "本地开发验证" },
    shortFocus: { en: "S3 offload & tiered historical reads", zh: "S3 归档卸载与冷热分层查询" },
    dependency: { en: "Follows v1.0 storage stability", zh: "衔接 v1.0 存储格式与稳定性基线" },
    currentState: {
      en: "Local development tests already exercise archival, restore, caching, and tiered reads.",
      zh: "本地开发测试已覆盖数据归档、恢复、本地缓存与冷热分层读取链路。",
    },
    goals: {
      en: "S3-compatible object storage offload for cold blocks and larger-scale tiered indexing without bloating active-series resident memory.",
      zh: "面向冷数据块提供 S3 兼容对象存储卸载，并在不膨胀活跃序列常驻内存的前提下支持更大规模分层索引。",
    },
    nonClaims: {
      en: "No cloud production deployment claim and no 100M-series measurement.",
      zh: "不含云端生产环境落地声称，也不包含亿级（100M）序列实测结论。",
    },
  },
  {
    id: "stage-m3",
    step: "04",
    active: false,
    status: "validating",
    shortTitle: { en: "M3 Entity Context", zh: "M3 实体上下文" },
    title: { en: "M3 · Entity Context & Events", zh: "M3 · 实体上下文与生命周期事件" },
    stageStatusLabel: { en: "Offline dev", zh: "离线开发验证" },
    shortFocus: { en: "Entity history & external log/trace selectors", zh: "历史实体身份与外部日志/链路选择器" },
    dependency: { en: "Builds on M2 & cardinality metadata", zh: "衔接 M2 与基数治理元数据体系" },
    currentState: {
      en: "Offline development covers historical identity tracking, pod replacement, IP reuse, late events, and selectors pointing to external log and trace backends.",
      zh: "离线开发验证已覆盖历史实体身份追踪、Pod 替换、IP 复用、迟到事件以及指向外部日志与链路系统的查询选择器。",
    },
    goals: {
      en: "Deliver a unified online entity query service and persistent historical entity timelines to correlate churned infrastructure back to workloads.",
      zh: "构建统一的在线实体查询服务与持久化实体历史时间线，将高频换代的基础设施标签准确关联回业务工作负载。",
    },
    nonClaims: {
      en: "Unified online entity query service and persistent entity history remain pending.",
      zh: "统一在线实体查询服务与持久化实体历史尚未交付。",
    },
  },
  {
    id: "stage-m4",
    step: "05",
    active: false,
    status: "planned",
    shortTitle: { en: "M4 Cross-Signal", zh: "M4 跨信号统一分析" },
    title: { en: "M4 · Native Logs, Traces & Cross-Signal Analytics", zh: "M4 · 原生日志、链路与跨信号统一分析" },
    stageStatusLabel: { en: "In design", zh: "设计中" },
    shortFocus: { en: "Design proposal · no native log/span engine yet", zh: "架构设计阶段 · 暂无原生日志/链路存储" },
    dependency: { en: "Follows M3 entity correlation", zh: "依赖 M3 实体关联落地" },
    currentState: {
      en: "Design stage only. Today, exemplars carry trace references and entity selectors describe external lookups.",
      zh: "仅处于设计阶段。当前仅支持通过 Exemplar 携带引用以及通过选择器生成外部系统查询条件。",
    },
    goals: {
      en: "Explore native log and span storage with cross-signal correlation grounded in shared entity identity.",
      zh: "探索基于统一实体身份的原生日志、Span 存储与跨信号关联分析能力。",
    },
    nonClaims: {
      en: "Neither exemplars nor selectors provide native log/span storage or a general three-signal JOIN today.",
      zh: "现有 Exemplar 与外部选择器均不提供原生日志/Span 存储，也不支持通用指标-日志-链路三信号 JOIN。",
    },
    links: [
      {
        label: { en: "Entity correlation design proposal", zh: "实体关联与开放采集设计提案" },
        href: "https://github.com/hourwing/hourwing/blob/e90f052f54c3fa921ec3cf4d96657c6023fe95df/docs/design-proposals/entity-correlation-and-open-collectors.md",
      },
    ],
  },
];

const UI_COPY = {
  en: {
    pageTitle: "Hourwing · Product Progress & Roadmap",
    navLabel: "Navigation",
    stagesLabel: "Product stages",
    filterLabel: "Filter milestones by category",
    publicReport: "Public report:",
    independentCheck: "Independent check:",
    boundaryLabel: "Boundary:",
    limitLabel: "Scope & limit:",
    stagePrefix: "Stage",
    currentStateLabel: "Current state",
    goalsLabel: "Target goals",
    nonClaimsLabel: "Scope & non-claims",
    sortNewest: "Newest first",
    sortOldest: "Chronological (Nov → Dec)",
    showingCount: (shown, total) => `Showing ${shown} of ${total} milestones`,
  },
  zh: {
    pageTitle: "Hourwing · 产品进展与演进路线",
    navLabel: "导航",
    stagesLabel: "产品演进阶段",
    filterLabel: "按类别筛选里程碑",
    publicReport: "公开报告：",
    independentCheck: "项目内独验：",
    boundaryLabel: "边界：",
    limitLabel: "范围与边界：",
    stagePrefix: "阶段",
    currentStateLabel: "当前状态",
    goalsLabel: "阶段目标",
    nonClaimsLabel: "边界与不声称范围",
    sortNewest: "最新优先",
    sortOldest: "按时间正序（11月 → 12月）",
    showingCount: (shown, total) => `显示 ${shown} / ${total} 个里程碑`,
  },
};

function detectInitialLang(search, stored) {
  const param = new URLSearchParams(search || "").get("lang");
  if (param === "en" || param === "zh") {
    return { lang: param, persist: true };
  }
  if (stored === "en" || stored === "zh") {
    return { lang: stored, persist: false };
  }
  return { lang: "en", persist: false };
}

function filterAndSortMilestones(milestones, category, order) {
  const filtered = category && category !== "all"
    ? milestones.filter(item => item.category === category)
    : milestones.slice();
  return order === "asc" ? filtered.slice().reverse() : filtered;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function makeStatusPill(statusKey, labelText) {
  return el("span", `status-pill is-${statusKey}`, labelText);
}

function makeExternalLink(href, label) {
  const link = el("a", "evidence-link", label + " ↗");
  link.href = href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

if (typeof document !== "undefined" && document.body && document.body.classList.contains("roadmap-page")) {
  renderSiteFilings(byId("site-filings"), location.hostname);

  let storedLang = null;
  try { storedLang = localStorage.getItem(LANG_STORAGE_KEY); } catch {}
  const initLang = detectInitialLang(location.search, storedLang);
  let lang = initLang.lang;
  if (initLang.persist) {
    try { localStorage.setItem(LANG_STORAGE_KEY, lang); } catch {}
  }

  let activeCategory = "all";
  let sortOrder = "desc";

  const staticTranslations = Array.from(document.querySelectorAll("[data-zh]"), node => ({
    node,
    en: node.textContent,
    zh: node.dataset.zh,
  }));

  function renderHorizonTrack() {
    const host = byId("horizon-track");
    if (!host) return;
    host.setAttribute("aria-label", UI_COPY[lang].stagesLabel);
    const frag = document.createDocumentFragment();
    for (const stage of ROADMAP_HORIZON) {
      const card = el("a", "horizon-node" + (stage.active ? " is-active" : ""));
      card.href = "#" + stage.id;
      const top = el("div", "horizon-node-top");
      top.append(
        el("span", "horizon-step", stage.step),
        makeStatusPill(stage.status, stage.stageStatusLabel[lang])
      );
      card.append(
        top,
        el("span", "horizon-node-title", stage.shortTitle[lang]),
        el("span", "horizon-node-focus", stage.shortFocus[lang])
      );
      frag.append(card);
    }
    host.replaceChildren(frag);
  }

  function renderStatusLegend() {
    const host = byId("status-legend");
    if (!host) return;
    const frag = document.createDocumentFragment();
    for (const key of ["verified", "validating", "open", "planned"]) {
      frag.append(makeStatusPill(key, STATUS_META[key][lang]));
    }
    host.replaceChildren(frag);
  }

  function renderCapabilities() {
    const grid = byId("capabilities-grid");
    const copy = UI_COPY[lang];
    if (grid) {
      const frag = document.createDocumentFragment();
      for (const cap of CAPABILITIES) {
        const card = el("article", "cap-card");
        card.dataset.capability = cap.id;

        const head = el("div", "cap-head");
        head.append(
          el("h3", "cap-title", cap.title[lang]),
          makeStatusPill(cap.status, STATUS_META[cap.status][lang])
        );

        const checks = el("div", "cap-checks");
        const pubChip = el("span", `check-chip is-${cap.publicReport.tone}`);
        pubChip.append(
          el("span", "check-chip-label", copy.publicReport),
          el("span", "check-chip-value", cap.publicReport[lang])
        );
        const indChip = el("span", `check-chip is-${cap.independentCheck.tone}`);
        indChip.append(
          el("span", "check-chip-label", copy.independentCheck),
          el("span", "check-chip-value", cap.independentCheck[lang])
        );
        checks.append(pubChip, indChip);

        const summary = el("p", "cap-summary", cap.summary[lang]);

        const boundary = el("p", "cap-boundary");
        boundary.append(
          el("span", "cap-boundary-label", copy.boundaryLabel),
          document.createTextNode(cap.boundary[lang])
        );

        card.append(head, checks, summary, boundary);
        frag.append(card);
      }
      grid.replaceChildren(frag);
    }

    const remList = byId("remaining-list");
    if (remList) {
      const frag = document.createDocumentFragment();
      for (const item of REMAINING_ITEMS) {
        frag.append(el("li", "", item[lang]));
      }
      remList.replaceChildren(frag);
    }
  }

  function renderTimelineControls() {
    const host = byId("timeline-filters");
    const copy = UI_COPY[lang];
    if (host) {
      host.setAttribute("aria-label", copy.filterLabel);
      const frag = document.createDocumentFragment();
      for (const cat of TIMELINE_CATEGORIES) {
        const count = cat.id === "all"
          ? TIMELINE_MILESTONES.length
          : TIMELINE_MILESTONES.filter(m => m.category === cat.id).length;
        const btn = el("button", "filter-pill");
        btn.type = "button";
        btn.dataset.category = cat.id;
        btn.setAttribute("aria-pressed", String(activeCategory === cat.id));
        btn.append(
          el("span", "", cat[lang]),
          el("span", "filter-pill-count", String(count))
        );
        btn.addEventListener("click", () => {
          activeCategory = cat.id;
          renderTimelineControls();
          renderTimelineList();
        });
        frag.append(btn);
      }
      host.replaceChildren(frag);
    }

    const sortBtn = byId("timeline-sort-btn");
    if (sortBtn) {
      sortBtn.setAttribute("aria-pressed", String(sortOrder === "asc"));
      const arrow = el("span", "sort-arrow", sortOrder === "desc" ? "↓" : "↑");
      arrow.setAttribute("aria-hidden", "true");
      const text = el("span", "", sortOrder === "desc" ? copy.sortNewest : copy.sortOldest);
      sortBtn.replaceChildren(arrow, text);
    }
  }

  function renderTimelineList() {
    const list = byId("timeline-list");
    const countEl = byId("timeline-count");
    const copy = UI_COPY[lang];
    const items = filterAndSortMilestones(TIMELINE_MILESTONES, activeCategory, sortOrder);

    if (countEl) {
      countEl.textContent = copy.showingCount(items.length, TIMELINE_MILESTONES.length);
    }
    if (!list) return;

    const categoryMap = new Map(TIMELINE_CATEGORIES.map(c => [c.id, c]));
    const frag = document.createDocumentFragment();

    for (const item of items) {
      const li = el("li", "tl-item");
      li.dataset.milestone = item.id;
      li.dataset.category = item.category;
      li.dataset.date = item.date;

      const dateCol = el("div", "tl-date-col");
      const timeEl = el("time", "tl-date", item.date);
      timeEl.setAttribute("datetime", item.date);
      dateCol.append(timeEl, el("span", "tl-date-kind", item.dateKind[lang]));

      const rail = el("div", "tl-rail");
      rail.setAttribute("aria-hidden", "true");
      rail.append(el("span", "tl-dot"));

      const cardWrap = el("div", "tl-card-wrap");
      const card = el("article", "tl-card");

      const top = el("div", "tl-card-top");
      const mobileDate = el("time", "tl-mobile-date", item.date);
      mobileDate.setAttribute("datetime", item.date);
      const catMeta = categoryMap.get(item.category);
      const catBadge = el("span", `tl-cat cat-${item.category}`, catMeta ? catMeta[lang] : item.category);
      top.append(mobileDate, catBadge);

      const title = el("h3", "tl-title", item.title[lang]);
      const summary = el("p", "tl-summary", item.summary[lang]);

      const metricsWrap = el("div", "tl-metrics");
      for (const m of item.metrics) {
        const chip = el("div", "metric-chip");
        const metricVal = typeof m.value === "string" ? m.value : m.value[lang];
        chip.append(
          el("strong", "metric-val", metricVal),
          el("span", "metric-lbl", m.label[lang])
        );
        metricsWrap.append(chip);
      }

      const foot = el("div", "tl-foot");
      const limit = el("p", "tl-limit");
      limit.append(
        el("span", "tl-limit-label", copy.limitLabel),
        document.createTextNode(item.limit[lang])
      );
      const linksWrap = el("div", "tl-links");
      for (const linkSpec of item.links) {
        linksWrap.append(makeExternalLink(linkSpec.href, linkSpec.label[lang]));
      }
      foot.append(limit, linksWrap);

      card.append(top, title, summary, metricsWrap, foot);
      cardWrap.append(card);
      li.append(dateCol, rail, cardWrap);
      frag.append(li);
    }

    list.replaceChildren(frag);
  }

  function renderHorizonCards() {
    const list = byId("horizon-cards");
    if (!list) return;
    const copy = UI_COPY[lang];
    const frag = document.createDocumentFragment();

    for (const stage of ROADMAP_HORIZON) {
      const li = el("li", "stage-card" + (stage.active ? " is-active" : ""));
      li.id = stage.id;
      li.dataset.stage = stage.id;

      const aside = el("div", "stage-aside");
      aside.append(
        el("span", "stage-index", `${copy.stagePrefix} ${stage.step}`),
        el("h3", "stage-title", stage.title[lang]),
        makeStatusPill(stage.status, stage.stageStatusLabel[lang]),
        el("p", "stage-dep", stage.dependency[lang])
      );

      const body = el("div", "stage-body");

      const currentBlock = el("div", "stage-block");
      currentBlock.append(
        el("span", "stage-block-label", copy.currentStateLabel),
        el("p", "", stage.currentState[lang])
      );

      const goalsBlock = el("div", "stage-block");
      goalsBlock.append(
        el("span", "stage-block-label", copy.goalsLabel),
        el("p", "", stage.goals[lang])
      );

      const nonClaimBlock = el("div", "stage-block stage-nonclaim");
      nonClaimBlock.append(
        el("span", "stage-block-label", copy.nonClaimsLabel),
        el("p", "", stage.nonClaims[lang])
      );

      body.append(currentBlock, goalsBlock, nonClaimBlock);

      if (Array.isArray(stage.links) && stage.links.length > 0) {
        const linksWrap = el("div", "stage-links");
        for (const linkSpec of stage.links) {
          linksWrap.append(makeExternalLink(linkSpec.href, linkSpec.label[lang]));
        }
        body.append(linksWrap);
      }

      li.append(aside, body);
      frag.append(li);
    }

    list.replaceChildren(frag);
  }

  function applyLanguage(persist = false) {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title = UI_COPY[lang].pageTitle;

    const nav = document.querySelector(".site-nav");
    if (nav) nav.setAttribute("aria-label", UI_COPY[lang].navLabel);

    for (const item of staticTranslations) {
      item.node.textContent = item[lang];
    }
    document.querySelectorAll('a[data-blog-link], .site-nav a[href="/blog/"], .site-nav a[href="/blog/zh/"]').forEach(link => {
      link.setAttribute("href", lang === "zh" ? "/blog/zh/" : "/blog/");
    });

    const toggle = byId("lang-toggle");
    if (toggle) {
      toggle.textContent = lang === "zh" ? "EN" : "中文";
      toggle.setAttribute("aria-label", lang === "zh" ? "Switch to English" : "切换到中文");
    }

    if (persist) {
      try { localStorage.setItem(LANG_STORAGE_KEY, lang); } catch {}
      const url = new URL(location.href);
      if (url.searchParams.has("lang")) {
        url.searchParams.set("lang", lang);
        history.replaceState(null, "", url);
      }
    }

    renderHorizonTrack();
    renderStatusLegend();
    renderCapabilities();
    renderTimelineControls();
    renderTimelineList();
    renderHorizonCards();
  }

  const toggleBtn = byId("lang-toggle");
  if (toggleBtn) {
    toggleBtn.addEventListener("click", () => {
      lang = lang === "en" ? "zh" : "en";
      applyLanguage(true);
    });
  }

  const sortBtn = byId("timeline-sort-btn");
  if (sortBtn) {
    sortBtn.addEventListener("click", () => {
      sortOrder = sortOrder === "desc" ? "asc" : "desc";
      renderTimelineControls();
      renderTimelineList();
    });
  }

  applyLanguage(false);
}

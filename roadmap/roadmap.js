"use strict";

/**
 * Hourwing Product Progress & Evolution Roadmap (data-driven renderer).
 *
 * Maintenance guide:
 * - Update MATURITY_TRACKS (20 equal-weight areas, 0–4 scale) as independent checks
 *   and public reports land; headline totals compute dynamically from item scores.
 * - Append new verified dated entries to TIMELINE_MILESTONES with exact workload,
 *   environment limits, and public GitHub evidence links.
 * - Strict CSP: never use inline styles or innerHTML; render via DOM & SVG helpers only.
 */

const byId = id => document.getElementById(id);
const LANG_STORAGE_KEY = "hourwing_lang_pref";
const SVG_NS = "http://www.w3.org/2000/svg";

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

const MATURITY_META = {
  latestActivityDate: "2026-12-28",
  recentWindowStart: "2026-12-22",
  recentWindowEnd: "2026-12-28",
  prevScore: null,
  delta: null,
};

/**
 * Multi-snapshot baseline registry (oldest -> newest).
 *
 * 2026-12-28 is the first scored baseline (delta === null; no +/- gains shown).
 * To publish a future snapshot with zero code changes:
 * 1. Update item scores & updatedAt in MATURITY_TRACKS.
 * 2. Append a new entry to BASELINE_SNAPSHOTS with its date and 20 item scores.
 *    The UI automatically activates the baseline comparison selector, total +Δ,
 *    track +Δ chips, and dual-segment SVG progress bars (.m-bar-delta).
 */
const BASELINE_SNAPSHOTS = [
  {
    id: "2026-12-28",
    date: "2026-12-28",
    label: {
      en: "2026-12-28 (Initial baseline)",
      zh: "2026-12-28（首期基线）",
    },
    scores: {
      "high-cardinality-memory": 3,
      "write-path-wal": 4,
      "alert-pushdown": 4,
      "promql-compliance": 4,
      "tenant-isolation": 2,
      "crash-recovery": 3,
      "preview-readiness": 3,
      "cardinality-governance": 4,
      "three-host-10m": 2,
      "six-host-expansion": 2,
      "cross-host-backup": 2,
      "cross-process-tracing": 0,
      "s3-archival-tiered": 2,
      "cold-indexing": 1,
      "temporal-identity": 2,
      "event-correlation": 2,
      "external-selectors": 2,
      "native-logs": 0,
      "native-traces": 0,
      "native-cross-signal": 0,
    },
  },
];

const DASHBOARD_FILTERS = [
  { id: "all", en: "All", zh: "全部" },
  { id: "active-now", en: "Active now", zh: "正在验证" },
  { id: "recent-7d", en: "Active (7d)", zh: "近 7 天工程" },
  { id: "needs-attention", en: "Open (<4/4)", zh: "待推进" },
];

const SCORE_LEVELS = [
  { score: 0, en: "Design / no evidence", zh: "仅设计或缺证", shortEn: "Design / no evidence", shortZh: "仅设计或缺证" },
  { score: 1, en: "Partial implementation", zh: "局部实现", shortEn: "Partial", shortZh: "局部实现" },
  { score: 2, en: "Scoped env pass", zh: "受限环境跑通", shortEn: "Scoped env pass", shortZh: "受限环境跑通" },
  { score: 3, en: "Full check pending", zh: "整项待验", shortEn: "Full check pending", shortZh: "整项待验" },
  { score: 4, en: "Verified in scope", zh: "指定范围已验", shortEn: "Verified in scope", shortZh: "指定范围已验" },
];

const MATURITY_TRACKS = [
  {
    id: "m1-preview",
    tone: "tone-m1",
    updatedAt: "2026-12-28",
    updateKind: "engineering",
    prevScore: null,
    delta: null,
    name: {
      en: "M1 · Metrics Engine & Developer Preview",
      zh: "M1 · 指标引擎与预览版工程",
    },
    remaining: {
      en: "Integrated-build CI, same-build memory/query re-tests, first-start readback after restore, shared-WAL target reconciliation; tenant isolation deferred.",
      zh: "整合版回归与同版 CI、同版历史内存与固定窗复测、恢复后首启读回收敛、共享 WAL 公开目标核对；租户隔离后移。",
    },
    note: {
      en: "PromQL suites (2,434/2,434 replay, 539/539 compliance), alert pushdown, and governance are verified within their stated scopes. Write-path score reflects approved engineering criteria while the published shared-WAL 0.95× target remains open (0.948×). Tenant isolation remains deferred. Remaining before preview: integrated-build CI, same-build history/query re-tests, and first-start readback after restore.",
      zh: "PromQL 双模式固定语料（2,434/2,434 回放、539/539 合规）、告警下推与基数治理已在注明范围验证；写路径按已批准工程口径计分，公开共享 WAL 0.95× 目标仍待核对（公开记录 0.948×）；租户尾延迟隔离后移。预览版剩余：整合版回归与同版 CI、同版历史内存与固定窗查询复测、恢复后首启读回收敛。",
    },
    items: [
      {
        id: "high-cardinality-memory",
        score: 3,
        prevScore: null,
        delta: null,
        updatedAt: "2026-12-28",
        activeNow: false,
        activityKind: "engineering",
        activityLabel: { en: "Review", zh: "复核" },
        en: "High-cardinality memory & soaks",
        zh: "高基数内存与长测",
        recentNote: {
          en: "Reviewed steady-state RSS growth and per-active-series footprint under 10× retired history; integrated build still awaits same-workload re-tests.",
          zh: "已复核十倍历史数据下的稳态内存增幅和每活跃序列占用，整合版仍待同负载复测。",
        },
        timelineId: "m-2026-12-19",
      },
      {
        id: "write-path-wal",
        score: 4,
        prevScore: null,
        delta: null,
        updatedAt: "2026-12-28",
        activeNow: false,
        activityKind: "check",
        activityLabel: { en: "Targeted check done", zh: "专项验证完成" },
        en: "Write path & WAL compaction",
        zh: "写入路径与压缩",
        recentNote: {
          en: "Series-key compression passed single-host checks with lower temporary index disk footprint and verified churn/restart readback; the optimization is kept in the integrated build while formal cluster performance remains untested.",
          zh: "序列键压缩已完成单机对照，临时索引占盘下降，序列换代和重启读回验证通过，优化已保留在整合版中。",
        },
        timelineId: "m-2026-12-15",
      },
      {
        id: "alert-pushdown",
        score: 4,
        prevScore: null,
        delta: null,
        updatedAt: "2026-12-28",
        activeNow: false,
        activityKind: "engineering",
        activityLabel: { en: "Tool regression", zh: "工具回归" },
        en: "Distributed alert pushdown & freshness",
        zh: "分布式告警下推与新鲜度",
        recentNote: {
          en: "Added an inter-node transfer verifier for alert pushdown and passed offline regression; alert freshness was not re-tested (full item independent check: 2026-12-23).",
          zh: "告警下推新增跨节点传输量核对工具，已通过离线回归，未重测告警新鲜度（完整分项独验日为 2026-12-23）。",
        },
        timelineId: "m-2026-12-20",
      },
      {
        id: "promql-compliance",
        score: 4,
        prevScore: null,
        delta: null,
        updatedAt: "2026-12-25",
        activeNow: false,
        activityKind: "verified",
        activityLabel: { en: "Independent check", zh: "独立验证" },
        en: "PromQL dual-mode replay & compliance",
        zh: "PromQL 双模式回放与合规",
        recentNote: {
          en: "Both single-node and local-cluster modes passed pinned corpus replay and compliance suites; results apply only to the tested build.",
          zh: "单机与本地集群均通过固定语料回放和合规测试，结论限于受测版本。",
        },
        timelineId: "m-2026-12-15",
      },
      {
        id: "tenant-isolation",
        score: 2,
        prevScore: null,
        delta: null,
        updatedAt: "2026-12-26",
        activeNow: false,
        activityKind: "blocked",
        activityLabel: { en: "Validation blocked", zh: "验证受阻" },
        en: "Tenant & product tail-latency isolation",
        zh: "租户与产品隔离",
        recentNote: {
          en: "Tail-latency variance under the same setup remains too wide; isolation requires low-noise validation and experimental scheduling stays off by default.",
          zh: "同配置下的尾延迟波动仍过大，隔离效果待低噪环境验证，实验开关默认关闭。",
        },
        timelineId: null,
      },
      {
        id: "crash-recovery",
        score: 3,
        prevScore: null,
        delta: null,
        updatedAt: "2026-12-28",
        activeNow: true,
        activityKind: "engineering",
        activityLabel: { en: "Integrated regression", zh: "整合回归中" },
        en: "Crash recovery & slow-disk evacuation",
        zh: "故障恢复与慢盘疏散",
        recentNote: {
          en: "Writes during expansion, node drain, and primary failover passed targeted regressions; full parallel verification continues on the integrated build.",
          zh: "扩容、节点疏散和主节点故障切换时的写入已通过定向回归，正在随整合版做完整并行复核。",
        },
        timelineId: "m-2026-12-08",
      },
      {
        id: "preview-readiness",
        score: 3,
        prevScore: null,
        delta: null,
        updatedAt: "2026-12-28",
        activeNow: true,
        activityKind: "engineering",
        activityLabel: { en: "Integrated regression", zh: "整合回归中" },
        en: "Preview packaging & release readiness",
        zh: "预览版交付与回归",
        recentNote: {
          en: "Membership changes and online backup passed targeted regressions, and integrated formatting/static checks are green; full test suites are still running and the preview has not been released.",
          zh: "成员变更和在线备份已通过定向回归，整合版格式与静态检查通过，完整测试仍在进行，预览版尚未放行。",
        },
        timelineId: null,
      },
      {
        id: "cardinality-governance",
        score: 4,
        prevScore: null,
        delta: null,
        updatedAt: "2026-12-28",
        activeNow: false,
        activityKind: "check",
        activityLabel: { en: "Partial check", zh: "部分验证" },
        en: "Cardinality governance & bilingual console",
        zh: "基数治理与双语控制台",
        recentNote: {
          en: "Console-to-engine compatibility regression passed and partial governance endpoints were checked on a shared cluster; full attribution remains under validation.",
          zh: "控制台与引擎的兼容性回归通过，共享集群已核对部分治理接口，完整归因仍待验证。",
        },
        timelineId: "m-2026-12-28",
      },
    ],
  },
  {
    id: "m1-production",
    tone: "tone-m1p",
    updatedAt: "2026-12-28",
    updateKind: "engineering",
    prevScore: null,
    delta: null,
    name: {
      en: "M1 · Production Hardening (v1.0)",
      zh: "M1 · 生产化增量（v1.0）",
    },
    remaining: {
      en: "Independent 3-host 10M series & real power-loss recovery, 6-host online expansion (balance ±10%, throughput ≥1.7× targets), cross-host backup/compatibility policy, cross-process tracing.",
      zh: "独立三机千万序列与真实断电恢复、六机在线扩容（均衡 ±10%、吞吐 ≥1.7× 为目标）、跨机备份迁移与兼容策略、跨进程追踪。",
    },
    note: {
      en: "Local multi-process and shared-cluster runs only earn scoped-environment credit (2/4). Independent 3-host 10M-series & real power-loss recovery, 6-host online expansion (balance ±10%, throughput ≥1.7× targets), cross-host backup/compatibility policy, and cross-process tracing remain open.",
      zh: "单机多进程与共享集群仅计受限环境分（2/4）；独立三机千万序列与真实断电恢复、六机在线扩容（均衡 ±10%、吞吐 ≥1.7× 为目标）、跨机备份迁移与正式兼容政策，以及跨进程追踪仍待推进与独立主机实测。",
    },
    items: [
      {
        id: "three-host-10m",
        score: 2,
        prevScore: null,
        delta: null,
        updatedAt: "2026-12-28",
        activeNow: false,
        activityKind: "engineering",
        activityLabel: { en: "Tool regression", zh: "工具回归" },
        en: "Independent 3-host 10M series & power-loss recovery",
        zh: "独立三机千万序列与真实断电恢复",
        recentNote: {
          en: "Three-host capacity preflight tooling passed offline regression; independent three-host 10M-series runs and real power-loss recovery remain untested.",
          zh: "三机容量预检工具已通过离线回归，独立三机千万序列和真实断电恢复仍待实测。",
        },
        timelineId: "m-2026-12-18",
      },
      {
        id: "six-host-expansion",
        score: 2,
        prevScore: null,
        delta: null,
        updatedAt: "2026-12-28",
        activeNow: false,
        activityKind: "check",
        activityLabel: { en: "Scoped env check", zh: "受限环境验证" },
        en: "Independent 6-host online expansion",
        zh: "独立六机在线扩容",
        recentNote: {
          en: "A shared Kubernetes cluster expanded from three to six nodes with verified tablet distribution; sustained writes during joins and independent-host performance remain open.",
          zh: "共享 Kubernetes 集群已从三节点扩至六节点并核对分片分布，扩容期间持续写入和独立主机性能仍待验证。",
        },
        timelineId: "m-2026-12-12",
      },
      {
        id: "cross-host-backup",
        score: 2,
        prevScore: null,
        delta: null,
        updatedAt: "2026-12-28",
        activeNow: false,
        activityKind: "check",
        activityLabel: { en: "Scoped env check", zh: "受限环境验证" },
        en: "Cross-host backup, migration & upgrade compatibility",
        zh: "跨机备份迁移与版本兼容",
        recentNote: {
          en: "Online backup and first reads after isolated restore were verified on a shared cluster; cross-release migration compatibility remains to be verified.",
          zh: "共享集群已核对在线备份和隔离恢复后的首读，跨发布版本迁移兼容性仍待验证。",
        },
        timelineId: null,
      },
      {
        id: "cross-process-tracing",
        score: 0,
        prevScore: null,
        delta: null,
        updatedAt: null,
        activeNow: false,
        activityKind: "none",
        activityLabel: { en: "No updates", zh: "无更新" },
        en: "Cross-process distributed tracing",
        zh: "跨进程追踪",
        recentNote: {
          en: "Cross-process tracing remains in planning with no verifiable implementation or test activity yet.",
          zh: "跨进程追踪仍在规划中，尚无可核实的实现或验证进展。",
        },
        timelineId: null,
      },
    ],
  },
  {
    id: "m2-cold-storage",
    tone: "tone-m2",
    updatedAt: "2026-12-28",
    updateKind: "engineering",
    prevScore: null,
    delta: null,
    name: {
      en: "M2 · Cold Storage & Scale",
      zh: "M2 · 冷存储与规模",
    },
    remaining: {
      en: "Real S3-compatible object offload boundary and large-scale cold indexing validation (no cloud production or 30M–100M series claim).",
      zh: "真实 S3 兼容对象存储卸载边界与大规模冷索引验证（不含云端生产或 3,000 万至 1 亿序列声称）。",
    },
    note: {
      en: "Local development tests already exercise archival, restore, caching, and tiered reads. S3-compatible object offload and larger-scale tiered indexing remain goals—no cloud production or 30M–100M series claim.",
      zh: "已有本地归档、恢复、缓存与冷热读开发验证。优先补真实 S3 兼容对象存储边界，冷索引局部实现不等于 3,000 万至 1 亿序列验证或云端生产保证。",
    },
    items: [
      {
        id: "s3-archival-tiered",
        score: 2,
        prevScore: null,
        delta: null,
        updatedAt: "2026-12-28",
        activeNow: false,
        activityKind: "check",
        activityLabel: { en: "Offline check", zh: "离线验证" },
        en: "Archival, restore, caching & tiered hot/cold reads",
        zh: "归档恢复、缓存及冷热分层读",
        recentNote: {
          en: "Verified offline S3 archival planning and invalid-request rejection; real object-storage upload and readback remain unverified.",
          zh: "已验证 S3 归档的离线规划和异常请求拒绝，真实对象存储的上传与读回仍待验证。",
        },
        timelineId: null,
      },
      {
        id: "cold-indexing",
        score: 1,
        prevScore: null,
        delta: null,
        updatedAt: "2026-12-28",
        activeNow: false,
        activityKind: "engineering",
        activityLabel: { en: "Partial impl", zh: "局部实现" },
        en: "Time-based placement & large-scale cold indexing",
        zh: "按时间放置与大规模冷索引",
        recentNote: {
          en: "Local regression passed for time-range cold index building; time-based placement policies and large-scale validation are still pending.",
          zh: "按查询时段构建冷索引的本地回归已通过，时间放置策略和大规模验证尚未完成。",
        },
        timelineId: null,
      },
    ],
  },
  {
    id: "m3-entity-context",
    tone: "tone-m3",
    updatedAt: "2026-12-28",
    updateKind: "engineering",
    prevScore: null,
    delta: null,
    name: {
      en: "M3 · Entity & Event Context",
      zh: "M3 · 实体与事件",
    },
    remaining: {
      en: "Persistent entity history service and unified online entity query endpoint.",
      zh: "持久化实体历史服务与统一在线实体查询入口。",
    },
    note: {
      en: "Offline development covers historical identity, pod replacement, IP reuse, late events, and external log/trace selectors. A persistent entity service and unified online query endpoint are still pending.",
      zh: "已离线验证历史身份、Pod 换代、IP 复用、迟到事件与外部日志/链路检索条件；持久化实体服务与统一在线查询入口尚未交付。",
    },
    items: [
      {
        id: "temporal-identity",
        score: 2,
        prevScore: null,
        delta: null,
        updatedAt: "2026-12-28",
        activeNow: false,
        activityKind: "check",
        activityLabel: { en: "Offline check", zh: "离线验证" },
        en: "Temporal identity & entity relationships",
        zh: "时态身份与实体关系",
        recentNote: {
          en: "Locally verified resolving service backends and historical readiness by node UID, distinguishing missing evidence from no match.",
          zh: "已在本地验证按节点 UID 回看服务后端和当时的就绪状态，可区分缺少证据与该节点无匹配。",
        },
        timelineId: null,
      },
      {
        id: "event-correlation",
        score: 2,
        prevScore: null,
        delta: null,
        updatedAt: "2026-12-28",
        activeNow: false,
        activityKind: "check",
        activityLabel: { en: "Local check", zh: "本地验证" },
        en: "Event correlation & historical metric lookup",
        zh: "事件关联与历史指标查询",
        recentNote: {
          en: "Added a host-callable API joining Pod history, events, and metrics, verified against local persistent storage.",
          zh: "新增可由宿主直接调用的 Pod 历史、事件与指标联查接口，已在本地持久化存储上验证。",
        },
        timelineId: null,
      },
      {
        id: "external-selectors",
        score: 2,
        prevScore: null,
        delta: null,
        updatedAt: "2026-12-28",
        activeNow: false,
        activityKind: "engineering",
        activityLabel: { en: "Merged & tested", zh: "合入与回归" },
        en: "External log & trace selector generation",
        zh: "外部日志及链路检索条件生成",
        recentNote: {
          en: "Merged and regression-tested offline examples generating external log and trace selectors from historical service backends and metrics.",
          zh: "已合入并回归按历史服务后端和指标生成外部日志与链路检索条件的离线示例。",
        },
        timelineId: null,
      },
    ],
  },
  {
    id: "m4-multi-signal",
    tone: "tone-m4",
    updatedAt: "2026-12-28",
    updateKind: "design",
    prevScore: null,
    delta: null,
    name: {
      en: "M4 · Native Multi-Signal Analytics",
      zh: "M4 · 原生多信号",
    },
    remaining: {
      en: "Design stage only: native log & trace storage/search and cross-signal joined queries follow M3.",
      zh: "仅设计阶段：原生日志/链路存查与跨信号联合查询在 M3 之后推进。",
    },
    note: {
      en: "All three design entries come from a single joint drill-down proposal and are not separate deliverables. Design stage only: metric exemplars carry trace references and M3 selectors describe external lookups—neither counts as native log/span storage or a general three-signal JOIN.",
      zh: "以上三项设计源于同一份联合下钻提案，不计为三项独立交付。仅设计阶段，指标 Exemplar 仅保存外部链路引用，检索条件计在 M3，均不构成原生日志/Span 存储或通用三信号 JOIN。",
    },
    links: [
      {
        label: { en: "Entity correlation design proposal", zh: "实体关联设计提案" },
        href: "https://github.com/hourwing/hourwing/blob/e90f052f54c3fa921ec3cf4d96657c6023fe95df/docs/design-proposals/entity-correlation-and-open-collectors.md",
      },
    ],
    items: [
      {
        id: "native-logs",
        score: 0,
        prevScore: null,
        delta: null,
        updatedAt: "2026-12-28",
        activeNow: false,
        activityKind: "design",
        activityLabel: { en: "Design only", zh: "仅设计" },
        en: "Native log storage & search",
        zh: "原生日志存查",
        recentNote: {
          en: "Design proposal specifies OTLP Logs and Loki field mapping and timestamp ownership; native log storage is not implemented.",
          zh: "设计稿明确了 OTLP Logs 与 Loki 日志的字段映射和时间归属，原生日志存查尚未实现。",
        },
        timelineId: null,
      },
      {
        id: "native-traces",
        score: 0,
        prevScore: null,
        delta: null,
        updatedAt: "2026-12-28",
        activeNow: false,
        activityKind: "design",
        activityLabel: { en: "Design only", zh: "仅设计" },
        en: "Native trace storage & search",
        zh: "原生链路存查",
        recentNote: {
          en: "Design proposal defines exact Trace ID lookup and bounded cross-window search rules; native trace storage is not implemented.",
          zh: "设计稿明确了按 Trace ID 精确定位及有界跨时间窗检索的规则，原生链路存查尚未实现。",
        },
        timelineId: null,
      },
      {
        id: "native-cross-signal",
        score: 0,
        prevScore: null,
        delta: null,
        updatedAt: "2026-12-28",
        activeNow: false,
        activityKind: "design",
        activityLabel: { en: "Design only", zh: "仅设计" },
        en: "Native cross-signal joined queries",
        zh: "跨信号联合查询",
        recentNote: {
          en: "Design proposal outlines drilling from anomalous metrics via entities and exemplars into traces and error logs; not yet implemented.",
          zh: "设计稿描述了从异常指标经实体和 Exemplar 定位链路、聚合错误日志的流程，尚未实现。",
        },
        timelineId: null,
      },
    ],
  },
];

const TIMELINE_CATEGORIES = [
  { id: "all", en: "All", zh: "全部" },
  { id: "durability", en: "Durability & Recovery", zh: "持久与恢复" },
  { id: "scale", en: "Scale & Memory", zh: "扩容与内存" },
  { id: "promql", en: "PromQL & Alerts", zh: "查询与告警" },
  { id: "governance", en: "Governance & Core", zh: "治理与源码" },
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

const UI_COPY = {
  en: {
    pageTitle: "Hourwing · Product Progress & Roadmap",
    navLabel: "Navigation",
    rubricLabel: "Scoring rubric",
    dashFilterLabel: "Filter product areas",
    filterLabel: "Filter milestones by category",
    crosslinksLabel: "Related resources",
    expandAll: "Expand all",
    collapseAll: "Collapse all",
    fractionSuffix: "",
    rubricPrefix: "20 equal-weight areas",
    totalLabel: "Total (20 equal-weight areas)",
    totalRemaining: "Close Developer Preview first, then v1.0 multi-host validation, then M2 / M3 / M4 by dependency.",
    limitLabel: "Scope & limit:",
    sortNewest: "Newest first",
    sortOldest: "Chronological (Nov → Dec)",
    showingCount: (shown, total) => `Showing ${shown} of ${total} milestones`,
    noUpdatesYet: "No updates yet",
    activeNowLabel: "Active now",
    updatedPrefix: "Updated ",
    designUpdateTag: "Design update",
    timelineLink: "Timeline ↓",
    baselineSingleNotice: date => `Baseline: ${date} initial (deltas start next snapshot)`,
    baselineCompareLabel: "Compare vs",
    baselineNoneOption: "Current snapshot only",
    backToDashboardPrefix: "↑ ",
    backToDashboardAria: name => `Jump back to dashboard area: ${name}`,
    dashFilterStatus: (filterId, shown, total) => {
      if (filterId === "active-now") {
        return `Showing ${shown} of ${total} areas · Active checks or regressions underway (includes ongoing optimization in verified areas).`;
      }
      if (filterId === "recent-7d") {
        return `Showing ${shown} of ${total} areas · Beijing last 7 calendar days (excluding design-only)`;
      }
      if (filterId === "needs-attention") {
        return `Showing ${shown} of ${total} areas · Lists areas below 4/4; switch to “Active now” or “Active (7d)” to see current work, including ongoing optimization in verified areas.`;
      }
      return "";
    },
  },
  zh: {
    pageTitle: "Hourwing · 产品进展与演进路线",
    navLabel: "导航",
    rubricLabel: "评分口径",
    dashFilterLabel: "按近期动态或状态筛选 20 项能力",
    filterLabel: "按类别筛选里程碑",
    crosslinksLabel: "延伸阅读",
    expandAll: "全部展开",
    collapseAll: "全部收起",
    fractionSuffix: " 分",
    rubricPrefix: "20 项等权",
    totalLabel: "总计（20 项等权）",
    totalRemaining: "先完成预览版收口，再推进 v1.0 独立多机验证，随后按依赖依次推进 M2 / M3 / M4。",
    limitLabel: "范围与边界：",
    sortNewest: "最新优先",
    sortOldest: "按时间正序（11月 → 12月）",
    showingCount: (shown, total) => `显示 ${shown} / ${total} 个里程碑`,
    noUpdatesYet: "暂无更新",
    activeNowLabel: "正在验证",
    updatedPrefix: "更新 ",
    designUpdateTag: "仅设计",
    timelineLink: "时间轴 ↓",
    baselineSingleNotice: date => `基线：${date} 首期（下期起支持对比）`,
    baselineCompareLabel: "基线对比",
    baselineNoneOption: "仅看当前快照",
    backToDashboardPrefix: "↑ ",
    backToDashboardAria: name => `返回进度仪表盘对应项：${name}`,
    dashFilterStatus: (filterId, shown, total) => {
      if (filterId === "active-now") {
        return `显示 ${shown} / ${total} 项 · 当前正在复核或回归的工作（包含已验范围内的持续优化）。`;
      }
      if (filterId === "recent-7d") {
        return `显示 ${shown} / ${total} 项 · 北京时间近 7 个自然日（不含纯设计更新）`;
      }
      if (filterId === "needs-attention") {
        return `显示 ${shown} / ${total} 项 · 待推进列出尚未满分的能力；查看当前工作请切换「正在验证」或「近 7 天工程」（包含已验范围内的持续优化）。`;
      }
      return "";
    },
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

function formatPct(pct) {
  const rounded = Math.round(pct * 10) / 10;
  return (Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)) + "%";
}

function formatShortDate(isoDate) {
  if (typeof isoDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return "";
  return isoDate.slice(5);
}

function matchesDashboardFilter(item, filterId, meta = MATURITY_META) {
  if (!filterId || filterId === "all") return true;
  if (filterId === "active-now") {
    return item.activeNow === true;
  }
  if (filterId === "recent-7d") {
    if (!item.updatedAt) return false;
    if (item.activityKind === "design" || item.activityKind === "none") return false;
    return item.updatedAt >= meta.recentWindowStart && item.updatedAt <= meta.recentWindowEnd;
  }
  if (filterId === "needs-attention") {
    return item.score < 4;
  }
  return true;
}

function filterMaturityTracks(tracks, filterId, meta = MATURITY_META) {
  const results = [];
  let matchedItems = 0;
  let totalItems = 0;
  for (const track of tracks) {
    totalItems += track.items.length;
    const items = track.items.filter(item => matchesDashboardFilter(item, filterId, meta));
    matchedItems += items.length;
    if (filterId === "all" || items.length > 0) {
      results.push({ track, items });
    }
  }
  return { tracks: results, matchedItems, totalItems };
}

function summarizeMaturity(tracks, baselineSnapshot = null) {
  const baselineScores = baselineSnapshot && baselineSnapshot.scores ? baselineSnapshot.scores : null;
  let totalScore = 0;
  let totalMax = 0;
  let totalItems = 0;
  let hasPrevTotal = true;
  let totalPrevScore = 0;
  const itemDeltas = new Map();

  const perTrack = tracks.map(track => {
    const score = track.items.reduce((acc, item) => acc + item.score, 0);
    const max = track.items.length * 4;
    const pct = max > 0 ? (score / max) * 100 : 0;

    let trackHasPrev = true;
    let trackPrevSum = 0;
    for (const item of track.items) {
      let itemPrev = null;
      if (baselineScores && item.id && typeof baselineScores[item.id] === "number") {
        itemPrev = baselineScores[item.id];
      } else if (typeof item.prevScore === "number") {
        itemPrev = item.prevScore;
      }
      if (itemPrev !== null) {
        trackPrevSum += itemPrev;
        if (item.id) itemDeltas.set(item.id, item.score - itemPrev);
      } else {
        trackHasPrev = false;
      }
    }

    const prevScore = trackHasPrev
      ? trackPrevSum
      : (typeof track.prevScore === "number" ? track.prevScore : null);
    const delta = prevScore !== null ? score - prevScore : (typeof track.delta === "number" ? track.delta : null);
    const deltaPct = delta !== null && delta > 0 && max > 0 ? (delta / max) * 100 : 0;
    if (prevScore !== null) totalPrevScore += prevScore;
    else hasPrevTotal = false;
    totalScore += score;
    totalMax += max;
    totalItems += track.items.length;
    return {
      id: track.id,
      score,
      max,
      pct,
      pctText: formatPct(pct),
      prevScore,
      delta,
      deltaPct,
      itemCount: track.items.length,
    };
  });
  const totalPct = totalMax > 0 ? (totalScore / totalMax) * 100 : 0;
  const totalDelta = hasPrevTotal ? totalScore - totalPrevScore : null;
  const totalDeltaPct = totalDelta !== null && totalMax > 0 ? (totalDelta / totalMax) * 100 : null;
  return {
    totalScore,
    totalMax,
    totalItems,
    totalPct,
    totalPctText: formatPct(totalPct),
    totalPrevScore: hasPrevTotal ? totalPrevScore : null,
    totalDelta,
    totalDeltaPct,
    itemDeltas,
    perTrack,
  };
}

function resolveBaselineSnapshot(snapshots, selectedId) {
  if (!Array.isArray(snapshots) || snapshots.length < 2) return null;
  if (!selectedId || selectedId === "none") return null;
  return snapshots.find(snap => snap.id === selectedId) || null;
}

function buildMilestoneAreaMap(tracks) {
  const map = new Map();
  for (const track of tracks) {
    for (const item of track.items) {
      if (!item.timelineId || !item.id) continue;
      if (!map.has(item.timelineId)) map.set(item.timelineId, []);
      map.get(item.timelineId).push({
        trackId: track.id,
        itemId: item.id,
        en: item.en,
        zh: item.zh,
      });
    }
  }
  return map;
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

function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, String(value));
  }
  return node;
}

function makeProgressBar(pct, deltaPct = 0) {
  const clamped = Math.max(0, Math.min(100, pct));
  const clampedDelta = Math.max(0, Math.min(clamped, deltaPct || 0));
  const baseWidth = Number((clamped - clampedDelta).toFixed(3));
  const deltaWidth = Number(clampedDelta.toFixed(3));
  const track = el("span", "m-bar-track");
  const svg = svgEl("svg", {
    class: "m-bar",
    viewBox: "0 0 100 8",
    preserveAspectRatio: "none",
    "aria-hidden": "true",
  });
  svg.append(
    svgEl("rect", { class: "m-bar-bg", x: 0, y: 0, width: 100, height: 8 }),
    svgEl("rect", { class: "m-bar-fill", x: 0, y: 0, width: baseWidth, height: 8 })
  );
  if (deltaWidth > 0) {
    svg.append(
      svgEl("rect", { class: "m-bar-delta", x: baseWidth, y: 0, width: deltaWidth, height: 8 })
    );
  }
  track.append(svg);
  return track;
}

function makeChevron() {
  const wrap = el("span", "track-chevron");
  wrap.setAttribute("aria-hidden", "true");
  const svg = svgEl("svg", {
    width: 14,
    height: 14,
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 2,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  });
  svg.append(svgEl("path", { d: "M6 3.5L10.5 8L6 12.5" }));
  wrap.append(svg);
  return wrap;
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

  let activeDashFilter = "all";
  let activeCategory = "all";
  let sortOrder = "desc";
  let activeSnapshots = BASELINE_SNAPSHOTS.slice();
  let compareBaselineId = activeSnapshots.length >= 2 ? activeSnapshots[activeSnapshots.length - 2].id : "none";
  const openTrackIds = new Set();
  const savedAllOpenTrackIds = new Set();
  let highlightTimer = null;
  let areaHighlightTimer = null;

  const staticTranslations = Array.from(document.querySelectorAll("[data-zh]"), node => ({
    node,
    en: node.textContent,
    zh: node.dataset.zh,
  }));

  function visibleTrackIds() {
    return Array.from(document.querySelectorAll("#maturity-tracks details.track-row"), node => node.dataset.track);
  }

  function syncExpandAllButton() {
    const btn = byId("toggle-all-tracks");
    if (!btn) return;
    const visible = visibleTrackIds();
    const allOpen = visible.length > 0 && visible.every(id => openTrackIds.has(id));
    btn.textContent = allOpen ? UI_COPY[lang].collapseAll : UI_COPY[lang].expandAll;
    btn.setAttribute("aria-expanded", String(allOpen));
  }

  function jumpToTimelineMilestone(targetId) {
    if (!targetId) return;
    let target = byId(targetId);
    if (!target && activeCategory !== "all") {
      activeCategory = "all";
      renderTimelineControls();
      renderTimelineList();
      target = byId(targetId);
    }
    if (!target) return;

    document.querySelectorAll("#timeline-list .tl-item.is-highlighted").forEach(node => {
      node.classList.remove("is-highlighted");
    });
    if (highlightTimer) {
      clearTimeout(highlightTimer);
      highlightTimer = null;
    }

    target.scrollIntoView({ behavior: "smooth", block: "center" });
    void target.offsetWidth;
    target.classList.add("is-highlighted");
    highlightTimer = setTimeout(() => {
      target.classList.remove("is-highlighted");
      highlightTimer = null;
    }, 2300);
  }

  function jumpToDashboardArea(trackId, itemId) {
    if (!trackId || !itemId) return;
    let target = byId(`area-${itemId}`);
    if (!target && activeDashFilter !== "all") {
      activeDashFilter = "all";
      openTrackIds.add(trackId);
      savedAllOpenTrackIds.add(trackId);
      renderMaturityDashboard();
      target = byId(`area-${itemId}`);
    } else {
      openTrackIds.add(trackId);
      if (activeDashFilter === "all") savedAllOpenTrackIds.add(trackId);
      const trackNode = document.querySelector(`#maturity-tracks details[data-track="${trackId}"]`);
      if (trackNode && !trackNode.open) {
        trackNode.open = true;
        syncExpandAllButton();
      }
      target = byId(`area-${itemId}`);
    }
    if (!target) return;

    document.querySelectorAll("#maturity-tracks .subitem-row.is-highlighted").forEach(node => {
      node.classList.remove("is-highlighted");
    });
    if (areaHighlightTimer) {
      clearTimeout(areaHighlightTimer);
      areaHighlightTimer = null;
    }

    target.scrollIntoView({ behavior: "smooth", block: "center" });
    void target.offsetWidth;
    target.classList.add("is-highlighted");
    areaHighlightTimer = setTimeout(() => {
      target.classList.remove("is-highlighted");
      areaHighlightTimer = null;
    }, 2300);
  }

  function renderBaselineControl() {
    const host = byId("baseline-control");
    if (!host) return;
    const copy = UI_COPY[lang];
    if (activeSnapshots.length < 2) {
      const firstDate = activeSnapshots[0]?.date || MATURITY_META.latestActivityDate;
      const pill = el("span", "baseline-pill");
      pill.dataset.baselineMode = "initial";
      const dot = el("span", "baseline-pill-dot");
      dot.setAttribute("aria-hidden", "true");
      pill.append(dot, el("span", "", copy.baselineSingleNotice(firstDate)));
      host.replaceChildren(pill);
      return;
    }

    const label = el("label", "baseline-label", copy.baselineCompareLabel);
    label.setAttribute("for", "baseline-compare-select");

    const select = el("select", "baseline-select");
    select.id = "baseline-compare-select";
    const priorSnapshots = activeSnapshots.slice(0, -1).reverse();
    for (const snap of priorSnapshots) {
      const opt = el("option", "", snap.label ? snap.label[lang] : snap.date);
      opt.value = snap.id;
      opt.selected = snap.id === compareBaselineId;
      select.append(opt);
    }
    const noneOpt = el("option", "", copy.baselineNoneOption);
    noneOpt.value = "none";
    noneOpt.selected = compareBaselineId === "none";
    select.append(noneOpt);

    select.addEventListener("change", () => {
      compareBaselineId = select.value;
      renderMaturityDashboard();
    });

    host.replaceChildren(label, select);
  }

  function renderDashboardFilters() {
    const host = byId("dashboard-filters");
    const statusEl = byId("dashboard-filter-status");
    const copy = UI_COPY[lang];
    const filtered = filterMaturityTracks(MATURITY_TRACKS, activeDashFilter, MATURITY_META);

    if (host) {
      host.setAttribute("aria-label", copy.dashFilterLabel);
      const frag = document.createDocumentFragment();
      for (const def of DASHBOARD_FILTERS) {
        const count = filterMaturityTracks(MATURITY_TRACKS, def.id, MATURITY_META).matchedItems;
        const btn = el("button", "dash-filter-btn");
        btn.type = "button";
        btn.dataset.dashFilter = def.id;
        btn.setAttribute("aria-pressed", String(activeDashFilter === def.id));
        btn.append(
          el("span", "", def[lang]),
          el("span", "dash-filter-count", String(count))
        );
        btn.addEventListener("click", () => {
          if (activeDashFilter === def.id) return;
          if (activeDashFilter === "all") {
            savedAllOpenTrackIds.clear();
            for (const id of openTrackIds) savedAllOpenTrackIds.add(id);
          }
          activeDashFilter = def.id;
          openTrackIds.clear();
          if (activeDashFilter === "all") {
            for (const id of savedAllOpenTrackIds) openTrackIds.add(id);
          } else {
            const nextFiltered = filterMaturityTracks(MATURITY_TRACKS, activeDashFilter, MATURITY_META);
            for (const entry of nextFiltered.tracks) openTrackIds.add(entry.track.id);
          }
          renderMaturityDashboard();
        });
        frag.append(btn);
      }
      host.replaceChildren(frag);
    }

    renderBaselineControl();

    if (statusEl) {
      const text = copy.dashFilterStatus(activeDashFilter, filtered.matchedItems, filtered.totalItems);
      statusEl.textContent = text;
      statusEl.hidden = !text;
    }
  }

  function renderMaturityDashboard() {
    const baselineSnap = resolveBaselineSnapshot(activeSnapshots, compareBaselineId);
    const summary = summarizeMaturity(MATURITY_TRACKS, baselineSnap);
    const statsById = new Map(summary.perTrack.map(s => [s.id, s]));
    const filtered = filterMaturityTracks(MATURITY_TRACKS, activeDashFilter, MATURITY_META);
    const copy = UI_COPY[lang];

    const pctEl = byId("maturity-pct");
    if (pctEl) pctEl.textContent = summary.totalPctText;

    const fracEl = byId("maturity-fraction");
    if (fracEl) fracEl.textContent = `${summary.totalScore} / ${summary.totalMax}${copy.fractionSuffix}`;

    const totalDeltaEl = byId("maturity-total-delta");
    if (totalDeltaEl) {
      if (typeof summary.totalDelta === "number") {
        const sign = summary.totalDelta > 0 ? "+" : "";
        const pctDelta = typeof summary.totalDeltaPct === "number"
          ? ` (${sign}${formatPct(summary.totalDeltaPct)})`
          : "";
        totalDeltaEl.textContent = `${sign}${summary.totalDelta}${pctDelta}`;
        totalDeltaEl.className = `total-delta-chip ${summary.totalDelta > 0 ? "is-positive" : summary.totalDelta < 0 ? "is-negative" : "is-flat"}`;
        totalDeltaEl.hidden = false;
      } else {
        totalDeltaEl.textContent = "";
        totalDeltaEl.hidden = true;
      }
    }

    renderDashboardFilters();

    const tracksHost = byId("maturity-tracks");
    if (tracksHost) {
      const frag = document.createDocumentFragment();
      for (const { track, items } of filtered.tracks) {
        const stats = statsById.get(track.id);
        const details = el("details", `track-row ${track.tone}`);
        details.dataset.track = track.id;
        details.open = openTrackIds.has(track.id);
        details.addEventListener("toggle", () => {
          if (details.open) openTrackIds.add(track.id);
          else openTrackIds.delete(track.id);
          if (activeDashFilter === "all") {
            if (details.open) savedAllOpenTrackIds.add(track.id);
            else savedAllOpenTrackIds.delete(track.id);
          }
          syncExpandAllButton();
        });

        const sum = el("summary", "track-summary");
        const labelWrap = el("span", "track-label-wrap");
        const dot = el("span", "track-dot");
        dot.setAttribute("aria-hidden", "true");
        const titleStack = el("span", "track-title-stack");
        const shortDate = formatShortDate(track.updatedAt);
        const isDesignTrack = track.updateKind === "design";
        const updatedText = isDesignTrack
          ? `${shortDate} · ${copy.designUpdateTag}`
          : `${copy.updatedPrefix}${shortDate}`;
        const updatedMeta = el("span", `track-updated${isDesignTrack ? " is-design" : ""}`, updatedText);
        updatedMeta.dataset.updateKind = track.updateKind;
        titleStack.append(el("span", "track-name", track.name[lang]), updatedMeta);
        labelWrap.append(dot, titleStack);

        const bar = makeProgressBar(stats.pct, stats.deltaPct);

        const scoreWrap = el("span", "track-score");
        scoreWrap.append(
          el("span", "track-score-frac", `${stats.score} / ${stats.max}`),
          el("span", "track-score-sep", "·"),
          el("span", "track-score-pct", stats.pctText)
        );
        if (typeof stats.delta === "number" && stats.delta > 0) {
          scoreWrap.append(el("span", "track-delta-chip", `+${stats.delta}`));
        }

        sum.append(labelWrap, bar, scoreWrap, makeChevron());

        const body = el("div", "track-body");
        const list = el("ul", "subitem-list");
        for (const item of items) {
          const li = el("li", "subitem-row");
          if (item.id) li.id = `area-${item.id}`;
          li.dataset.areaId = item.id || "";
          li.dataset.score = String(item.score);
          li.dataset.activityKind = item.activityKind;
          li.dataset.activeNow = item.activeNow === true ? "true" : "false";
          if (item.updatedAt) li.dataset.updatedAt = item.updatedAt;

          const mainCol = el("div", "subitem-main");
          const headLine = el("div", "subitem-head");
          headLine.append(el("span", "subitem-name", item[lang]));
          if (item.timelineId) {
            const tlLink = el("a", "subitem-tl-link", copy.timelineLink);
            tlLink.href = `#${item.timelineId}`;
            tlLink.dataset.timelineTarget = item.timelineId;
            tlLink.addEventListener("click", event => {
              event.preventDefault();
              jumpToTimelineMilestone(item.timelineId);
            });
            headLine.append(tlLink);
          }
          mainCol.append(headLine, el("p", "subitem-summary", item.recentNote[lang]));

          const level = SCORE_LEVELS[item.score];
          const right = el("div", "subitem-right");

          const activityClasses = ["subitem-activity"];
          if (item.activityKind === "blocked") activityClasses.push("is-blocked");
          if (item.activeNow === true) activityClasses.push("is-active-now");
          const activityWrap = el("span", activityClasses.join(" "));
          if (item.activeNow === true) {
            const activeTag = el("span", "active-now-inline");
            const activeDot = el("span", "active-now-dot");
            activeDot.setAttribute("aria-hidden", "true");
            activeTag.append(activeDot, document.createTextNode(copy.activeNowLabel));
            activityWrap.append(activeTag);
            if (item.updatedAt) {
              const activeSep = el("span", "subitem-activity-sep", "·");
              activeSep.setAttribute("aria-hidden", "true");
              activityWrap.append(activeSep);
            }
          }
          if (item.updatedAt) {
            const dateNode = el("time", "subitem-date", formatShortDate(item.updatedAt));
            dateNode.setAttribute("datetime", item.updatedAt);
            const sep = el("span", "subitem-activity-sep", "·");
            sep.setAttribute("aria-hidden", "true");
            const activityTag = el("span", `activity-tag kind-${item.activityKind}`, item.activityLabel[lang]);
            activityWrap.append(dateNode, sep, activityTag);
          } else if (item.activeNow !== true) {
            activityWrap.append(el("span", "subitem-date is-none", copy.noUpdatesYet));
          }

          const scoreCell = el("span", "subitem-score-wrap");
          scoreCell.append(el("span", "subitem-score", `${item.score}/4`));
          const itemDelta = item.id && summary.itemDeltas.has(item.id) ? summary.itemDeltas.get(item.id) : null;
          if (typeof itemDelta === "number" && itemDelta !== 0) {
            const sign = itemDelta > 0 ? "+" : "";
            scoreCell.append(el("span", `subitem-delta-chip${itemDelta < 0 ? " is-negative" : ""}`, `${sign}${itemDelta}`));
          }

          right.append(
            activityWrap,
            el("span", `score-pill score-${item.score}`, level[lang]),
            scoreCell
          );

          li.append(mainCol, right);
          list.append(li);
        }

        const noteBox = el("div", "track-note-box");
        noteBox.append(el("p", "track-note-text", track.note[lang]));
        if (Array.isArray(track.links) && track.links.length > 0) {
          for (const linkSpec of track.links) {
            noteBox.append(makeExternalLink(linkSpec.href, linkSpec.label[lang]));
          }
        }

        body.append(list, noteBox);
        details.append(sum, body);
        frag.append(details);
      }
      tracksHost.replaceChildren(frag);
    }

    syncExpandAllButton();

    const rubricHost = byId("maturity-rubric");
    if (rubricHost) {
      rubricHost.setAttribute("aria-label", copy.rubricLabel);
      const frag = document.createDocumentFragment();
      frag.append(el("span", "rubric-head-item", copy.rubricPrefix));
      for (const level of SCORE_LEVELS) {
        const item = el("span", "rubric-item");
        item.append(
          el("span", `rubric-num score-${level.score}`, String(level.score)),
          el("span", "", lang === "zh" ? level.shortZh : level.shortEn)
        );
        frag.append(item);
      }
      rubricHost.replaceChildren(frag);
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
    const milestoneAreaMap = buildMilestoneAreaMap(MATURITY_TRACKS);
    const frag = document.createDocumentFragment();

    for (const item of items) {
      const li = el("li", "tl-item");
      const milestoneAnchorId = `m-${item.date}`;
      li.id = milestoneAnchorId;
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

      const linkedAreas = milestoneAreaMap.get(milestoneAnchorId);
      if (linkedAreas && linkedAreas.length > 0) {
        const backWrap = el("div", "tl-area-links");
        for (const area of linkedAreas) {
          const backLink = el("a", "tl-back-link", copy.backToDashboardPrefix + area[lang]);
          backLink.href = `#area-${area.itemId}`;
          backLink.dataset.areaTarget = area.itemId;
          backLink.dataset.trackTarget = area.trackId;
          backLink.setAttribute("aria-label", copy.backToDashboardAria(area[lang]));
          backLink.addEventListener("click", event => {
            event.preventDefault();
            jumpToDashboardArea(area.trackId, area.itemId);
          });
          backWrap.append(backLink);
        }
        top.append(backWrap);
      }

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

  function applyLanguage(persist = false) {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title = UI_COPY[lang].pageTitle;

    const nav = document.querySelector(".site-nav");
    if (nav) nav.setAttribute("aria-label", UI_COPY[lang].navLabel);
    const crosslinks = document.querySelector(".rm-crosslinks");
    if (crosslinks) crosslinks.setAttribute("aria-label", UI_COPY[lang].crosslinksLabel);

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

    renderMaturityDashboard();
    renderTimelineControls();
    renderTimelineList();
  }

  const toggleBtn = byId("lang-toggle");
  if (toggleBtn) {
    toggleBtn.addEventListener("click", () => {
      lang = lang === "en" ? "zh" : "en";
      applyLanguage(true);
    });
  }

  const toggleAllBtn = byId("toggle-all-tracks");
  if (toggleAllBtn) {
    toggleAllBtn.addEventListener("click", () => {
      const visible = visibleTrackIds();
      const shouldOpen = !visible.every(id => openTrackIds.has(id));
      openTrackIds.clear();
      if (shouldOpen) {
        for (const id of visible) openTrackIds.add(id);
      }
      if (activeDashFilter === "all") {
        savedAllOpenTrackIds.clear();
        for (const id of openTrackIds) savedAllOpenTrackIds.add(id);
      }
      document.querySelectorAll("#maturity-tracks details.track-row").forEach(node => {
        node.open = shouldOpen;
      });
      syncExpandAllButton();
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

  // Clean read/preview handle for offline automated verification of multi-baseline delta rendering
  if (typeof window !== "undefined") {
    window.__hourwingRoadmap = Object.freeze({
      getSnapshots: () => activeSnapshots.slice(),
      previewSnapshots: nextSnapshots => {
        if (!Array.isArray(nextSnapshots) || nextSnapshots.length === 0) return;
        activeSnapshots = nextSnapshots.slice();
        compareBaselineId = activeSnapshots.length >= 2
          ? activeSnapshots[activeSnapshots.length - 2].id
          : "none";
        renderMaturityDashboard();
      },
      resetSnapshots: () => {
        activeSnapshots = BASELINE_SNAPSHOTS.slice();
        compareBaselineId = activeSnapshots.length >= 2
          ? activeSnapshots[activeSnapshots.length - 2].id
          : "none";
        renderMaturityDashboard();
      },
    });
  }
}

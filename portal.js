"use strict";

const I18N = {
  zh: {
    page_title: "Hourwing — 双盘落盘再确认的分布式时序数据库（Rust）",
    nav_home: "首页",
    nav_bench: "压测报告",
    nav_grafana: "真实数据 (Grafana)",
    nav_console: "控制台",
    hero_kicker: "RUST 分布式时序数据库 · 单二进制 · RF=2 同步确认",
    hero_title: "双盘落盘再确认的分布式时序数据库",
    hero_lead:
      "面向 Prometheus 与 Grafana：每笔 HTTP 204 均等待主备双副本完成 WAL fdatasync 落盘，单二进制内置原生 PromQL、RouteKey 租户隔离与按需存算分离。",
    cta_console: "体验在线控制台",
    cta_bench: "查看压测报告",
    cta_quick: "快速开始",
    badge_license: "Apache-2.0 · GitHub 已开源 ↗",
    badge_promql: "PromQL 3.16.0 官方语料 2,434 / 2,434 (100%)",
    badge_tla: "TLA+ / TLC + 23k 故障种子仿真",
    kpi1_label: "200 万序列 · 冷写后 60 秒平均吞吐",
    kpi1_delta: "60s 窗口较 VM v1.158.0 高 +23.2%（后 30s 504.3k vs 574.7k/s）",
    kpi2_label: "60 秒窗口写入尾延迟 p99",
    kpi2_delta: "较 VM (3,462.9 ms) 降低 91.3% · 0 写入错误",
    kpi3_label: "5k 序列瞬时 sum() & 10× 隔离",
    kpi3_delta: "预填 5m /api/v1/query 快 VM 4.28× · 10× 突发 1.072×",
    kpi4_label: "窗口末 CPU 与常驻内存",
    kpi4_delta: "6.80 µs/点 · RSS 4.28 GiB（低于 VM 4.90 GiB 12.7%）",
    arch_kicker: "架构与组件",
    arch_title: "组件拓扑：核心必选与按需可选一览",
    arch_more: "逐轮证据与 SHA-256 →",
    svg_leg_req: "必选 — 核心单二进制（3 节点 RF=2 集群）",
    svg_leg_opt: "可选 — 同二进制扩容与运维组件",
    svg_leg_ext: "外部生态 — 复用现有监控栈",
    svg_bypass: "一体化模式（--role=all）：客户端直连存储节点，无需额外部署无状态网关",
    req_required: "必选",
    req_optional: "可选",
    req_external: "外部生态",
    cs1_t: "存储集群与节点 mTLS",
    cs1_d: "单一二进制（--role=all|storage）内嵌 OpenRaft、PacificA RF=2 双盘 WAL、32 Tablet、PromQL、Retention TTL 与 hourwing cert 证书。",
    cs2_t: "无状态网关、控制台与 CLI",
    cs2_d: "扩容查询并发时按需加零盘 --role=gateway，搭配零依赖 /console/ 与 hourwing status 完成自监控巡检。",
    cs3_t: "采集器与 Grafana",
    cs3_d: "直接对接现有 Prometheus / Grafana Alloy / OTel 远写与 Grafana 看板，无任何定制采集器绑定。",
    contract_kicker: "持久性与验证边界",
    contract_title: "持久化契约与已验证边界",
    c1_t: "1. 同步写入契约",
    c1_d: "主备双副本 WAL fdatasync 落盘后返回 HTTP 204；换主由 Raft Lease Fencing 隔离旧主；缺第二副本时 fail-closed 拒写。",
    c2_t: "2. 基准测试环境",
    c2_d: "公开的 VM 对照与 30m 长测均在单台 4 vCPU / 16 GiB SSD 主机运行 3 逻辑节点；单机卷不等同物理多盘故障域。",
    c3_t: "3. 已验证与下一阶段",
    c3_d: "已验 TLA+/TLC、23k 故障种子及真实 SIGKILL/SIGTERM 原盘重启零丢数；跨物理机断电与失盘将在独立三机 G7 验证。",
    quick_kicker: "快速开始与部署",
    quick_title: "快速安装与部署：Docker Compose / 二进制 / Kubernetes",
    download_json: "下载基准结果 JSON ↓",
    quick_desc:
      "Apache-2.0 源码已在 GitHub 公开（预编译包与 GHCR 镜像将在 M1 收尾后随 v0.1.0 发布）。本地卷用于体验，生产 RF=2 请部署在 3 台独立主机。",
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
    cmp_kicker: "架构定位",
    cmp_title: "与主流时序方案的核心取舍",
    col_dim: "维度",
    row1_k: "写入确认",
    row1_hw: "同步 RF=2 双盘 WAL fdatasync；缺副本 fail-closed 拒写",
    row1_vm: "默认异步内存缓冲确认（可选 RF=2，非双盘同步 fsync）",
    row1_mimir: "Classic 多数内存确认；Ingest-Storage 依赖 Kafka 提交",
    row1_thanos: "Hashring 多数确认（RF=2 quorum=1，RF=3 quorum=2）",
    row2_k: "部署形态",
    row2_hw: "单二进制（--role=all|gateway|storage 按需拆分）",
    row2_vm: "3 个二进制（vminsert / vmstorage / vmselect）",
    row2_mimir: "多微服务 + 对象存储（+ 可选 Kafka）",
    row2_thanos: "Receive / Querier / Store / Compactor + 对象存储",
    row3_k: "PromQL",
    row3_hw: "Prometheus 3.16.0 官方求值语料 100%（2,434/2,434）",
    row3_vm: "MetricsQL（高兼容，部分边界语义有差异）",
    row3_mimir: "上游 Prometheus PromQL",
    row3_thanos: "上游 Prometheus PromQL",
    row4_k: "租户隔离",
    row4_hw: "RouteKey 独立分片（10× 瞬时查询 1.072×，写入 1.281×）",
    row4_vm: "按 AccountID 区分，共享底层合并队列",
    row4_mimir: "按 X-Scope-OrgID 隔离块与限流",
    row4_thanos: "按 THANOS-TENANT 隔离 TSDB",
    row5_k: "同机实测 (2M/60s)",
    row5_hw: "529.5k/s（后 30s 504.3k）· 写 p99 301.9 ms · 5k 瞬时 12.86 ms · 4.28 GiB",
    row5_vm: "429.7k/s（后 30s 574.7k）· 写 p99 3,462.9 ms · 5k 瞬时 55.08 ms · 4.90 GiB",
    row5_mimir: "面向多机云集群（未纳入 4 vCPU 单机对照）",
    row5_thanos: "面向多集群汇聚（未纳入 4 vCPU 单机对照）",
  },
  en: {
    page_title: "Hourwing — Distributed TSDB Where Every Write ACK Is Dual-Disk Durable",
    nav_home: "Home",
    nav_bench: "Benchmarks",
    nav_grafana: "Live Data (Grafana)",
    nav_console: "Console",
    hero_kicker: "RUST DISTRIBUTED TSDB · SINGLE BINARY · SYNCHRONOUS RF=2",
    hero_title: "A Distributed TSDB Where Every Write ACK Is Dual-Disk Durable",
    hero_lead:
      "Built for Prometheus and Grafana: every HTTP 204 waits for both replicas to fdatasync their WAL, with native PromQL, RouteKey tenant isolation, and optional compute/storage split in one binary.",
    cta_console: "Open Live Console",
    cta_bench: "View Benchmarks",
    cta_quick: "Quickstart",
    badge_license: "Apache-2.0 · Open Source on GitHub ↗",
    badge_promql: "PromQL 3.16.0 Eval 2,434 / 2,434 (100%)",
    badge_tla: "TLA+ / TLC + 23k Fault Seeds",
    kpi1_label: "2M-Series 60s Post-Cold-Write Avg",
    kpi1_delta: "+23.2% vs VM v1.158.0 over 60s (last 30s: 504.3k vs 574.7k/s)",
    kpi2_label: "60s Write Tail Latency (p99)",
    kpi2_delta: "91.3% lower than VM (3,462.9 ms) · 0 write errors",
    kpi3_label: "5k-Series Instant sum() & 10× Isolation",
    kpi3_delta: "Prefilled 5m /api/v1/query 4.28× faster than VM · 1.072× at 10×",
    kpi4_label: "End-of-Window CPU & RSS",
    kpi4_delta: "6.80 µs/pt · 4.28 GiB RSS (12.7% below VM 4.90 GiB)",
    arch_kicker: "ARCHITECTURE & COMPONENTS",
    arch_title: "Component Topology: Required vs Optional",
    arch_more: "Full receipts & SHA-256 →",
    svg_leg_req: "REQUIRED — Core single binary (3-node RF=2 cluster)",
    svg_leg_opt: "OPTIONAL — Same-binary scale-out & ops UI",
    svg_leg_ext: "EXTERNAL — Existing ecosystem (BYO)",
    svg_bypass: "Converged mode (--role=all): clients connect directly to Storage nodes — no separate Gateway required",
    req_required: "Required",
    req_optional: "Optional",
    req_external: "External (BYO)",
    cs1_t: "Storage Cluster & Peer mTLS",
    cs1_d: "One binary (--role=all|storage) runs OpenRaft, PacificA RF=2 dual-WAL, 32 tablets, PromQL, Retention TTL, and hourwing cert mTLS.",
    cs2_t: "Gateway, Console & CLI",
    cs2_d: "Add zero-disk --role=gateway to scale queries independently, plus /console/ & hourwing status for dependency-free ops.",
    cs3_t: "Collectors & Grafana",
    cs3_d: "Keep your existing Prometheus / Alloy / OTel Remote Write senders and Grafana dashboards — zero custom agent lock-in.",
    contract_kicker: "DURABILITY & VERIFICATION BOUNDARY",
    contract_title: "Protocol Guarantees vs Verified Test Scope",
    c1_t: "1. Synchronous Write Contract",
    c1_d: "HTTP 204 returns only after primary + secondary WAL fdatasync; Raft lease fencing isolates stale primaries; missing 2nd replica fails closed.",
    c2_t: "2. Benchmark Environment",
    c2_d: "Published VM comparisons & 30m soak run 3 logical nodes on one 4 vCPU / 16 GiB SSD host. Local volumes on one host are not physical failure domains.",
    c3_t: "3. Verified vs Next Stage",
    c3_d: "Verified today: TLA+/TLC, 23k fault-fs seeds, and real SIGKILL/SIGTERM restart with 0 ACK loss. Multi-host power/disk loss belongs to upcoming 3-host G7.",
    quick_kicker: "QUICKSTART & DEPLOYMENT",
    quick_title: "Get Started: Docker Compose, Binary, or Kubernetes",
    download_json: "Download Benchmark JSON ↓",
    quick_desc:
      "Apache-2.0 source is live on GitHub (prebuilt v0.1.0 binaries & GHCR images follow after M1). Local Docker volumes are for evaluation; use 3 physical hosts for production RF=2 fault tolerance.",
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
    row1_k: "Write ACK",
    row1_hw: "Sync RF=2 dual-WAL fdatasync; fail-closed if under-replicated",
    row1_vm: "Async memory buffer ACK (optional RF=2 without dual fsync)",
    row1_mimir: "Classic: quorum memory ACK; Ingest-Storage: Kafka commit",
    row1_thanos: "Hashring quorum ACK (RF=2 quorum=1, RF=3 quorum=2)",
    row2_k: "Deployment",
    row2_hw: "Single binary (--role=all|gateway|storage)",
    row2_vm: "3 binaries (vminsert / vmstorage / vmselect)",
    row2_mimir: "Microservices + object store (+ optional Kafka)",
    row2_thanos: "Receive / Querier / Store / Compactor + object store",
    row3_k: "PromQL",
    row3_hw: "Prometheus 3.16.0 eval corpus 100% (2,434/2,434)",
    row3_vm: "MetricsQL (broadly compatible, subtle diffs)",
    row3_mimir: "Upstream Prometheus PromQL",
    row3_thanos: "Upstream Prometheus PromQL",
    row4_k: "Tenant Isolation",
    row4_hw: "RouteKey per-scope parts (10× query 1.072×, write 1.281×)",
    row4_vm: "AccountID partitioning on shared merge queues",
    row4_mimir: "Per-org blocks & limits (X-Scope-OrgID)",
    row4_thanos: "Per-tenant TSDB (THANOS-TENANT)",
    row5_k: "Same-Host (2M / 60s)",
    row5_hw: "529.5k/s (last 30s 504.3k) · write p99 301.9 ms · 5k query 12.86 ms · 4.28 GiB",
    row5_vm: "429.7k/s (last 30s 574.7k) · write p99 3,462.9 ms · 5k query 55.08 ms · 4.90 GiB",
    row5_mimir: "Cloud cluster target (not in 4 vCPU single-host run)",
    row5_thanos: "Multi-cluster target (not in 4 vCPU single-host run)",
  },
};

const LANG_STORAGE_KEY = "hourwing_lang_pref";

function currentLang() {
  try {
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
    ? `+${gain}% vs ${vmName} over 60s (last 30s: ${hwLast30} vs ${vmLast30}/s)`
    : `60s 窗口较 ${vmName} 高 +${gain}%（后 30s ${hwLast30} vs ${vmLast30}/s）`);

  set("kpi-write-p99", format(hw.steady_p99_ms, 1) + " ms");
  const vmP99 = format(vm.steady_p99_ms, 1) + " ms";
  const reduction = format((1 - hw.steady_p99_ms / vm.steady_p99_ms) * 100, 1);
  set("kpi-write-p99-delta", en
    ? `${reduction}% lower than VM (${vmP99}) · ${hw.steady_errors_total} write errors`
    : `较 VM (${vmP99}) 降低 ${reduction}% · ${hw.steady_errors_total} 写入错误`);

  set("kpi-query-p99", format(hwQuery.query_alone_ms, 2) + " ms");
  const speed = format(vmQuery.query_alone_ms / hwQuery.query_alone_ms, 2);
  const noise = format(hwQuery.query_b10_ratio, 3);
  set("kpi-query-delta", en
    ? `Prefilled 5m /api/v1/query ${speed}× faster than VM · ${noise}× at 10×`
    : `预填 5m /api/v1/query 快 VM ${speed}× · 10× 突发 ${noise}×`);

  if (Number.isFinite(hw.steady_cpu_us) && Number.isFinite(vm.steady_cpu_us) && vm.steady_cpu_us > 0
      && Number.isFinite(hw.rss_steady_gib) && Number.isFinite(vm.rss_steady_gib) && vm.rss_steady_gib > 0) {
    const cpuDelta = (hw.steady_cpu_us / vm.steady_cpu_us - 1) * 100;
    const cpuSign = cpuDelta > 0 ? "+" : "";
    const memSave = format((1 - hw.rss_steady_gib / vm.rss_steady_gib) * 100, 1);
    set("kpi-efficiency", `${cpuSign}${format(cpuDelta, 1)}% CPU`);
    set("kpi-eff-delta", en
      ? `${format(hw.steady_cpu_us, 2)} µs/pt · ${format(hw.rss_steady_gib, 2)} GiB RSS (${memSave}% below VM ${format(vm.rss_steady_gib, 2)} GiB)`
      : `${format(hw.steady_cpu_us, 2)} µs/点 · RSS ${format(hw.rss_steady_gib, 2)} GiB（低于 VM ${format(vm.rss_steady_gib, 2)} GiB ${memSave}%）`);
  }

  for (const [key, write, query] of [["hw", hw, hwQuery], ["vm", vm, vmQuery]]) {
    if (!Number.isFinite(write.rss_steady_gib)) continue;
    const steady = format(write.steady_sps / 1000, 1) + "k/s";
    const last30 = format(write.last30_sps / 1000, 1) + "k";
    const p99 = format(write.steady_p99_ms, 1) + " ms";
    const queryP99 = format(query.query_alone_ms, 2) + " ms";
    const rss = format(write.rss_steady_gib, 2) + " GiB";
    const metrics = en
      ? [`${steady} (last 30s ${last30})`, `write p99 ${p99}`, `5k query ${queryP99}`, rss]
      : [`${steady}（后 30s ${last30}）`, `写 p99 ${p99}`, `5k 瞬时 ${queryP99}`, rss];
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
    .catch(() => {});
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

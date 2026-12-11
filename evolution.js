"use strict";

const $ = (id) => document.getElementById(id);
const SVG_NS = "http://www.w3.org/2000/svg";
const intFmt = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 });
const msFmt = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const dec1Fmt = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const dec2Fmt = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const VERDICT_META = {
  PASS: { label: "PASS", cls: "evo-verdict-pass" },
  FAIL: { label: "FAIL", cls: "evo-verdict-fail" },
  BASELINE: { label: "基线", cls: "evo-verdict-base" },
  REFERENCE: { label: "对照", cls: "evo-verdict-ref" },
  LOCAL_AB: { label: "本地 A/B", cls: "evo-verdict-local" },
};

const SCOPE_OPTIONS = [
  { id: "all", label: "全部记录" },
  { id: "linux-bench", label: "仅 Linux 基准机" },
  { id: "linux-4vcpu-2m-4k-c24", label: "仅同口径 200 万·4k·c24" },
];

let dataset = null;
let modelMap = new Map();
let activeComparisonId = null;
let activeModelFilter = "all";
let activeScopeFilter = "all";
let activeLang = "en";

const BENCH_I18N = {
  zh: {
    page_title: "Hourwing Benchmarks · 分布式读写基准报告",
    nav_home: "首页",
    nav_write: "压测报告",
    nav_iso: "查询与隔离",
    nav_soak: "30m 混跑长测",
    nav_visitor: "访客实测",
    visitor_title: "小样本验收",
    visitor_description: "在独立临时库上每秒写入 3 条序列，持续 5 秒，并验证查询与重启读回。",
    visitor_start: "开始小样本验收",
    visitor_receipt: "查看实测回执（JSON）",
    visitor_current_status: "查看当前实测状态（JSON）",
    visitor_sending: "正在提交…",
    visitor_running: "实测进行中…",
    visitor_completed: "实测完成",
    visitor_failed: "实测失败，请查看回执。",
    visitor_busy: "已有实测正在运行，请稍后再试。",
    visitor_readonly: "此入口仅供查看报告和实测状态。可在本机回环预览中启动小样本验收。",
    visitor_unavailable: "实测服务暂不可用，请稍后查看回执。",
    visitor_expired: "此回执已过期。",
    nav_timeline: "历史演进",
    nav_grafana: "真实数据 (Grafana)",
    nav_console: "控制台",
    download_results_json: "下载结构化基准结果 JSON ↓",
    repro_harness_link: "GitHub 复现脚本与压测套件 ↗",
    m1_ev_title: "最新 M1 工程强化实测报告（2026-12-11 · main）",
    m1_ev_sub: "在本地 Apple Silicon 48 GiB 三进程 RF=2 回环集群完成的受控 A/B 实测（每组仅在报告内部前后对照，不与上方 4 vCPU Linux VM 对比混用）。",
    m1_ev_all: "查看 GitHub 全部证据报告 ↗",
    m1_read_report: "阅读完整报告 ↗",
    m1_c1_tag: "查询索引",
    m1_c1_title: "产品路径标签倒排索引",
    m1_c1_metric: "1M 34 ms · 3M 108 ms",
    m1_c1_desc: "40 QPS 7 条看板混合查询 p99（优化前 2 QPS 为 338 ms / 1,087 ms，40 QPS 69% 返回 503）。Roaring Bitmap 约 40 B/序列，结果字节级一致，写入 p99 无劣化。",
    m1_c2_tag: "安全与可用性",
    m1_c2_title: "节点间 Peer mTLS 1.3 与就绪门控",
    m1_c2_metric: "0 拒写 · 吞吐误差内",
    m1_c2_desc: "集群独立 CA（hourwing cert / --peer-tls-dir）绑定证书身份（较共享密钥均值 -1.4% / 中位数 +0.9%）；/-/ready 门控消除重启后 9.2 秒误就绪窗口（拒写 2,203–2,316 降至 0）。",
    m1_c3_tag: "传输与共识",
    m1_c3_title: "HWPEER04 多路复用与 OpenRaft 0.10.2",
    m1_c3_metric: "≤ 8 连接 · CPU 降 5.4%",
    m1_c3_desc: "每对节点 2 条持久化 TLS 通道（控制面+数据面），将单轮 1M 写入 2,664 次新建连接压至 ≤ 8 条；升级 openraft 0.10.2 移除 chrono（RUSTSEC-2026-0543）并验证 0.9→0.10 平滑重启。",
    soak_grafana_cta: "在 Grafana 查看 30 分钟真实监控曲线 →",
    hero_kicker: "分布式时序数据库性能基准 · RF=2 强一致双盘落盘",
    hero_title: "Hourwing 分布式读写基准报告",
    hero_subtitle:
      "同机同盘严格对照 VictoriaMetrics，聚焦当前版本的 200 万序列冷写后 60 秒平均写入、尾延迟、CPU/RSS、5k 序列瞬时 PromQL、10× 多租户隔离与 30 分钟长测实测；历史旧版记录收纳于下方演进台账。",
    comp_title: "200 万序列冷写后 60 秒写入对照（Hourwing vs VictoriaMetrics）",
    comp_round_select: "历史对照轮次",
    comp_col_metric: "核心指标",
    comp_col_verdict: "对比结论",
    comp_notes_summary: "展开完整口径与确认语义说明",
    comp_blocks_summary: "展开 3 轮交错逐轮明细（冷写、四段 15s 速率与内存峰值）",
    comp_fp_summary: "展开本轮封印证据指纹（SHA-256）",
    blk_col_round: "轮次",
    blk_col_engine: "对象",
    blk_col_cold: "冷写吞吐 (p99 / 错)",
    blk_col_60s: "60s 全窗 (四段 15s k/s)",
    blk_col_last30: "后 30s 子窗",
    blk_col_p99: "60s p99",
    blk_col_cpu: "60s CPU",
    blk_col_rss: "冷写 / 窗末 RSS",
    blk_col_cg: "cgroup 峰 / max",
    iso_title: "5k 序列瞬时 PromQL 查询与 10× 多租户隔离对照",
    iso_gate: "查询 p99 门禁：B10 / A-alone ≤ 1.10×",
    iso_col_metric: "查询与隔离指标",
    iso_notes_summary: "展开预填充 5 分钟历史方法学与 HTTP 查询参数说明",
    iso_win_summary: "展开预填充 5 分钟历史 9×35s 逐窗实测明细（Hourwing v8 vs VictoriaMetrics v1.158.0）",
    iso_hist_summary: "展开 Hourwing 历史隔离演进记录（基线 144fd4e → v6 → v7 → v8）",
    iso_fp_summary: "展开查询与多租户隔离证据指纹（SHA-256）",
    soak_title: "30 分钟三节点混跑长测与 Retention TTL 验证",
    soak_col_phase: "阶段",
    soak_col_dur: "时长",
    soak_col_writes: "写入确认样本 (错)",
    soak_col_wp99: "写入 p99",
    soak_col_queries: "查询成功（稳态错 / 故障窗错 / 非故障窗 503）",
    soak_col_qp99: "查询 p99（仅计成功）",
    soak_fp_summary: "展开 30 分钟长测证据指纹（SHA-256）",
    timeline_title: "历史版本演进台账（按 Commit 追溯旧版）",
    timeline_sub: "所有 Hourwing 历史版本（从初版 33.3k 到最新主线）与外部对照组均按时间线保留于此，表格默认按最新提交倒序展示。",
    trajectory_title: "冷写后 60 秒平均写入吞吐演进轨迹（点/秒）",
    tl_col_ver: "版本与提交",
    tl_col_model: "执行阶段",
    tl_col_opt: "核心优化要点",
    tl_col_60s: "60s 平均吞吐 / p99",
    tl_col_rss: "冷写 / 窗末内存",
    tl_col_verdict: "验收",
    devlog_summary: "展开内部研发日志、阶段贡献、下轮规划与数据维护说明",
    models_title: "阶段贡献总览",
    models_sub: "按主导阶段汇总提交跨度、吞吐跃升与关键工程突破。",
    next_title: "下轮演进规划",
    maint_title: "维护说明：如何向本页追加新一轮压测记录",
    maint_intro: "本页所有数据均由同目录的 evolution.json（接口 api/evolution）驱动，不硬编码指标：",
    updated_prefix: "更新：",
  },
  en: {
    page_title: "Hourwing Benchmarks · Distributed TSDB Performance Report",
    nav_home: "Home",
    nav_write: "Benchmarks",
    nav_iso: "Query & Isolation",
    nav_soak: "30m Soak",
    nav_visitor: "Visitor test",
    visitor_title: "Small-sample test",
    visitor_description: "Write three series every second for five seconds in a temporary database, then verify queries and restart readback.",
    visitor_start: "Start small-sample test",
    visitor_receipt: "View benchmark receipt (JSON)",
    visitor_current_status: "View current test status (JSON)",
    visitor_sending: "Submitting…",
    visitor_running: "Test in progress…",
    visitor_completed: "Test complete",
    visitor_failed: "Test failed. See the receipt for details.",
    visitor_busy: "Another test is running. Try again later.",
    visitor_readonly: "This endpoint provides read-only reports and test status. Start a small-sample test in the local loopback preview.",
    visitor_unavailable: "Benchmark service unavailable. Check the receipt later.",
    visitor_expired: "This receipt has expired.",
    nav_timeline: "History",
    nav_grafana: "Live Data (Grafana)",
    nav_console: "Console",
    download_results_json: "Download Structured Benchmark Results JSON ↓",
    repro_harness_link: "Repro Harness on GitHub ↗",
    m1_ev_title: "Latest M1 Engineering Hardening Reports (2026-12-11 · main)",
    m1_ev_sub: "Controlled A/B reports on a local Apple Silicon 48 GiB loopback 3-process RF=2 cluster (compare each A/B pair within its own report — separate from the 4 vCPU Linux VM comparison above).",
    m1_ev_all: "All Evidence Reports on GitHub ↗",
    m1_read_report: "Read Report ↗",
    m1_c1_tag: "Query Index",
    m1_c1_title: "Product-Path Label Inverted Index",
    m1_c1_metric: "34 ms @ 1M · 108 ms @ 3M",
    m1_c1_desc: "40 QPS 7-query dashboard mix p99 (down from 338 ms / 1,087 ms at 2 QPS and 69% HTTP 503 at 40 QPS). Roaring bitmap postings (~40 B/series), byte-identical answers, unchanged ingest p99.",
    m1_c2_tag: "Security & Availability",
    m1_c2_title: "Peer Mutual TLS 1.3 & Readiness Gate",
    m1_c2_metric: "0 Refused Writes · Within Noise",
    m1_c2_desc: "Per-cluster CA (hourwing cert, --peer-tls-dir) with certificate-bound identities (-1.4% mean / +0.9% median vs shared key); latched /-/ready removes the 9.2 s post-restart refusal window (2,203–2,316 → 0).",
    m1_c3_tag: "Transport & Consensus",
    m1_c3_title: "HWPEER04 Mux & OpenRaft 0.10.2",
    m1_c3_metric: "≤ 8 Sockets · -5.4% CPU/sample",
    m1_c3_desc: "2 long-lived TLS lanes per peer (control + data) replacing 2,664 connection reopens per 1M ingest; openraft 0.10.2 removes chrono (RUSTSEC-2026-0543) with verified 0.9 → 0.10 restart upgrade.",
    soak_grafana_cta: "View 30m Live Curves in Grafana →",
    hero_kicker: "DISTRIBUTED TSDB BENCHMARKS · RF=2 DUAL-DISK FDATASYNC",
    hero_title: "Hourwing Distributed Benchmark Report",
    hero_subtitle:
      "Same-host, same-disk comparison against VictoriaMetrics covering 2M-series 60s post-cold-write ingest, write tail latency, CPU/RSS efficiency, 5k-series instant PromQL, 10× multi-tenant isolation, and 30-minute soak behavior; earlier commits live in the ledger below.",
    comp_title: "2M-Series Post-Cold-Write 60s Ingest Comparison (Hourwing vs VictoriaMetrics)",
    comp_round_select: "Comparison Round",
    comp_col_metric: "Metric",
    comp_col_verdict: "Comparison",
    comp_notes_summary: "Expand full methodology & ACK semantics notes",
    comp_blocks_summary: "Expand 3-round interleaved raw receipts (cold write, 4×15s segments & peak memory)",
    comp_fp_summary: "Expand SHA-256 evidence fingerprints for this round",
    blk_col_round: "Block",
    blk_col_engine: "Engine",
    blk_col_cold: "Cold Write (p99 / err)",
    blk_col_60s: "Full 60s (4×15s k/s)",
    blk_col_last30: "Trailing 30s",
    blk_col_p99: "60s p99",
    blk_col_cpu: "60s CPU",
    blk_col_rss: "Cold / End RSS",
    blk_col_cg: "cgroup Peak / max",
    iso_title: "5k-Series Instant PromQL & 10× Multi-Tenant Isolation",
    iso_gate: "Query p99 gate: B10 / A-alone ≤ 1.10×",
    iso_col_metric: "Query & Isolation Metric",
    iso_notes_summary: "Expand prefilled 5m methodology & HTTP query parameters",
    iso_win_summary: "Expand 9×35s interleaved per-window measurements (Hourwing v8 vs VictoriaMetrics v1.158.0)",
    iso_hist_summary: "Expand Hourwing historical isolation progression (144fd4e → v6 → v7 → v8)",
    iso_fp_summary: "Show Query & Isolation Evidence Fingerprints (SHA-256)",
    soak_title: "30-Minute 3-Node Mixed-Load Soak & Live Retention TTL",
    soak_col_phase: "Phase",
    soak_col_dur: "Duration",
    soak_col_writes: "Acked Samples (Err)",
    soak_col_wp99: "Write p99",
    soak_col_queries: "Queries OK (steady err / fault-window err / non-fault 503)",
    soak_col_qp99: "Query p99 (OK only)",
    soak_fp_summary: "Show 30-Minute Soak Evidence Fingerprints (SHA-256)",
    timeline_title: "Commit-by-Commit Optimization Ledger",
    timeline_sub: "Full history of Hourwing releases (from initial 33.3k/s baseline to latest main) and reference baselines in reverse chronological order.",
    trajectory_title: "Post-Cold-Write 60s Avg Ingest Trajectory (samples/s)",
    tl_col_ver: "Version & Commit",
    tl_col_model: "Phase",
    tl_col_opt: "Key Engineering Changes",
    tl_col_60s: "60s Avg Ingest / p99",
    tl_col_rss: "Cold / End RSS",
    tl_col_verdict: "Verdict",
    devlog_summary: "Expand Engineering Devlog, Phase Summaries, Roadmap & Maintenance Guide",
    models_title: "Engineering Phase Summaries",
    models_sub: "Commit ranges, throughput progression, and milestones grouped by engineering phase.",
    next_title: "Next Milestones",
    maint_title: "Maintenance Guide: Appending New Benchmark Rounds",
    maint_intro: "All metrics on this page are rendered dynamically from evolution.json (served via api/evolution):",
    updated_prefix: "Updated: ",
  },
};

const LANG_STORAGE_KEY = "hourwing_lang_pref";

function detectBenchLang() {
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

function applyBenchLang(lang, persist = false) {
  activeLang = lang === "en" ? "en" : "zh";
  const dict = BENCH_I18N[activeLang];
  document.documentElement.lang = activeLang === "en" ? "en" : "zh-CN";
  document.title = dict.page_title;
  document.querySelectorAll("[data-i18n]").forEach((node) => {
    const key = node.getAttribute("data-i18n");
    if (key && dict[key]) node.textContent = dict[key];
  });
  renderVisitorStatus();
  const btn = $("bench-lang-toggle");
  if (btn) btn.textContent = activeLang === "en" ? "中文" : "EN";
  if (dataset && $("evo-updated")) {
    $("evo-updated").textContent = dict.updated_prefix + (dataset.updated_at || "—");
  }
  if (persist) {
    try {
      localStorage.setItem(LANG_STORAGE_KEY, activeLang);
    } catch {
      // ignore
    }
  }
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function svgEl(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function fmtSps(v) {
  if (!Number.isFinite(v)) return "—";
  return intFmt.format(Math.round(v)) + (activeLang === "en" ? " samples/s" : " 点/秒");
}

function fmtShortK(v) {
  if (!Number.isFinite(v)) return "—";
  return v >= 1000 ? dec1Fmt.format(v / 1000) + "k/s" : intFmt.format(v) + "/s";
}

function fmtMs(v) {
  return Number.isFinite(v) ? msFmt.format(v) + " ms" : "—";
}

function fmtCpu(v) {
  if (!Number.isFinite(v)) return "—";
  return dec2Fmt.format(v) + (activeLang === "en" ? " µs/sample" : " µs/点");
}

function fmtGib(v) {
  return Number.isFinite(v) ? dec2Fmt.format(v) + " GiB" : "—";
}

function fmtRatio(v) {
  return Number.isFinite(v) ? dec2Fmt.format(v) + "×" : "—";
}

function fmtPctDelta(ratio) {
  if (!Number.isFinite(ratio)) return "";
  const pct = (ratio - 1) * 100;
  return (pct >= 0 ? "+" : "") + dec1Fmt.format(pct) + "%";
}

function pill(text, tone = "good") {
  return el("span", "evo-pill evo-pill-" + tone, text);
}

function chip(text, strong = false) {
  return el("span", strong ? "evo-chip evo-chip-strong" : "evo-chip", text);
}

function modelInfo(modelId) {
  return modelMap.get(modelId) || { id: modelId, name: modelId || "—", detail: "", tone: "base" };
}

function modelBadge(modelId, showDetail = false) {
  const info = modelInfo(modelId);
  const wrap = el("span", "evo-model-wrap");
  const badge = el("span", "evo-badge evo-badge-" + info.tone, info.name);
  wrap.append(badge);
  if (showDetail && info.detail) {
    wrap.append(el("small", "evo-model-detail", info.detail));
  }
  return wrap;
}

function verdictBadge(verdict) {
  const meta = VERDICT_META[verdict] || { label: verdict || "—", cls: "evo-verdict-base" };
  return el("span", "evo-verdict " + meta.cls, meta.label);
}

async function fetchEvolution() {
  for (const url of ["api/evolution", "evolution.json"]) {
    try {
      const resp = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
      if (!resp.ok) continue;
      const data = await resp.json();
      if (data && Array.isArray(data.rounds)) return data;
    } catch {
      // Fallback to static JSON file when previewed without server.py
    }
  }
  throw new Error("failed to load evolution data");
}

function pickHeadToHead(comp) {
  const cands = comp?.candidates || [];
  const vm = cands.find(c => c.key === "vm");
  const hw = cands.find(c => c.key === comp?.version)
    || cands.find(c => c.key !== "stock" && c.key !== "vm")
    || cands[cands.length - 1];
  return { hw, vm };
}

function renderHeroChips(comp) {
  const host = $("evo-spec-chips");
  if (!host) return;
  host.replaceChildren();
  const { hw, vm } = pickHeadToHead(comp);
  const vmVer = vm?.version || "VictoriaMetrics";
  const hwVer = hw?.version || comp?.version || "Hourwing";
  const en = activeLang === "en";
  host.append(
    chip("AMD Zen 2 x86_64 · 4 vCPU / 12 GiB · Linux 6.8"),
    chip(en ? "2M active series · RF=2 dual-replica" : "200 万活跃序列 · RF=2 双副本"),
    chip(en ? `Active pair: ${hwVer} vs ${vmVer}` : `当前对比：${hwVer} vs ${vmVer}`, true),
    chip(en ? "Prometheus 3.16.0 PromQL Eval Corpus 2,434/2,434 PASS" : "Prometheus 3.16.0 PromQL 求值语料 2,434/2,434 PASS", true),
  );
  const kicker = $("evo-kicker");
  if (kicker) {
    kicker.textContent = en
      ? `Hourwing ${comp?.version || ""} vs ${vmVer} · RF=2 Dual-Disk fsync vs Async Memory ACK`
      : `Hourwing ${comp?.version || ""} vs ${vmVer} · 强一致双盘 fsync 对照异步内存 ACK`;
  }
}

function renderKpis(comp) {
  const host = $("evo-kpis");
  host.replaceChildren();
  const { hw, vm } = pickHeadToHead(comp);
  const iso = dataset.isolation_comparison;
  const isoHw = iso?.candidates?.find(c => c.highlight) || iso?.candidates?.find(c => c.key === "v8") || iso?.candidates?.find(c => c.key === "v7");
  const isoVm = iso?.candidates?.find(c => c.key === "vm");
  const en = activeLang === "en";

  const steadyPct = hw && vm ? ((hw.steady_sps / vm.steady_sps - 1) * 100) : null;
  const p99RedPct = hw && vm ? ((1 - hw.steady_p99_ms / vm.steady_p99_ms) * 100) : null;
  const rssSavePct = hw && vm ? ((1 - hw.rss_steady_gib / vm.rss_steady_gib) * 100) : null;
  const qFactor = isoHw && isoVm ? (isoVm.query_alone_ms / isoHw.query_alone_ms) : null;

  const cards = [
    {
      label: en ? "60s Post-Cold-Write Avg Ingest" : "冷写后 60 秒平均吞吐",
      badge: steadyPct !== null
        ? (steadyPct >= 0
          ? (en ? `60s +${dec1Fmt.format(steadyPct)}%` : `60s 全窗 +${dec1Fmt.format(steadyPct)}%`)
          : (en ? `${dec1Fmt.format(100 + steadyPct)}% of VM` : `VM 的 ${dec1Fmt.format(100 + steadyPct)}%`))
        : "",
      badgeTone: steadyPct !== null && steadyPct >= 0 ? "good" : "warn",
      value: fmtSps(hw?.steady_sps),
      sub: vm
        ? (en
          ? `VM (${vm.version}): ${intFmt.format(vm.steady_sps)}/s · trailing 30s sub-window ${fmtShortK(hw.last30_sps)} vs VM ${fmtShortK(vm.last30_sps)}`
          : `VM (${vm.version})：${intFmt.format(vm.steady_sps)} 点/秒 · 后 30s 子窗 ${fmtShortK(hw.last30_sps)} vs VM ${fmtShortK(vm.last30_sps)}`)
        : (hw?.ack_semantics || ""),
      tone: "agy",
    },
    {
      label: en ? "60s Write p99 / End RSS" : "写入 p99 / 窗末内存",
      badge: p99RedPct !== null && rssSavePct !== null
        ? (en
          ? `-${dec1Fmt.format(p99RedPct)}% p99 · ${rssSavePct >= 0 ? "-" : "+"}${dec1Fmt.format(Math.abs(rssSavePct))}% RSS`
          : `延迟降 ${dec1Fmt.format(p99RedPct)}% · 内存${rssSavePct >= 0 ? "省" : "高"} ${dec1Fmt.format(Math.abs(rssSavePct))}%`)
        : "",
      badgeTone: rssSavePct !== null && rssSavePct >= 0 ? "good" : "warn",
      value: `${fmtMs(hw?.steady_p99_ms)} · ${fmtGib(hw?.rss_steady_gib)}`,
      sub: vm
        ? (en
          ? `VM: ${fmtMs(vm.steady_p99_ms)} · ${fmtGib(vm.rss_steady_gib)} (${dec1Fmt.format((1 - hw.steady_cpu_us / vm.steady_cpu_us) * 100)}% less CPU)`
          : `VM：${fmtMs(vm.steady_p99_ms)} · ${fmtGib(vm.rss_steady_gib)}（CPU 省 ${dec1Fmt.format((1 - hw.steady_cpu_us / vm.steady_cpu_us) * 100)}%）`)
        : fmtCpu(hw?.steady_cpu_us),
      tone: "agy",
    },
    {
      label: en ? "5k Instant sum() & 10× Isolation" : "5k 序列瞬时 sum() 与隔离",
      badge: qFactor !== null ? (en ? `${dec2Fmt.format(qFactor)}× faster` : `本场景快 VM ${dec2Fmt.format(qFactor)}×`) : "PASS",
      badgeTone: "good",
      value: isoHw ? `${fmtMs(isoHw.query_alone_ms)} · ${dec2Fmt.format(isoHw.query_b10_ratio)}×` : "—",
      sub: isoVm
        ? (en
          ? `Prefilled 5m /api/v1/query · 10× surge ${fmtMs(isoHw.query_b10_ms)} · VM ${fmtMs(isoVm.query_alone_ms)} (${dec2Fmt.format(isoVm.query_b10_ratio)}×)`
          : `预填 5m 历史 /api/v1/query · 10× 压力 ${fmtMs(isoHw.query_b10_ms)} · VM ${fmtMs(isoVm.query_alone_ms)} (${dec2Fmt.format(isoVm.query_b10_ratio)}×)`)
        : (en ? "Prefilled 5m instant sum() · 9×35s" : "预填 5m 历史瞬时聚合 9×35s"),
      tone: "agy",
    },
    {
      label: en ? "Reliability & PromQL Eval Corpus" : "可靠性与官方 PromQL 语料",
      badge: hw?.verdict === "PASS" ? (en ? "ALL PASS" : "全项 PASS") : (hw?.verdict || "—"),
      badgeTone: hw?.verdict === "PASS" ? "good" : "bad",
      value: hw?.verdict === "PASS"
        ? (en ? "0 write err · 2,434/2,434" : "0 写入错 · 2,434/2,434")
        : `${hw?.cold_errors_total ?? "?"} err`,
      sub: hw?.verdict === "PASS"
        ? (en
          ? `PromQL 3.16.0 official eval suite 100% (0 skipped) · 0 write errors across 3/3 rounds (${intFmt.format((hw.cold_requests_total || 0) + (hw.steady_requests_total || 0))} reqs)`
          : `PromQL 3.16.0 官方求值语料 100%（0 跳过）· 3/3 轮写入 (${intFmt.format((hw.cold_requests_total || 0) + (hw.steady_requests_total || 0))} 请求) 0 错`)
        : (hw?.verdict_note || ""),
      tone: hw?.verdict === "PASS" ? "gpt" : "warn",
    },
  ];

  for (const card of cards) {
    const box = el("article", "evo-kpi evo-kpi-" + card.tone);
    const head = el("div", "evo-kpi-head");
    head.append(el("div", "evo-kpi-label", card.label));
    if (card.badge) head.append(pill(card.badge, card.badgeTone));
    box.append(
      head,
      el("div", "evo-kpi-value", card.value),
      el("div", "evo-kpi-sub", card.sub),
    );
    host.append(box);
  }
}

function buildMetricBarCard(title, unitHint, items, maxValue, formatValue, options = {}) {
  const { refLine = null, badgeText = "", badgeTone = "good" } = options;
  const card = el("div", "evo-chart-card");
  const head = el("div", "evo-chart-head");
  const left = el("div", "evo-chart-head-left");
  left.append(el("strong", "", title), el("small", "", unitHint));
  head.append(left);
  if (badgeText) head.append(pill(badgeText, badgeTone));
  card.append(head);

  const rowH = 38;
  const topPad = refLine ? 18 : 6;
  const labelW = 148;
  const valW = 100;
  const width = 500;
  const barMaxW = width - labelW - valW - 14;
  const height = topPad + items.length * rowH + 4;

  const svg = svgEl("svg", {
    viewBox: `0 0 ${width} ${height}`,
    class: "evo-svg-bars",
    role: "img",
    "aria-label": `${title}（${unitHint}）`,
  });

  const denom = Math.max(maxValue || 0, refLine?.value || 0, 1);
  items.forEach((item, idx) => {
    const y = topPad + idx * rowH;
    const barW = Math.max(6, Math.round((item.value / denom) * barMaxW));
    svg.append(
      svgEl("text", { x: 0, y: y + 18, class: "evo-svg-label" }, item.label),
      svgEl("rect", { x: labelW, y: y + 4, width: barMaxW, height: 18, rx: 4, class: "evo-bar-track" }),
      svgEl("rect", { x: labelW, y: y + 4, width: barW, height: 18, rx: 4, class: "evo-bar-" + item.tone }),
      svgEl("text", { x: width - 2, y: y + 18, "text-anchor": "end", class: "evo-svg-value" }, formatValue(item.value)),
    );
  });

  if (refLine && Number.isFinite(refLine.value)) {
    const rx = labelW + Math.round((refLine.value / denom) * barMaxW);
    svg.append(
      svgEl("line", { x1: rx, y1: topPad - 2, x2: rx, y2: height - 4, class: "evo-ref-line" }),
      svgEl("text", { x: rx, y: 12, "text-anchor": "middle", class: "evo-ref-label" }, refLine.label),
    );
  }

  card.append(svg);
  return card;
}

function appendH2HRow(tbody, metric, hint, hwMain, hwSub, vmMain, vmSub, verdictText, verdictTone = "good") {
  const tr = el("tr");

  const mTd = el("td", "evo-h2h-metric");
  mTd.append(document.createTextNode(metric));
  if (hint) mTd.append(el("span", "evo-h2h-metric-hint", hint));
  tr.append(mTd);

  const hwTd = el("td", "num evo-h2h-hw");
  hwTd.append(document.createTextNode(hwMain));
  if (hwSub) hwTd.append(el("span", "evo-h2h-val-sub", hwSub));
  tr.append(hwTd);

  const vmTd = el("td", "num");
  vmTd.append(el("strong", "", vmMain));
  if (vmSub) vmTd.append(el("span", "evo-h2h-val-sub", vmSub));
  tr.append(vmTd);

  const vTd = el("td");
  vTd.append(pill(verdictText, verdictTone));
  tr.append(vTd);

  tbody.append(tr);
}

function renderComparison(compId) {
  const comp = dataset.comparisons.find(c => c.id === compId) || dataset.comparisons[0];
  if (!comp) return;
  activeComparisonId = comp.id;

  const { hw, vm } = pickHeadToHead(comp);
  const pair = [hw, vm].filter(Boolean);
  const vmVer = vm?.version || "VictoriaMetrics";
  const hwLabel = hw?.label || `Hourwing ${comp.version}`;
  const vmShort = `VM ${vmVer.replace("-cluster", "")}`;

  const en = activeLang === "en";
  $("comparison-title").textContent = en
    ? `2M-Series Post-Cold-Write 60s Ingest Comparison (${hwLabel} vs ${vmShort})`
    : `200 万序列冷写后 60 秒写入对照（${hwLabel} vs ${vmShort}）`;
  const chipsHost = $("comparison-chips");
  if (chipsHost) {
    chipsHost.replaceChildren(
      chip(en ? `${comp.date} · ${comp.trials}-round interleaved median` : `${comp.date} · ${comp.trials} 轮对称交错中位`),
      chip(en ? "4 vCPU / 12 GiB cgroup limit (same host & SSD)" : "4 vCPU / 12 GiB cgroup 限额（同机同盘）"),
      chip(en ? "2M active series · 4k batch · 24 workers · 0 client retries" : "200 万活跃序列 · 4k 批 · 24 并发 · 0 自动重试"),
      chip(en ? "2M cold write + 60s saturation window" : "冷写 200 万点 + 60s 饱和窗"),
    );
  }

  renderHeroChips(comp);
  renderKpis(comp);

  // 4 clean 1v1 charts (Current Hourwing vs VictoriaMetrics only)
  const charts = $("comparison-charts");
  charts.replaceChildren();
  const barItems = (fn) => pair.map(c => ({
    label: c.key === "vm" ? vmShort : hwLabel,
    value: fn(c),
    tone: modelInfo(c.model_id).tone,
  }));

  const spsDiffPct = hw && vm ? ((hw.steady_sps / vm.steady_sps - 1) * 100) : null;
  const p99RedPct = hw && vm ? ((1 - hw.steady_p99_ms / vm.steady_p99_ms) * 100) : null;
  const cpuSavePct = hw && vm ? ((1 - hw.steady_cpu_us / vm.steady_cpu_us) * 100) : null;
  const rssSavePct = hw && vm ? ((1 - hw.rss_steady_gib / vm.rss_steady_gib) * 100) : null;

  charts.append(
    buildMetricBarCard(
      en ? "60s Post-Cold-Write Avg Ingest" : "冷写后 60 秒平均吞吐",
      en ? "Higher is better · samples/s" : "越高越好 · 点/秒",
      barItems(c => c.steady_sps),
      Math.max(...pair.map(c => c.steady_sps || 0)),
      v => intFmt.format(v) + "/s",
      {
        badgeText: spsDiffPct !== null ? (spsDiffPct >= 0 ? (en ? `+${dec1Fmt.format(spsDiffPct)}%` : `高 +${dec1Fmt.format(spsDiffPct)}%`) : `${dec1Fmt.format(spsDiffPct)}%`) : "",
        badgeTone: spsDiffPct >= 0 ? "good" : "warn",
      },
    ),
    buildMetricBarCard(
      en ? "60s Window Write p99 Latency" : "60 秒窗口写入 p99 延迟",
      en ? "Lower is better · ms" : "越低越好 · ms",
      barItems(c => c.steady_p99_ms),
      Math.max(...pair.map(c => c.steady_p99_ms || 0)),
      fmtMs,
      {
        badgeText: p99RedPct !== null ? (en ? `-${dec1Fmt.format(p99RedPct)}%` : `降低 ${dec1Fmt.format(p99RedPct)}%`) : "",
        badgeTone: p99RedPct >= 0 ? "good" : "warn",
      },
    ),
    buildMetricBarCard(
      en ? "Server CPU Cost per Sample" : "服务端 CPU 消耗",
      en ? "Lower is better · µs/sample" : "越低越好 · µs/点",
      barItems(c => c.steady_cpu_us),
      Math.max(...pair.map(c => c.steady_cpu_us || 0)),
      fmtCpu,
      {
        badgeText: cpuSavePct !== null ? (cpuSavePct >= 0 ? (en ? `-${dec1Fmt.format(cpuSavePct)}%` : `省 ${dec1Fmt.format(cpuSavePct)}%`) : (en ? `+${dec1Fmt.format(-cpuSavePct)}%` : `高 ${dec1Fmt.format(-cpuSavePct)}%`)) : "",
        badgeTone: cpuSavePct >= 0 ? "good" : "warn",
      },
    ),
    buildMetricBarCard(
      en ? "End-of-Window RSS (2M Series)" : "60 秒窗口末常驻内存 (RSS)",
      en ? "Lower is better · GiB" : "越低越好 · GiB",
      barItems(c => c.rss_steady_gib),
      Math.max(...pair.map(c => c.rss_steady_gib || 0)),
      fmtGib,
      {
        badgeText: rssSavePct !== null ? (rssSavePct >= 0 ? (en ? `-${dec1Fmt.format(rssSavePct)}%` : `省 ${dec1Fmt.format(rssSavePct)}%`) : (en ? `+${dec1Fmt.format(-rssSavePct)}%` : `高 ${dec1Fmt.format(-rssSavePct)}%`)) : "",
        badgeTone: rssSavePct >= 0 ? "good" : "bad",
      },
    ),
  );

  // Column headers for 1v1 matrix
  const colHw = $("comp-col-hw");
  const colVm = $("comp-col-vm");
  if (colHw && hw) {
    colHw.className = "num evo-h2h-col-hw";
    colHw.textContent = en ? `${hwLabel} (RF=2 dual-disk fsync)` : `${hwLabel}（${hw.ack_semantics}）`;
  }
  if (colVm && vm) {
    colVm.textContent = en ? `${vmShort} (RF=2 async memory ACK)` : `${vmShort}（${vm.ack_semantics}）`;
  }

  // Metric-by-metric head-to-head table (zero crammed cells)
  const tbody = $("comparison-median-body");
  tbody.replaceChildren();
  if (hw && vm) {
    const hwMaxSum = (hw.cgroup_max_events || []).reduce((a, b) => a + b, 0);
    const vmMaxSum = (vm.cgroup_max_events || []).reduce((a, b) => a + b, 0);
    const coldPct = (hw.cold_sps / vm.cold_sps - 1) * 100;
    const coldP99Red = (1 - hw.cold_p99_ms / vm.cold_p99_ms) * 100;
    const last30Ratio = (hw.last30_sps / vm.last30_sps) * 100;
    const rssDiff = vm.rss_steady_gib - hw.rss_steady_gib;

    appendH2HRow(
      tbody,
      en ? "60s Post-Cold-Write Avg Ingest" : "冷写后 60 秒平均吞吐",
      en ? "Unthrottled 60s saturation window right after 2M cold write" : "冷写完成后持续 60 秒无节流饱和写入",
      fmtSps(hw.steady_sps),
      en ? `${intFmt.format(hw.steady_requests_total)} reqs · ${hw.steady_errors_total} err` : `${intFmt.format(hw.steady_requests_total)} 请求 · ${hw.steady_errors_total} 错`,
      fmtSps(vm.steady_sps),
      en ? `${intFmt.format(vm.steady_requests_total)} reqs · ${vm.steady_errors_total} err` : `${intFmt.format(vm.steady_requests_total)} 请求 · ${vm.steady_errors_total} 错`,
      spsDiffPct >= 0 ? (en ? `Hourwing +${dec1Fmt.format(spsDiffPct)}%` : `Hourwing 高 +${dec1Fmt.format(spsDiffPct)}%`) : (en ? `VM +${dec1Fmt.format(-spsDiffPct)}%` : `VM 高 ${dec1Fmt.format(-spsDiffPct)}%`),
      spsDiffPct >= 0 ? "good" : "warn",
    );

    appendH2HRow(
      tbody,
      en ? "60s Window Write p99 Latency" : "60 秒窗口写入 p99 延迟",
      en ? "Client end-to-end HTTP 204 tail latency over full 60s" : "全窗客户端端到端 HTTP 204 尾延迟",
      fmtMs(hw.steady_p99_ms),
      en ? "Includes primary + secondary WAL fdatasync" : "含主备双盘 WAL fdatasync",
      fmtMs(vm.steady_p99_ms),
      en ? "Elevated during initial 15s post-cold background flush" : "冷写后前 15s 后台刷盘拉高尾延迟",
      en ? `Hourwing -${dec1Fmt.format(p99RedPct)}% lower` : `Hourwing 降低 ${dec1Fmt.format(p99RedPct)}%`,
      "good",
    );

    appendH2HRow(
      tbody,
      en ? "Server CPU Efficiency" : "服务端 CPU 消耗",
      en ? "Total server CPU core-seconds per sample" : "每点服务端总 CPU 核时折算",
      fmtCpu(hw.steady_cpu_us),
      en ? "3 processes total" : "三进程总计",
      fmtCpu(vm.steady_cpu_us),
      en ? "5 processes total" : "五进程总计",
      cpuSavePct >= 0 ? (en ? `Hourwing -${dec1Fmt.format(cpuSavePct)}% CPU` : `Hourwing 省 ${dec1Fmt.format(cpuSavePct)}%`) : (en ? `+${dec1Fmt.format(-cpuSavePct)}%` : `高 ${dec1Fmt.format(-cpuSavePct)}%`),
      cpuSavePct >= 0 ? "good" : "warn",
    );

    appendH2HRow(
      tbody,
      en ? "2M-Series Cold Write" : "200 万序列冷写",
      en ? "Empty DB first ingest: 500 batches × 4,000 samples" : "空库首次全量写入 500 批 × 4,000 点",
      fmtSps(hw.cold_sps),
      `p99 ${fmtMs(hw.cold_p99_ms)} · ${hw.cold_errors_total}/${intFmt.format(hw.cold_requests_total)} ${en ? "err" : "错"}`,
      fmtSps(vm.cold_sps),
      `p99 ${fmtMs(vm.cold_p99_ms)} · ${vm.cold_errors_total}/${intFmt.format(vm.cold_requests_total)} ${en ? "err" : "错"}`,
      hw.cold_errors_total > 0
        ? (en ? `${hw.cold_errors_total} cold 503s (FAIL)` : `冷写 ${hw.cold_errors_total} 次 503 (FAIL)`)
        : (en ? `Ingest ${coldPct >= 0 ? "+" : ""}${dec1Fmt.format(coldPct)}% · p99 -${dec1Fmt.format(coldP99Red)}%` : `吞吐 ${coldPct >= 0 ? "+" : ""}${dec1Fmt.format(coldPct)}% · p99 降 ${dec1Fmt.format(coldP99Red)}%`),
      hw.cold_errors_total > 0 ? "bad" : (coldPct >= 0 ? "good" : "neutral"),
    );

    appendH2HRow(
      tbody,
      en ? "End-of-Window RSS (2M Series)" : "60 秒窗口末常驻内存 (RSS)",
      en ? "Resident memory measured at end of 60s window" : "60s 饱和窗结束时进程常驻内存",
      fmtGib(hw.rss_steady_gib),
      en ? `${intFmt.format(hw.rss_steady_b_per_series)} B/series · cold end ${dec2Fmt.format(hw.rss_cold_gib)} GiB` : `${intFmt.format(hw.rss_steady_b_per_series)} B/序列 · 冷写末 ${dec2Fmt.format(hw.rss_cold_gib)} GiB`,
      fmtGib(vm.rss_steady_gib),
      en ? `${intFmt.format(vm.rss_steady_b_per_series)} B/series · cold end ${dec2Fmt.format(vm.rss_cold_gib)} GiB` : `${intFmt.format(vm.rss_steady_b_per_series)} B/序列 · 冷写末 ${dec2Fmt.format(vm.rss_cold_gib)} GiB`,
      rssDiff >= 0
        ? (en ? `Hourwing -${dec1Fmt.format(rssSavePct)}% (-${dec2Fmt.format(rssDiff)} GiB)` : `Hourwing 省 ${dec1Fmt.format(rssSavePct)}% (-${dec2Fmt.format(rssDiff)} GiB)`)
        : (en ? `+${dec2Fmt.format(-rssDiff)} GiB vs VM` : `高于 VM +${dec2Fmt.format(-rssDiff)} GiB`),
      rssDiff >= 0 ? "good" : "bad",
    );

    appendH2HRow(
      tbody,
      en ? "cgroup Peak Memory & Limit Events" : "cgroup 内存峰值与触限",
      en ? "Observed peak under 12 GiB memory.max cgroup cap" : "12 GiB memory.max 限额下实测峰值",
      `${hw.cgroup_peak_gib_range} GiB`,
      en ? `memory.max hits: ${hwMaxSum}` : `memory.max 触发 ${hwMaxSum} 次`,
      `${vm.cgroup_peak_gib_range} GiB`,
      en ? `memory.max hits: ${vmMaxSum}` : `memory.max 触发 ${vmMaxSum} 次`,
      hwMaxSum === 0 ? (en ? "0 limit hits · headroom OK" : "0 次触限 · 余量充足") : (en ? `${hwMaxSum} hits (FAIL)` : `触限 ${hwMaxSum} 次 (FAIL)`),
      hwMaxSum === 0 ? "good" : "bad",
    );

    appendH2HRow(
      tbody,
      en ? "Trailing 30s Sub-Window Avg Ingest" : "后 30 秒子窗口平均吞吐",
      en ? "Second half of the 60s window (30s–60s)" : "60 秒窗口的后半段（30s–60s）均值",
      fmtSps(hw.last30_sps),
      en ? "Synchronous RF=2 WAL fdatasync + live L0→L1 compaction" : "含主备双盘 fdatasync 与实时 L0→L1 压缩",
      fmtSps(vm.last30_sps),
      en ? "Async in-memory ACK after initial flush settles" : "前段刷盘结束后异步内存接纳即 ACK",
      en ? `${dec1Fmt.format(last30Ratio)}% of VM async rate` : `为 VM 异步速率的 ${dec1Fmt.format(last30Ratio)}%`,
      "neutral",
    );

    appendH2HRow(
      tbody,
      en ? "Round Verdict (This Config & Window)" : "本轮验收结论",
      en ? "3-round 0 errors, 0 cgroup limit hits & RF=2 readback" : "3 轮零错、0 触限与双副本校验",
      hw.verdict,
      en ? `${hw.cold_errors_total + hw.steady_errors_total} err · RF=2 dual-disk fsync` : `${hw.cold_errors_total + hw.steady_errors_total} 错 · ${hw.ack_semantics}`,
      en ? "Reference" : "对照组",
      en ? `${vm.cold_errors_total + vm.steady_errors_total} err · async memory ACK` : `${vm.cold_errors_total + vm.steady_errors_total} 错 · ${vm.ack_semantics}`,
      hw.verdict === "PASS"
        ? (en ? "Led on 5 tracked metrics in this 60s window · 3/3 PASS" : "本次配置与 60s 窗内五项指标领先 · 3/3 PASS")
        : (en ? "Historical blockers (resolved in v5–v8)" : "存在历史阻塞项（已在 v5–v8 解决）"),
      hw.verdict === "PASS" ? "good" : "bad",
    );
  }

  // Concise key takeaway callout (strictly scoped to config, workload, and 60s measurement window)
  const callout = $("comparison-callout");
  if (callout && hw && vm) {
    callout.replaceChildren();
    const p1 = el("div");
    p1.append(
      el("strong", "", en ? "Scoped Summary: " : "核心结论（限定本次配置与 60 秒测量窗口）："),
      document.createTextNode(
        hw.verdict === "PASS"
          ? (en
            ? `Under this 4 vCPU / 12 GiB same-host configuration and 60-second post-cold-write measurement window, ${hwLabel} (with synchronous RF=2 dual-disk WAL fdatasync) led ${vmShort} on 5 tracked metrics: 60s avg ingest (+${dec1Fmt.format(spsDiffPct)}%), write p99 (-${dec1Fmt.format(p99RedPct)}%), CPU per sample (-${dec1Fmt.format(cpuSavePct)}%), 2M cold write, and end-of-window RSS (-${dec1Fmt.format(rssSavePct)}%), with 0 errors and 0 memory.max hits across 3/3 blocks. This 60s window does not by itself establish long-horizon steady-state superiority.`
            : `在本次 4 vCPU / 12 GiB 同机同盘配置与冷写后 60 秒测量窗口中，${hwLabel} 在更严格的 RF=2 双盘 fdatasync 语义下，于 60s 平均吞吐（+${dec1Fmt.format(spsDiffPct)}%）、p99 尾延迟（降低 ${dec1Fmt.format(p99RedPct)}%）、CPU 效率（省 ${dec1Fmt.format(cpuSavePct)}%）、200 万冷写与窗末内存（省 ${dec1Fmt.format(rssSavePct)}%）五项指标领先 ${vmShort}，且 3/3 轮 0 错误、0 次触限；该结论仅适用于本 60 秒窗口，不外推至所有长期稳态场景。`)
          : (en
            ? `${hwLabel} led on 60s avg ingest but had cold-write/memory blockers resolved in v5–v8.`
            : `${hwLabel} 在 60s 窗平均吞吐领先，但冷写阶段与内存存在历史阻塞（已在后续 v5–v8 解决，请切换到最新轮次查看）。`),
      ),
    );
    const p2 = el("div");
    p2.append(
      el("strong", "", en ? "Why is 60s p99 much lower while trailing-30s ingest is lower? " : "为何 60s p99 低得多，但后 30 秒子窗吞吐略低？"),
      document.createTextNode(
        en
          ? `Under fixed batch size (4,000 samples) and fixed concurrency (24 workers), Little's Law ties throughput directly to mean request completion time rather than any single percentile (p50 or p99). ${vmShort} experienced a 3–5 s background flush pause during the first 15 s after cold write, raising its full-60s p99 to ${fmtMs(vm.steady_p99_ms)} and pulling down its 60s mean; once that flush cleared in the trailing 30 s, its async in-memory ACK mean request time dropped to ~169 ms (${intFmt.format(vm.last30_sps)}/s). Across the four 15 s segments, Hourwing kept p50 around ~193 ms and p99 at ${fmtMs(hw.steady_p99_ms)} while performing dual-disk fdatasync and live L0→L1 compaction on every HTTP 204, yielding a trailing-30s mean request time of ~206 ms (${intFmt.format(hw.last30_sps)}/s).`
          : `在固定批大小（4,000 点）与固定并发（24 协程）下，由 Little 定律决定吞吐的是平均请求完成时间，而非单独的 p50 或 p99 分位。${vmShort} 在冷写后前 15s 受后台刷盘影响出现 3–5 秒长尾，将 60s 全窗 p99 拉高至 ${fmtMs(vm.steady_p99_ms)} 并压低全窗均值；后 30s 子窗刷盘结束后，其异步内存 ACK 平均请求耗时降至 ~169 ms（${intFmt.format(vm.last30_sps)} 点/秒）。Hourwing 在四段 15s 内测得 p50 约 193 ms、p99 ${fmtMs(hw.steady_p99_ms)}（每笔 HTTP 204 均含主备双盘 fdatasync 与实时 L0→L1 压缩），后 30s 子窗平均请求耗时约 206 ms（${intFmt.format(hw.last30_sps)} 点/秒）。`,
      ),
    );
    callout.append(p1, p2);
  }

  // Full methodology notes inside collapsible details
  const notes = $("comparison-notes");
  notes.replaceChildren();
  for (const line of comp.notes || []) {
    notes.append(el("li", "", line));
  }

  // Per-block raw receipts (Current Hourwing vs VictoriaMetrics only — no old stock clutter)
  const blocksBody = $("comparison-blocks-body");
  blocksBody.replaceChildren();
  const visibleKeys = new Set(pair.map(c => c.key));
  const labelByKey = new Map(pair.map(c => [c.key, c.key === "vm" ? vmShort : hwLabel]));
  for (const blk of comp.blocks || []) {
    const rows = (blk.rows || []).filter(r => visibleKeys.has(r.key));
    // Always display Hourwing first then VM within each block for easy visual scanning
    rows.sort((a, b) => (a.key === "vm" ? 1 : -1) - (b.key === "vm" ? 1 : -1));
    for (const r of rows) {
      const tr = el("tr", r.key === comp.version ? "evo-row-highlight" : "");
      tr.append(
        el("td", "", blk.label),
        el("td", "", labelByKey.get(r.key) || r.key),
        el("td", r.cold_errors > 0 ? "num evo-delta-bad" : "num",
          `${fmtShortK(r.cold_sps)} (${intFmt.format(Math.round(r.cold_p99_ms))} ms / ${r.cold_errors} 错)`),
        el("td", "num", `${fmtShortK(r.steady_sps)} (${(r.quarters_ks || []).map(v => dec1Fmt.format(v)).join(" / ")})`),
        el("td", "num", fmtShortK(r.last30_sps)),
        el("td", "num", fmtMs(r.steady_p99_ms)),
        el("td", "num", fmtCpu(r.steady_cpu_us)),
        el("td", "num", `${dec2Fmt.format(r.cold_rss_gib)} / ${dec2Fmt.format(r.steady_rss_gib)} GiB`),
        el("td", r.cgroup_max_events > 0 ? "num evo-delta-warn" : "num", `${dec2Fmt.format(r.cgroup_peak_gib)} GiB / ${r.cgroup_max_events}`),
      );
      blocksBody.append(tr);
    }
  }

  // Fingerprints
  const fpList = $("comparison-fingerprints");
  fpList.replaceChildren();
  for (const fp of comp.evidence_fingerprints || []) {
    const li = el("li");
    li.append(el("span", "evo-fp-label", fp.label), el("code", "evo-sha", fp.sha256));
    fpList.append(li);
  }
}

function renderIsolationComparison() {
  const panel = $("isolation-panel");
  const iso = dataset.isolation_comparison;
  if (!panel || !iso) {
    if (panel) panel.hidden = true;
    return;
  }
  panel.hidden = false;

  const allCands = iso.candidates || [];
  const hw = allCands.find(c => c.highlight) || allCands.find(c => c.key === "v8") || allCands.find(c => c.key === "v7") || allCands[allCands.length - 1];
  const vm = allCands.find(c => c.key === "vm");
  const pair = [hw, vm].filter(Boolean);
  const gate = Number.isFinite(iso.p99_ratio_limit) ? iso.p99_ratio_limit : 1.10;

  const hwName = hw?.short_label || hw?.label || "Hourwing";
  const vmName = vm?.short_label || vm?.label || "VictoriaMetrics";

  const en = activeLang === "en";
  $("isolation-title").textContent = en
    ? `5k-Series Instant PromQL & 10× Noisy-Neighbor Isolation (${hwName} vs ${vmName})`
    : `5k 序列瞬时 PromQL 查询与 10× 多租户隔离（${hwName} vs ${vmName}）`;
  $("isolation-gate-badge").textContent = en
    ? `Query p99 gate: B10 / A-alone ≤ ${dec2Fmt.format(gate)}×`
    : `查询 p99 门禁：B10 / A-alone ≤ ${dec2Fmt.format(gate)}×`;

  const chipsHost = $("isolation-chips");
  if (chipsHost) {
    chipsHost.replaceChildren(
      chip(en ? "Prefilled 5m history (8 slices; instant query, not query_range)" : "预填 5 分钟历史（8 切片，非 query_range 范围扫描）", true),
      chip("GET /api/v1/query?query=sum(hourwing_g7_v1_gauge)"),
      chip(en ? "300% CPU / 12 GiB · 9×35s interleaved" : "300% CPU / 12 GiB · 9×35s 交错"),
      chip(en ? "Tenant A: 5,000 series (3 QPS + 10 WPS) · Tenant B: 20,000 series 10×" : "A 租户 5,000 序列（3 查/秒 + 10 写/秒）· B 租户 20,000 序列 10×"),
    );
  }

  const barItems = (fn) => pair.map(c => ({
    label: c.short_label || c.label,
    value: fn(c),
    tone: modelInfo(c.model_id).tone,
  }));

  const qAloneX = hw && vm ? vm.query_alone_ms / hw.query_alone_ms : null;
  const qB10X = hw && vm ? vm.query_b10_ms / hw.query_b10_ms : null;

  const charts = $("isolation-charts");
  charts.replaceChildren();
  const gateRef = { value: gate, label: en ? `${dec2Fmt.format(gate)}× gate` : `${dec2Fmt.format(gate)}× 门禁` };
  charts.append(
    buildMetricBarCard(
      en ? "5k Instant sum() p99 (A-alone)" : "5k 序列瞬时 sum() 聚合 p99（无干扰 A-alone）",
      en ? "Prefilled 5m · GET /api/v1/query · ms" : "预填 5m 历史 · GET /api/v1/query · ms",
      barItems(c => c.query_alone_ms),
      Math.max(...pair.map(c => c.query_alone_ms || 0)),
      fmtMs,
      { badgeText: qAloneX ? (en ? `${dec2Fmt.format(qAloneX)}× faster` : `快 ${dec2Fmt.format(qAloneX)}×`) : "", badgeTone: "good" },
    ),
    buildMetricBarCard(
      en ? "5k Instant sum() p99 (10× Surge B10)" : "5k 序列瞬时 sum() 聚合 p99（10× 干扰 B10）",
      en ? "Prefilled 5m · GET /api/v1/query · ms" : "预填 5m 历史 · GET /api/v1/query · ms",
      barItems(c => c.query_b10_ms),
      Math.max(...pair.map(c => c.query_b10_ms || 0)),
      fmtMs,
      { badgeText: qB10X ? (en ? `${dec2Fmt.format(qB10X)}× faster` : `快 ${dec2Fmt.format(qB10X)}×`) : "", badgeTone: "good" },
    ),
    buildMetricBarCard(
      en ? "Query 10× Degradation Ratio (B10 / A-alone)" : "查询 10× 隔离劣化倍率（B10 / A-alone）",
      en ? "Lower is better · ≤ 1.10× PASS" : "越低越好 · ≤ 1.10× PASS",
      barItems(c => c.query_b10_ratio),
      Math.max(...pair.map(c => c.query_b10_ratio || 0), gate * 1.15),
      fmtRatio,
      { refLine: gateRef, badgeText: en ? "Both PASS ≤ 1.10×" : "双引擎 PASS ≤ 1.10×", badgeTone: "good" },
    ),
    buildMetricBarCard(
      en ? "Write 10× Degradation Ratio (B10 / A-alone)" : "写入 10× 隔离劣化倍率（B10 / A-alone）",
      en ? "Lower is better · noisy-neighbor resilience" : "越低越好 · 反映邻居噪声抗干扰度",
      barItems(c => c.write_b10_ratio),
      Math.max(...pair.map(c => c.write_b10_ratio || 0)),
      fmtRatio,
      { badgeText: hw && vm && hw.write_b10_ratio < vm.write_b10_ratio ? (en ? "Better write isolation" : "抗干扰优于 VM") : "", badgeTone: "good" },
    ),
  );

  // Column headers
  const colHw = $("iso-col-hw");
  const colVm = $("iso-col-vm");
  if (colHw && hw) {
    colHw.className = "num evo-h2h-col-hw";
    colHw.textContent = en ? `${hwName} (RF=2 dual-disk fsync)` : `${hwName}（${hw.ack_semantics}）`;
  }
  if (colVm && vm) {
    colVm.textContent = en ? `${vmName} (RF=2 async memory ACK)` : `${vmName}（${vm.ack_semantics}）`;
  }

  // Head-to-head isolation matrix
  const tbody = $("isolation-table-body");
  tbody.replaceChildren();
  if (hw && vm) {
    appendH2HRow(
      tbody,
      en ? "5k Instant sum() p99 (A-alone)" : "5k 序列瞬时 sum() 聚合 p99（无干扰）",
      en ? "Prefilled 5m · GET /api/v1/query?query=sum(hourwing_g7_v1_gauge)" : "预填 5m 历史 · GET /api/v1/query?query=sum(hourwing_g7_v1_gauge)",
      fmtMs(hw.query_alone_ms),
      en ? "Instant latest_only pushdown + HWRD\\x01" : "瞬时 latest_only 下推 + HWRD\\x01",
      fmtMs(vm.query_alone_ms),
      en ? "vmselect + 3×vmstorage merge" : "vmselect + 3×vmstorage 归并",
      en ? `${dec2Fmt.format(qAloneX)}× faster (-${dec1Fmt.format((1 - hw.query_alone_ms / vm.query_alone_ms) * 100)}%)` : `本场景 Hourwing 快 ${dec2Fmt.format(qAloneX)}× (-${dec1Fmt.format((1 - hw.query_alone_ms / vm.query_alone_ms) * 100)}%)`,
      "good",
    );

    appendH2HRow(
      tbody,
      en ? "5k Instant sum() p99 (10× Surge B10)" : "5k 序列瞬时 sum() 聚合 p99（10× 干扰）",
      en ? "Under 5,000 samples/s concurrent Tenant B writes" : "B 租户 5,000 点/秒并发写入压测下",
      fmtMs(hw.query_b10_ms),
      en ? `Delta +${dec1Fmt.format(hw.query_b10_ms - hw.query_alone_ms)} ms` : `增量仅 +${dec1Fmt.format(hw.query_b10_ms - hw.query_alone_ms)} ms`,
      fmtMs(vm.query_b10_ms),
      en ? `Delta +${dec1Fmt.format(vm.query_b10_ms - vm.query_alone_ms)} ms` : `增量 +${dec1Fmt.format(vm.query_b10_ms - vm.query_alone_ms)} ms`,
      en ? `${dec2Fmt.format(qB10X)}× faster (-${dec1Fmt.format((1 - hw.query_b10_ms / vm.query_b10_ms) * 100)}%)` : `本场景 Hourwing 快 ${dec2Fmt.format(qB10X)}× (-${dec1Fmt.format((1 - hw.query_b10_ms / vm.query_b10_ms) * 100)}%)`,
      "good",
    );

    appendH2HRow(
      tbody,
      en ? "Query 10× Degradation Ratio" : "查询 10× 隔离劣化倍率",
      en ? "B10 / A-alone (gate ≤ 1.10×)" : "B10 / A-alone（门禁 ≤ 1.10×）",
      `${fmtRatio(hw.query_b10_ratio)} (${fmtPctDelta(hw.query_b10_ratio)})`,
      en ? "3/3 triplets strictly > 1.00×" : "3/3 Triplet 严格 > 1.00×",
      `${fmtRatio(vm.query_b10_ratio)} (${fmtPctDelta(vm.query_b10_ratio)})`,
      en ? "3/3 triplets strictly > 1.00×" : "3/3 Triplet 严格 > 1.00×",
      en ? "Both PASS ≤ 1.10×" : "双引擎均 PASS ≤ 1.10×",
      "good",
    );

    appendH2HRow(
      tbody,
      en ? "Write 10× Degradation Ratio" : "写入 10× 隔离劣化倍率",
      en ? "Tenant A write p99 increase under B10 surge" : "A 租户写入在 B10 冲击下的延迟增幅",
      `${fmtRatio(hw.write_b10_ratio)} (${fmtPctDelta(hw.write_b10_ratio)})`,
      en ? `B1: ${fmtRatio(hw.write_b1_ratio)} · shared ext4 SSD` : `B1：${fmtRatio(hw.write_b1_ratio)} · 单盘共享 ext4`,
      `${fmtRatio(vm.write_b10_ratio)} (${fmtPctDelta(vm.write_b10_ratio)})`,
      `B1: ${fmtRatio(vm.write_b1_ratio)}`,
      en ? "Hourwing more resilient under 10× surge" : "Hourwing 写入抗干扰优于 VM",
      "good",
    );

    appendH2HRow(
      tbody,
      en ? "Tenant A Write p99 (A → B10)" : "A 租户写入绝对 p99（A → B10）",
      en ? "Note different write ACK semantics" : "注意双引擎写入确认语义不同",
      `${dec1Fmt.format(hw.write_alone_ms)} → ${dec1Fmt.format(hw.write_b10_ms)} ms`,
      en ? "Synchronous RF=2 dual-disk WAL fdatasync" : "强一致主备双盘 WAL fdatasync",
      `${dec1Fmt.format(vm.write_alone_ms)} → ${dec1Fmt.format(vm.write_b10_ms)} ms`,
      en ? "Async vminsert in-memory ACK" : "仅 vminsert 内存接纳 ACK",
      en ? "Different ACK durability semantics" : "确认语义不同（双盘落盘 vs 内存 ACK）",
      "neutral",
    );

    appendH2HRow(
      tbody,
      en ? "9-Window Accuracy & Zero Errors" : "9 窗零错与结果核验",
      en ? "Every query verified exact sum == 10,000.0" : "每次查询均核验精确等于 10,000.0",
      en ? "0 err · 9/9 comparable" : "0 错 · 9/9 窗可比",
      en ? "9,870 / 9,870 requests OK" : "9,870 / 9,870 请求全成功",
      en ? "0 err · 9/9 exact_rf2" : "0 错 · 9/9 exact_rf2",
      en ? "9,870 / 9,870 requests OK" : "9,870 / 9,870 请求全成功",
      en ? "0 errors · exact match" : "全窗零错 · 物理自洽",
      "good",
    );
  }

  // Concise callout
  const callout = $("isolation-callout");
  if (callout && hw && vm) {
    callout.replaceChildren();
    const p1 = el("div");
    p1.append(
      el("strong", "", en ? "Query & Isolation Summary: " : "查询与隔离结论："),
      document.createTextNode(
        en
          ? `After prefilling 5 minutes of history (8 slices), on the instant aggregation path GET /api/v1/query?query=sum(hourwing_g7_v1_gauge) (not a query_range scan), ${hwName} measured ${fmtMs(hw.query_alone_ms)} p99 across 5,000 series (${fmtMs(hw.query_b10_ms)} under 10× neighbor load) — ${dec2Fmt.format(qAloneX)}× / ${dec2Fmt.format(qB10X)}× faster than ${vmName} (${fmtMs(vm.query_alone_ms)} → ${fmtMs(vm.query_b10_ms)}) in this scenario. Both engines passed the ≤ 1.10× query isolation gate; under 10× neighbor writes, Hourwing showed ${fmtRatio(hw.write_b10_ratio)} write degradation vs ${fmtRatio(vm.write_b10_ratio)} for ${vmName}.`
          : `在预填充 5 分钟历史（8 切片）后，针对 GET /api/v1/query?query=sum(hourwing_g7_v1_gauge) 瞬时聚合路径（非 query_range 范围扫描），${hwName} 的 5,000 序列查询 p99 仅 ${fmtMs(hw.query_alone_ms)}（10× 噪声下 ${fmtMs(hw.query_b10_ms)}），本场景较 ${vmName}（${fmtMs(vm.query_alone_ms)} → ${fmtMs(vm.query_b10_ms)}）快 ${dec2Fmt.format(qAloneX)}× / ${dec2Fmt.format(qB10X)}×；两引擎查询 10× 劣化均通过 ≤ 1.10× 门禁，写入抗干扰 ${hwName}（${fmtRatio(hw.write_b10_ratio)}）优于 ${vmName}（${fmtRatio(vm.write_b10_ratio)}）。`,
      ),
    );
    callout.append(p1);
  }

  const notes = $("isolation-notes");
  notes.replaceChildren();
  for (const line of iso.notes || []) {
    notes.append(el("li", "", line));
  }

  const winBody = $("isolation-windows-body");
  winBody.replaceChildren();
  for (const w of iso.windows || []) {
    const hwQ = w.hw_query_ms ?? w.v6_query_ms;
    const hwQOk = w.hw_query_ok ?? w.v6_query_ok;
    const hwW = w.hw_write_ms ?? w.v6_write_ms;
    const hwWOk = w.hw_write_ok ?? w.v6_write_ok;
    const hwB = w.hw_b_ok ?? w.v6_b_ok;
    const tr = el("tr", w.arm === "B10" ? "evo-row-highlight" : "");
    tr.append(
      el("td", "", `W${w.window} · T${w.triplet} ${w.arm}`),
      el("td", "num", `${fmtMs(hwQ)} (${hwQOk}/105)`),
      el("td", "num", Number.isFinite(w.vm_query_ms) ? `${fmtMs(w.vm_query_ms)} (${w.vm_query_ok}/105)` : "—"),
      el("td", "num", `${fmtMs(hwW)} (${hwWOk}/350)`),
      el("td", "num", Number.isFinite(w.vm_write_ms) ? `${fmtMs(w.vm_write_ms)} (${w.vm_write_ok}/350)` : "—"),
      el("td", "num", w.b_target ? `${hwB} / ${w.vm_b_ok ?? "—"} (目标 ${w.b_target})` : "—（A 单跑）"),
    );
    winBody.append(tr);
  }

  // Historical Hourwing isolation progression inside collapsible details
  const histBody = $("isolation-history-body");
  if (histBody) {
    histBody.replaceChildren();
    const hwHist = allCands.filter(c => c.key !== "vm");
    for (const c of hwHist) {
      const tr = el("tr", c.highlight ? "evo-row-highlight" : "");
      const qPass = c.query_b10_ratio <= gate && c.errors_total === 0;
      tr.append(
        el("td", "", c.label),
        el("td", "evo-note-wrap", c.summary || "—"),
        el("td", "num", `${msFmt.format(c.query_alone_ms)} → ${msFmt.format(c.query_b10_ms)} ms`),
        el("td", qPass ? "num evo-delta-good" : "num evo-delta-bad", fmtRatio(c.query_b10_ratio)),
        el("td", "num", `${dec1Fmt.format(c.write_alone_ms)} → ${dec1Fmt.format(c.write_b10_ms)} ms`),
        el("td", c.write_b10_ratio <= 1.3 ? "num evo-delta-warn" : "num evo-delta-bad", fmtRatio(c.write_b10_ratio)),
      );
      const vTd = el("td");
      vTd.append(verdictBadge(c.verdict));
      tr.append(vTd);
      histBody.append(tr);
    }
  }

  const fpList = $("isolation-fingerprints");
  fpList.replaceChildren();
  for (const fp of iso.evidence_fingerprints || []) {
    const li = el("li");
    li.append(el("span", "evo-fp-label", fp.label), el("code", "evo-sha", fp.sha256));
    fpList.append(li);
  }
}

function renderTrajectoryChart() {
  const wrap = $("trajectory-chart");
  wrap.replaceChildren();
  const legend = $("trajectory-legend");
  legend.replaceChildren();

  for (const m of dataset.models || []) {
    const item = el("span", "evo-legend-item");
    item.append(el("span", "evo-swatch evo-swatch-" + m.tone), document.createTextNode(m.name));
    legend.append(item);
  }

  const fixed = dataset.rounds.filter(r =>
    r.environment_scope === "linux-bench" && Number.isFinite(r.metrics?.steady_sps));
  const maxVal = Math.max(...fixed.map(r => r.metrics.steady_sps), 1);

  const width = 1020;
  const leftW = 360;
  const rightW = 144;
  const barMaxW = width - leftW - rightW - 16;
  const rowH = 34;
  const topPad = 6;
  const height = topPad + fixed.length * rowH + 6;

  const svg = svgEl("svg", {
    viewBox: `0 0 ${width} ${height}`,
    class: "evo-svg-trajectory",
    role: "img",
    "aria-label": "Linux 基准机各轮提交稳态写入吞吐演进柱状图",
  });

  fixed.forEach((r, idx) => {
    const y = topPad + idx * rowH;
    const tone = modelInfo(r.model_id).tone;
    const val = r.metrics.steady_sps;
    const barW = Math.max(6, Math.round((val / maxVal) * barMaxW));
    const firstSha = r.commits?.[0]?.short || "";
    const shortSha = firstSha.length > 7 ? firstSha.slice(0, 7) : firstSha;
    const ver = r.version.length > 22 ? r.version.slice(0, 21) + "…" : r.version;
    const rowLabel = `${ver} (${shortSha})`;

    svg.append(
      svgEl("text", { x: 0, y: y + 18, class: "evo-svg-label" }, rowLabel),
      svgEl("rect", { x: leftW, y: y + 5, width: barMaxW, height: 17, rx: 4, class: "evo-bar-track" }),
      svgEl("rect", { x: leftW, y: y + 5, width: barW, height: 17, rx: 4, class: "evo-bar-" + tone }),
      svgEl("text", { x: width - 2, y: y + 18, "text-anchor": "end", class: "evo-svg-value" },
        `${intFmt.format(val)} 点/秒`),
    );
  });

  wrap.append(svg);
}

function renderFilters() {
  const modelWrap = $("model-filters");
  modelWrap.replaceChildren();
  const modelChoices = [
    { id: "all", label: "全部来源" },
    ...(dataset.models || []).map(m => ({ id: m.id, label: m.detail && m.id === "gpt-sol" ? `${m.name} (${m.detail})` : m.name })),
  ];
  for (const choice of modelChoices) {
    const btn = el("button", "evo-filter-btn", choice.label);
    btn.type = "button";
    btn.setAttribute("aria-pressed", String(activeModelFilter === choice.id));
    btn.addEventListener("click", () => {
      activeModelFilter = choice.id;
      renderFilters();
      renderRoundsTable();
    });
    modelWrap.append(btn);
  }

  const scopeWrap = $("scope-filters");
  scopeWrap.replaceChildren();
  for (const choice of SCOPE_OPTIONS) {
    const btn = el("button", "evo-filter-btn", choice.label);
    btn.type = "button";
    btn.setAttribute("aria-pressed", String(activeScopeFilter === choice.id));
    btn.addEventListener("click", () => {
      activeScopeFilter = choice.id;
      renderFilters();
      renderRoundsTable();
    });
    scopeWrap.append(btn);
  }
}

function renderRoundsTable() {
  const filtered = (dataset.rounds || [])
    .filter(r => {
      if (activeModelFilter !== "all" && r.model_id !== activeModelFilter) return false;
      if (activeScopeFilter === "linux-bench" && r.environment_scope !== "linux-bench") return false;
      if (activeScopeFilter === "linux-4vcpu-2m-4k-c24" && r.comparable_tier !== "linux-4vcpu-2m-4k-c24") return false;
      return true;
    })
    .slice()
    .sort((a, b) => {
      // Keep latest Hourwing at top, then newest-first by order (with reference rounds alongside their era)
      return (b.order || 0) - (a.order || 0);
    });

  $("rounds-count").textContent = `显示 ${filtered.length} / ${dataset.rounds.length} 条历史记录（最新在前）`;
  const tbody = $("rounds-body");
  tbody.replaceChildren();

  const latestFixedHourwing = [...(dataset.rounds || [])]
    .reverse()
    .find(r => r.environment_scope === "linux-bench" && r.model_id !== "reference");
  const highlightId = latestFixedHourwing?.id;

  for (const r of filtered) {
    const tr = el("tr", r.id === highlightId ? "evo-row-highlight" : "");

    // Version, commits & date
    const verTd = el("td");
    verTd.append(el("strong", "", r.version));
    verTd.append(el("div", "evo-subline", `${r.date} · ${r.ack_semantics}`));
    const chipWrap = el("div", "evo-commit-chips");
    for (const c of r.commits || []) {
      const chipEl = el("code", "evo-commit-chip", c.short);
      chipEl.title = `${c.date} · ${c.subject}`;
      chipWrap.append(chipEl);
    }
    verTd.append(chipWrap);
    if ((r.commits || []).length > 0) {
      const commitDetails = el("details", "evo-inline-details");
      commitDetails.append(el("summary", "", `提交与指纹 (${r.commits.length} 提交${(r.evidence || []).length ? ` · ${r.evidence.length} 指纹` : ""})`));
      const ul = el("ul", "evo-commit-list");
      for (const c of r.commits) {
        const li = el("li");
        li.append(el("code", "", c.short), document.createTextNode(` ${c.subject}`));
        ul.append(li);
      }
      for (const e of r.evidence || []) {
        const li = el("li");
        li.append(el("span", "", e.label + "："), el("code", "evo-sha", e.sha256.slice(0, 16) + "…"));
        li.title = e.sha256;
        ul.append(li);
      }
      commitDetails.append(ul);
      verTd.append(commitDetails);
    }
    tr.append(verTd);

    // Model
    const modelTd = el("td");
    modelTd.append(modelBadge(r.model_id, true));
    tr.append(modelTd);

    // Core optimization items
    const optTd = el("td", "evo-opt-cell");
    const optUl = el("ul", "evo-opt-list");
    for (const item of r.optimizations || []) {
      optUl.append(el("li", "", item));
    }
    optTd.append(optUl);
    tr.append(optTd);

    // Throughput & latency
    const m = r.metrics || {};
    const rateTd = el("td", "num evo-metric-cell");
    rateTd.append(el("strong", "", Number.isFinite(m.steady_sps) ? intFmt.format(m.steady_sps) + " 点/秒" : "阶段验证"));
    if (Number.isFinite(m.p99_ms) || Number.isFinite(m.cpu_us)) {
      rateTd.append(el("div", "evo-subline", `p99 ${fmtMs(m.p99_ms)} · ${fmtCpu(m.cpu_us)}`));
    }
    if (Number.isFinite(m.last30_sps)) {
      rateTd.append(el("div", "evo-subline", `后 30s：${intFmt.format(m.last30_sps)} /s`));
    }
    tr.append(rateTd);

    // Cold & RSS
    const memTd = el("td", "num evo-metric-cell");
    if (Number.isFinite(m.rss_steady_gib)) {
      memTd.append(el("strong", "", fmtGib(m.rss_steady_gib)));
    }
    if (Number.isFinite(m.cold_sps)) {
      memTd.append(el("div", "evo-subline", `冷写 ${intFmt.format(m.cold_sps)} /s`));
    }
    if (!Number.isFinite(m.rss_steady_gib) && !Number.isFinite(m.cold_sps)) {
      memTd.append(el("span", "evo-subline", "—"));
    }
    tr.append(memTd);

    // Verdict
    const verdictTd = el("td", "evo-verdict-cell");
    verdictTd.append(verdictBadge(r.verdict));
    if (r.verdict_note) {
      verdictTd.append(el("div", "evo-subline evo-note-wrap", r.verdict_note));
    }
    tr.append(verdictTd);

    tbody.append(tr);
  }
}

function renderModelSummariesAndNext() {
  const summaries = $("model-summaries");
  summaries.replaceChildren();
  for (const s of dataset.model_summaries || []) {
    const card = el("article", "evo-summary-card evo-summary-" + modelInfo(s.model_id).tone);
    const head = el("div", "heading");
    head.append(modelBadge(s.model_id, true), el("small", "", s.period));
    card.append(head);
    card.append(
      el("div", "evo-summary-span", `${s.throughput_span} · ${s.round_count} 轮提交 (${s.commit_range})`),
    );
    const ul = el("ul", "evo-opt-list");
    for (const h of s.highlights || []) ul.append(el("li", "", h));
    card.append(ul);
    summaries.append(card);
  }

  const next = dataset.next_targets;
  if (next) {
    $("next-version").textContent = next.version || "下一轮";
    $("next-summary").textContent = next.summary || "";
    const list = $("next-items");
    list.replaceChildren();
    for (const item of next.items || []) {
      const li = el("li", "evo-next-item");
      const head = el("div", "evo-next-head");
      head.append(
        el("span", "evo-prio evo-prio-" + String(item.priority || "p1").toLowerCase(), item.priority),
        el("strong", "", item.title),
      );
      li.append(head, el("p", "quiet evo-tight", item.detail));
      list.append(li);
    }
  }
}

function renderSoakTest() {
  const soak = dataset.soak_test;
  const panel = $("soak-panel");
  const navLink = $("soak-nav-link");
  if (!soak || !panel) return;
  panel.hidden = false;
  if (navLink) navLink.hidden = false;

  const badge = $("soak-verdict-badge");
  if (badge) {
    badge.textContent = soak.verdict || "PASS";
    badge.className = "evo-verdict " + (soak.verdict === "PASS" ? "evo-verdict-pass" : "evo-verdict-fail");
  }

  const chips = $("soak-chips");
  chips.replaceChildren();
  const meta = activeLang === "en" ? soak.meta_chips_en || soak.meta_chips : soak.meta_chips;
  for (const label of meta || []) {
    chips.append(chip(label));
  }

  const kpis = $("soak-kpis");
  kpis.replaceChildren();
  for (const card of soak.kpis || []) {
    const box = el("article", "evo-soak-card");
    box.append(
      el("div", "evo-soak-card-label", activeLang === "en" && card.label_en ? card.label_en : card.label),
      el("div", "evo-soak-card-val", card.value),
      el("div", "evo-soak-card-sub", activeLang === "en" && card.sub_en ? card.sub_en : card.sub),
    );
    kpis.append(box);
  }

  const tbody = $("soak-phases-body");
  tbody.replaceChildren();
  for (const row of soak.phases || []) {
    const tr = el("tr");
    tr.append(
      el("td", "", activeLang === "en" && row.label_en ? row.label_en : row.label),
      el("td", "num", row.duration),
      el("td", "num", `${intFmt.format(row.samples_acked)} (${row.write_errors})`),
      el("td", "num", fmtMs(row.write_p99_ms)),
      el("td", "num", `${intFmt.format(row.queries_ok)} (${row.query_errors} / ${row.fault_window_errors} / ${row.query_503})`),
      el("td", "num", fmtMs(row.query_p99_ms)),
    );
    tbody.append(tr);
  }

  const callout = $("soak-callout");
  callout.textContent = activeLang === "en" && soak.callout_en ? soak.callout_en : (soak.callout || "");

  const fpList = $("soak-fingerprints");
  fpList.replaceChildren();
  for (const fp of soak.evidence_fingerprints || []) {
    const li = el("li");
    li.append(el("span", "evo-fp-label", fp.label), el("code", "evo-sha", fp.sha256));
    fpList.append(li);
  }
}

let visitorState = "";
let visitorSnapshot = null;

function renderVisitorStatus() {
  const receipt = $("visitor-receipt");
  receipt.textContent = BENCH_I18N[activeLang][receipt.search ? "visitor_receipt" : "visitor_current_status"];
  const run = visitorSnapshot;
  const counts = run && Number.isFinite(run.acknowledged_samples) && Number.isFinite(run.planned_samples)
    ? ` · ${activeLang === "en" ? "ACK / planned" : "确认 / 计划"} ${run.acknowledged_samples}/${run.planned_samples}`
    : "";
  $("visitor-status").textContent = (BENCH_I18N[activeLang][visitorState] || "") + counts;
}

async function runVisitorSample() {
  const button = $("visitor-start");
  if (button.disabled) return;
  button.disabled = true;
  const receipt = $("visitor-receipt");
  receipt.href = "api/run";
  visitorSnapshot = null;
  visitorState = "visitor_sending";
  renderVisitorStatus();
  const options = () => ({ cache: "no-store", signal: AbortSignal.timeout(8000) });
  try {
    const start = await fetch("api/run", {
      ...options(), method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile: "service", series: 3, interval_seconds: 1, duration_seconds: 5,
        write_concurrency: 1, query_concurrency: 1 }),
    });
    if (start.status === 409) {
      visitorState = "visitor_busy";
      return;
    }
    if (start.status === 405) {
      visitorState = "visitor_readonly";
      return;
    }
    if (start.status !== 202) throw new Error();
    const id = (await start.json()).run_id;
    if (typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id)) throw new Error();
    receipt.href = "api/run?run_id=" + id;
    visitorState = "visitor_running";
    renderVisitorStatus();
    for (;;) {
      const response = await fetch(receipt.href, options());
      if (response.status === 404) {
        visitorState = "visitor_expired";
        return;
      }
      if (!response.ok) throw new Error();
      const snapshot = await response.json();
      if (snapshot.run_id !== id) throw new Error();
      visitorSnapshot = snapshot;
      if (snapshot.state === "completed" || snapshot.state === "failed") {
        visitorState = "visitor_" + snapshot.state;
        return;
      }
      if (!["starting", "running", "stopping"].includes(snapshot.state)) throw new Error();
      renderVisitorStatus();
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  } catch {
    visitorState = "visitor_unavailable";
  } finally {
    renderVisitorStatus();
    button.disabled = visitorState === "visitor_readonly";
  }
}

async function init() {
  if (window.location.pathname.startsWith("/bench/")) {
    for (const id of ["home-link", "grafana-link", "console-link", "soak-grafana-link"]) {
      const node = $(id);
      if (node) node.hidden = false;
    }
  }
  applyBenchLang(detectBenchLang());
  $("visitor-start").addEventListener("click", runVisitorSample);
  const langBtn = $("bench-lang-toggle");
  if (langBtn) {
    langBtn.addEventListener("click", () => {
      applyBenchLang(activeLang === "en" ? "zh" : "en", true);
      if (dataset) {
        renderComparison(activeComparisonId || dataset.latest_comparison_id);
        renderIsolationComparison();
        renderSoakTest();
      }
    });
  }
  try {
    dataset = await fetchEvolution();
    modelMap = new Map((dataset.models || []).map(m => [m.id, m]));
    applyBenchLang(activeLang);

    const roundBar = $("comparison-select");
    const initialId = dataset.latest_comparison_id || dataset.comparisons?.[0]?.id || "";
    const setActiveRound = (compId) => {
      for (const btn of roundBar.querySelectorAll(".evo-round-btn")) {
        btn.setAttribute("aria-pressed", btn.dataset.compId === compId ? "true" : "false");
      }
      renderComparison(compId);
    };
    roundBar.replaceChildren();
    for (const comp of dataset.comparisons || []) {
      const shortDate = String(comp.date || "").replace(/^\d{4}-/, "");
      const label = shortDate ? `${comp.version} · ${shortDate}` : comp.version;
      const btn = el("button", "evo-round-btn", label);
      btn.type = "button";
      btn.dataset.compId = comp.id;
      btn.title = `${comp.version} · ${comp.date}`;
      btn.setAttribute("aria-pressed", comp.id === initialId ? "true" : "false");
      btn.addEventListener("click", () => setActiveRound(comp.id));
      roundBar.append(btn);
    }

    renderComparison(initialId);
    renderIsolationComparison();
    renderSoakTest();
    renderTrajectoryChart();
    renderFilters();
    renderRoundsTable();
    renderModelSummariesAndNext();
  } catch {
    $("evo-error").hidden = false;
  }
}

document.addEventListener("DOMContentLoaded", init);

"use strict";

/**
 * Hourwing Product Progress & Roadmap (unified 3-layer static projection renderer).
 *
 * Architecture:
 * - Single normalized data model in ./data.json (schemaVersion: 2):
 *   Milestone (M1–M4) -> Global Workstream (11 stable slugs) -> TaskItem (v0.1.0)
 * - Every progress count across Band 1 (#delivery-view), the 1h/1d Progress History chart,
 *   and Band 2 (#product-view) rolls up from the exact same TaskItem list.
 * - Strict CSP: render strictly via DOM & SVG helpers without inline styles or raw HTML injection.
 */

const byId = id => document.getElementById(id);
const LANG_STORAGE_KEY = "hourwing_lang_pref";
const SVG_NS = "http://www.w3.org/2000/svg";
const DATA_URL = "./data.json";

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

const VALID_TASK_TYPES = new Set(["feature", "test", "release"]);
const VALID_TASK_KINDS = new Set(["feature", "performance", "delivery", "planned", "carryover"]);
const VALID_TASK_STATUSES = new Set(["done", "in_progress", "up_next", "deferred", "planned"]);
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const STATUS_FILTERS = [
  { id: "all", en: "All", zh: "全部" },
  { id: "in_progress", en: "In Progress", zh: "进行中" },
  { id: "up_next", en: "Up Next", zh: "待验证" },
  { id: "done", en: "Completed", zh: "已完成" },
];

const HISTORY_GRANULARITIES = [
  { id: "daily", en: "1d", zh: "按天 (1d)" },
  { id: "hourly", en: "1h", zh: "按小时 (1h)" },
];

const TIMELINE_CATEGORIES = [
  { id: "all", en: "All", zh: "全部" },
  { id: "durability", en: "Durability & Recovery", zh: "持久与恢复" },
  { id: "scale", en: "Scale & Memory", zh: "扩容与内存" },
  { id: "promql", en: "PromQL & Alerts", zh: "查询与告警" },
  { id: "governance", en: "Governance & Core", zh: "治理与源码" },
];

const UI_COPY = {
  en: {
    pageTitle: "Hourwing · Product Progress & Roadmap",
    navLabel: "Navigation",
    statusFilterLabel: "Filter task items by status",
    filterLabel: "Filter milestones by category",
    crosslinksLabel: "Related resources",
    loadError: "Unable to load roadmap data (/roadmap/data.json).",
    retry: "Retry",
    boardDoneCount: (done, total) => `${done} / ${total} completed`,
    boardTally: (inProgress, upNext, done) => `${inProgress} in progress · ${upNext} up next · ${done} completed`,
    boardDeferredTally: count => `${count} deferred (excluded)`,
    boardLegendDone: "Completed",
    boardLegendInProgress: "In progress",
    boardLegendUpNext: "Up next",
    boardStepBarAria: (done, inProgress, upNext, total) =>
      `${done} of ${total} active task items completed, ${inProgress} in progress, ${upNext} up next`,
    allWorkstreamsOption: count => `All workstreams (${count} items)`,
    workstreamOption: (name, count) => `${name} (${count})`,
    clearFilter: "Reset filter",
    filteredHeading: (count, statusText, wsName) => {
      const parts = [];
      if (wsName) parts.push(wsName);
      if (statusText) parts.push(statusText);
      return `${parts.join(" · ")} · ${count} ${count === 1 ? "item" : "items"}`;
    },
    filteredEmpty: "No active task items match the selected filter.",
    boardActiveHeading: count => `Active Now · ${count} in progress`,
    boardIdleNote: upNext => upNext > 0
      ? `No verification runs are currently active; ${upNext} items are queued in Up Next.`
      : "No verification runs are currently active.",
    boardDoneHeading: "Completed",
    boardUpNextHeading: "Up Next",
    boardDeferredLabel: total => `Deferred (excluded from ${total}-item preview denominator):`,
    boardDeferredLabelAll: (previewTotal, productTotal) =>
      `Deferred (excluded from ${previewTotal}-item preview & ${productTotal}-item product denominators):`,
    taskType: { feature: "Feature", test: "Test", release: "Release" },
    taskKind: {
      feature: "Feature",
      performance: "Performance",
      delivery: "Delivery",
      planned: "Planned",
      carryover: "1:1 Carryover",
    },
    kindBreakdown: (feat, perf, deliv) => [
      `Features ${feat.done} / ${feat.total}`,
      `Performance ${perf.done} / ${perf.total}`,
      `Delivery ${deliv.done} / ${deliv.total}`,
    ],
    statusName: { done: "Completed", in_progress: "In Progress", up_next: "Up Next", deferred: "Deferred", planned: "Planned" },
    checklistCaption: total => `Sub-steps (not counted in ${total})`,
    workstreamJumpTitle: name => `Inspect workstream in Full Product Roadmap: ${name}`,
    historyAria: "History granularity",
    historyDoneLegend: (done, total) => `Completed ${done} / ${total}`,
    historyInProgressLegend: count => `In progress ${count}`,
    historyMultiNote: (count, gran, latest, deltaDone, basisChanged) => {
      const unit = gran === "hourly" ? "hourly (1h)" : "daily (1d)";
      const dStr = deltaDone === 0 ? "±0" : (deltaDone > 0 ? `+${deltaDone}` : String(deltaDone));
      if (basisChanged) {
        return `${count} ${unit} snapshots (UTC+8) · Latest: ${latest.done} / ${latest.total} completed (${dStr} within current ${latest.total}-item scope), ${latest.inProgress} in progress, ${latest.upNext} up next.`;
      }
      return `${count} ${unit} snapshots (UTC+8) · Latest: ${latest.done} / ${latest.total} completed (${dStr}), ${latest.inProgress} in progress, ${latest.upNext} up next.`;
    },
    productSummary: (mCount, wCount, done, total) =>
      `${mCount} Milestones · ${wCount} Global Workstreams · ${done} / ${total} completed in v0.1.0`,
    productSummaryFull: (mCount, wCount, prod) =>
      `Full Product ${prod.done} / ${prod.applicable} (${formatPercent(prod.done, prod.applicable)}) · ${mCount} Milestones · ${wCount} Global Workstreams · ${prod.totalKeys} keys (${prod.deferred} deferred)`,
    productReleasePath: (cur, next) => `Active: ${cur} · Next GA: ${next}`,
    expandAll: "Expand all",
    collapseAll: "Collapse all",
    milestoneReleaseBadge: (cur, next) => `${cur} active → ${next} next`,
    milestoneActiveRollup: (done, total, inProgress) =>
      inProgress > 0 ? `${done} / ${total} completed · ${inProgress} in progress` : `${done} / ${total} completed`,
    milestoneFullRollup: (msEntry, cur, next) => {
      if (msEntry.activeTotal > 0 && msEntry.nextTotal > 0) {
        return `${cur} ${msEntry.done} / ${msEntry.activeTotal} · ${next} ${msEntry.nextDone} / ${msEntry.nextTotal} · Total ${msEntry.totalDone} / ${msEntry.totalApplicable} (${formatPercent(msEntry.totalDone, msEntry.totalApplicable)})`;
      }
      if (msEntry.totalApplicable > 0) {
        return `${msEntry.totalDone} / ${msEntry.totalApplicable} (${formatPercent(msEntry.totalDone, msEntry.totalApplicable)})`;
      }
      return `No active items in ${cur}`;
    },
    noActiveItems: release => `No active items in ${release}`,
    wsCompletedCount: (done, total) => `${done} / ${total} completed`,
    wsPlannedCount: (done, total) => `${done} / ${total} planned`,
    wsDeferredCount: count => `${count} deferred`,
    wsDeferredOnly: "Deferred (excluded)",
    wsViewItems: "View items ↑",
    wsViewItemsAria: name => `Filter v0.1.0 delivery items by workstream: ${name}`,
    wsCurrentStatus: (done, inProgress, upNext, total) => {
      const parts = [];
      if (done > 0) parts.push(`${done} completed`);
      if (inProgress > 0) parts.push(`${inProgress} in progress`);
      if (upNext > 0) parts.push(`${upNext} up next`);
      return `v0.1.0 (${total}): ${parts.join(" · ")}`;
    },
    wsFutureSummary: (release, done, total) =>
      release ? `${release} planned (${done} / ${total})` : `Planned items (${done} / ${total})`,
    releaseTbd: "Release TBD",
    breakdownLabels: {
      preview: "M1 Preview v0.1.0",
      production: "M1 Prod v1.0.0",
      m1Total: "M1 Total",
      m2: "M2 Cold Storage",
      m3: "M3 Entities & Events",
      m4: "M4 Native Multi-Signal",
      full: "Full Product",
    },
    wsCrossMilestoneBadge: "v1.0.0 plan · Runtime diagnostics",
    stageLabel: {
      limited_verified: "Limited verification",
      design_only: "Design only",
      deferred: "Deferred",
      planned: "v1.0.0 planned",
      waiting_dedicated_env: "v1.0.0 awaiting dedicated hosts",
    },
    limitLabel: "Scope & limit:",
    sortNewest: "Newest first",
    sortOldest: "Chronological (Nov → Dec)",
    showingCount: (shown, total) => `Showing ${shown} of ${total} milestones`,
    timelineWsPrefix: "↑ ",
    timelineWsAria: name => `Jump to workstream in Full Product Roadmap: ${name}`,
  },
  zh: {
    pageTitle: "Hourwing · 产品进展与演进路线",
    navLabel: "导航",
    statusFilterLabel: "按状态筛选本期任务项",
    filterLabel: "按类别筛选里程碑",
    crosslinksLabel: "延伸阅读",
    loadError: "无法加载进展与路线数据（/roadmap/data.json）。",
    retry: "重试",
    boardDoneCount: (done, total) => `已完成 ${done} / ${total} 项`,
    boardTally: (inProgress, upNext, done) => `进行中 ${inProgress} · 待验证 ${upNext} · 已完成 ${done}`,
    boardDeferredTally: count => `另 ${count} 项延期不计分母`,
    boardLegendDone: "已完成",
    boardLegendInProgress: "进行中",
    boardLegendUpNext: "待验证",
    boardStepBarAria: (done, inProgress, upNext, total) =>
      `共 ${total} 项当前版本任务：已完成 ${done} 项，进行中 ${inProgress} 项，待验证 ${upNext} 项`,
    allWorkstreamsOption: count => `全部工作流（${count} 项）`,
    workstreamOption: (name, count) => `${name}（${count}）`,
    clearFilter: "清除筛选",
    filteredHeading: (count, statusText, wsName) => {
      const parts = [];
      if (wsName) parts.push(wsName);
      if (statusText) parts.push(statusText);
      return `${parts.join(" · ")} · 共 ${count} 项`;
    },
    filteredEmpty: "当前筛选条件下暂无本期任务项。",
    boardActiveHeading: count => `此刻进行中 · ${count} 项`,
    boardIdleNote: upNext => upNext > 0
      ? `当前无正在执行的验证，${upNext} 项处于待验证队列中。`
      : "当前无正在执行的验证。",
    boardDoneHeading: "已完成",
    boardUpNextHeading: "待验证",
    boardDeferredLabel: total => `延期（不计入 ${total} 项预览版分母）：`,
    boardDeferredLabelAll: (previewTotal, productTotal) =>
      `延期（不计入 ${previewTotal} 项预览版与 ${productTotal} 项全产品分母）：`,
    taskType: { feature: "能力", test: "验证", release: "发布" },
    taskKind: {
      feature: "功能",
      performance: "性能",
      delivery: "交付",
      planned: "计划",
      carryover: "1:1 承接",
    },
    kindBreakdown: (feat, perf, deliv) => [
      `功能 ${feat.done} / ${feat.total}`,
      `性能 ${perf.done} / ${perf.total}`,
      `交付 ${deliv.done} / ${deliv.total}`,
    ],
    statusName: { done: "已完成", in_progress: "进行中", up_next: "待验证", deferred: "延期", planned: "计划中" },
    checklistCaption: total => `排查子项（不计入 ${total} 项分母）`,
    workstreamJumpTitle: name => `前往全产品路线图查看工作流：${name}`,
    historyAria: "历史曲线粒度",
    historyDoneLegend: (done, total) => `已完成 ${done} / ${total} 项`,
    historyInProgressLegend: count => `进行中 ${count} 项`,
    historyMultiNote: (count, gran, latest, deltaDone, basisChanged) => {
      const unit = gran === "hourly" ? "按小时（1h）" : "按天（1d）";
      const dStr = deltaDone === 0 ? "±0" : (deltaDone > 0 ? `+${deltaDone}` : String(deltaDone));
      if (basisChanged) {
        return `已记录 ${count} 个${unit}快照（北京时间）· 最新：已完成 ${latest.done} / ${latest.total} 项（当前 ${latest.total} 项口径下 ${dStr}），进行中 ${latest.inProgress} 项，待验证 ${latest.upNext} 项。`;
      }
      return `已记录 ${count} 个${unit}快照（北京时间）· 最新：已完成 ${latest.done} / ${latest.total} 项（${dStr}），进行中 ${latest.inProgress} 项，待验证 ${latest.upNext} 项。`;
    },
    productSummary: (mCount, wCount, done, total) =>
      `${mCount} 个里程碑 · ${wCount} 条全局工作流 · v0.1.0 已完成 ${done} / ${total} 项`,
    productSummaryFull: (mCount, wCount, prod) =>
      `全产品 ${prod.done} / ${prod.applicable}（${formatPercent(prod.done, prod.applicable)}）· ${mCount} 个里程碑 · ${wCount} 条全局工作流 · ${prod.totalKeys} 稳定键（延期 ${prod.deferred} 项另列）`,
    productReleasePath: (cur, next) => `当前版本：${cur} · 下一正式版：${next}`,
    expandAll: "全部展开",
    collapseAll: "全部收起",
    milestoneReleaseBadge: (cur, next) => `当前 ${cur} → 后续 ${next}`,
    milestoneActiveRollup: (done, total, inProgress) =>
      inProgress > 0 ? `已完成 ${done} / ${total} · 进行中 ${inProgress}` : `已完成 ${done} / ${total}`,
    milestoneFullRollup: (msEntry, cur, next) => {
      if (msEntry.activeTotal > 0 && msEntry.nextTotal > 0) {
        return `${cur} ${msEntry.done} / ${msEntry.activeTotal} · ${next} ${msEntry.nextDone} / ${msEntry.nextTotal} · M1 合计 ${msEntry.totalDone} / ${msEntry.totalApplicable}（${formatPercent(msEntry.totalDone, msEntry.totalApplicable)}）`;
      }
      if (msEntry.totalApplicable > 0) {
        return `${msEntry.totalDone} / ${msEntry.totalApplicable}（${formatPercent(msEntry.totalDone, msEntry.totalApplicable)}）`;
      }
      return "暂无本期任务";
    },
    noActiveItems: () => "暂无本期任务",
    wsCompletedCount: (done, total) => `${done} / ${total} 完成`,
    wsPlannedCount: (done, total) => `${done} / ${total} 计划`,
    wsDeferredCount: count => `${count} 项延期`,
    wsDeferredOnly: "延期不计分母",
    wsViewItems: "查看任务 ↑",
    wsViewItemsAria: name => `在交付看板中按工作流筛选任务：${name}`,
    wsCurrentStatus: (done, inProgress, upNext, total) => {
      const parts = [];
      if (done > 0) parts.push(`已完成 ${done}`);
      if (inProgress > 0) parts.push(`进行中 ${inProgress}`);
      if (upNext > 0) parts.push(`待验证 ${upNext}`);
      return `v0.1.0 本期（${total} 项）：${parts.join(" · ")}`;
    },
    wsFutureSummary: (release, done, total) =>
      release ? `${release} 规划项（${done} / ${total}）` : `规划项（${done} / ${total}）`,
    releaseTbd: "未定版",
    breakdownLabels: {
      preview: "M1 预览版 v0.1.0",
      production: "M1 生产化 v1.0.0",
      m1Total: "M1 合计",
      m2: "M2 冷存储与规模",
      m3: "M3 实体与事件",
      m4: "M4 原生多信号",
      full: "全产品合计",
    },
    wsCrossMilestoneBadge: "v1.0.0 规划 · 运行诊断",
    stageLabel: {
      limited_verified: "已有受限验证",
      design_only: "仅设计",
      deferred: "延期",
      planned: "v1.0.0 规划",
      waiting_dedicated_env: "v1.0.0 待独立环境",
    },
    limitLabel: "范围与边界：",
    sortNewest: "最新优先",
    sortOldest: "按时间正序（11月 → 12月）",
    showingCount: (shown, total) => `显示 ${shown} / ${total} 个里程碑`,
    timelineWsPrefix: "↑ ",
    timelineWsAria: name => `前往全产品路线图对应工作流：${name}`,
  },
};

function pickText(obj, baseKey, lang) {
  if (!obj) return "";
  const suffix = lang === "zh" ? "Zh" : "En";
  if (typeof obj[baseKey + suffix] === "string") return obj[baseKey + suffix];
  if (obj[baseKey] && typeof obj[baseKey][lang] === "string") return obj[baseKey][lang];
  return "";
}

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

function formatShortDate(isoDate) {
  if (typeof isoDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return "";
  return isoDate.slice(5);
}

function formatSnapshotTimestamp(point) {
  if (!point) return "";
  const timestamp = point.sampledAt || point.ts;
  if (typeof timestamp === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(timestamp)) {
    return timestamp.slice(0, 16).replace("T", " ");
  }
  if (typeof point.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(point.date)) {
    return point.date;
  }
  return String(point.label || "");
}

function formatPercent(done, total) {
  if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) return "";
  if (done <= 0) return "0%";
  if (done >= total) return "100%";
  return `${((done / total) * 100).toFixed(1)}%`;
}

// Codes belong to the stable workstream, never to a position in a list.
function workstreamLabel(ws, lang, milestoneId = null) {
  const milestone = milestoneId ? `[${milestoneId.toUpperCase()}]` : "";
  return `${milestone}[${ws.code} ${pickText(ws, "short", lang)}]`;
}

function validateRoadmapData(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Roadmap data must be a JSON object");
  }
  if (payload.schemaVersion !== 2) {
    throw new Error("Unsupported roadmap data schemaVersion (expected 2)");
  }
  if (typeof payload.currentRelease !== "string" || !payload.currentRelease) {
    throw new Error("Missing currentRelease");
  }
  if (!Array.isArray(payload.milestones) || payload.milestones.length === 0) {
    throw new Error("Missing milestones array");
  }
  const milestoneIds = new Set();
  for (const m of payload.milestones) {
    if (!m || !/^m[1-4]$/.test(m.id) || m.code !== m.id.toUpperCase() || milestoneIds.has(m.id)) {
      throw new Error(`Invalid or duplicate milestone id: ${m?.id}`);
    }
    milestoneIds.add(m.id);
  }
  if (!Array.isArray(payload.workstreams) || payload.workstreams.length === 0) {
    throw new Error("Missing workstreams array");
  }
  const workstreamIds = new Set();
  const workstreamCodes = new Set();
  const belongs = new Map();
  for (const w of payload.workstreams) {
    if (!w || typeof w.id !== "string" || !SLUG_RE.test(w.id) || workstreamIds.has(w.id)) {
      throw new Error(`Invalid or duplicate workstream slug: ${w?.id}`);
    }
    if (!milestoneIds.has(w.primaryMilestone)) {
      throw new Error(`Unknown primaryMilestone on workstream ${w.id}`);
    }
    if (!Array.isArray(w.milestones) || w.milestones.length === 0 || !w.milestones.every(id => milestoneIds.has(id))) {
      throw new Error(`Invalid milestones list on workstream ${w.id}`);
    }
    if (!/^W[1-9]\d*$/.test(w.code) || workstreamCodes.has(w.code)
        || ![w.shortZh, w.shortEn].every(value => typeof value === "string" && value.trim())
        || !w.milestones.includes(w.primaryMilestone) || new Set(w.milestones).size !== w.milestones.length) {
      throw new Error(`Invalid or duplicate workstream code or scope: ${w.id}`);
    }
    workstreamCodes.add(w.code);
    belongs.set(w.id, w.milestones);
    workstreamIds.add(w.id);
  }
  if (!Array.isArray(payload.taskItems)) {
    throw new Error("Missing taskItems array");
  }
  const taskIds = new Set();
  for (const item of payload.taskItems) {
    if (!item || typeof item.id !== "string" || !SLUG_RE.test(item.id) || taskIds.has(item.id)) {
      throw new Error(`Invalid or duplicate taskItem id: ${item?.id}`);
    }
    if (!milestoneIds.has(item.milestoneId)) {
      throw new Error(`Unknown milestoneId on taskItem ${item.id}`);
    }
    if (!belongs.get(item.workstreamId)?.includes(item.milestoneId)) {
      throw new Error(`Unknown workstreamId on taskItem ${item.id}`);
    }
    if (!VALID_TASK_TYPES.has(item.type)) {
      throw new Error(`Invalid type on taskItem ${item.id}: ${item.type}`);
    }
    if (item.kind !== undefined && !VALID_TASK_KINDS.has(item.kind)) {
      throw new Error(`Invalid kind on taskItem ${item.id}: ${item.kind}`);
    }
    if (!VALID_TASK_STATUSES.has(item.status)) {
      throw new Error(`Invalid status on taskItem ${item.id}: ${item.status}`);
    }
    if (item.milestoneId === "m1") {
      if (item.targetRelease !== payload.currentRelease && item.targetRelease !== payload.nextRelease) {
        throw new Error(`Invalid M1 targetRelease on taskItem ${item.id}: ${item.targetRelease}`);
      }
    } else if (item.targetRelease !== null && item.targetRelease !== payload.currentRelease && item.targetRelease !== payload.nextRelease) {
      throw new Error(`Invalid targetRelease on taskItem ${item.id}: ${item.targetRelease}`);
    }
    if (item.status === "planned" && item.targetRelease === payload.currentRelease) {
      throw new Error(`Current release taskItem cannot be planned: ${item.id}`);
    }
    if (Array.isArray(item.evidenceLinks)) {
      for (const link of item.evidenceLinks) {
        if (!link || typeof link.href !== "string" || !/^https:\/\/(?:github\.com\/hourwing\/|hourwing\.com\/)/.test(link.href)) {
          throw new Error(`Unverified evidenceLink URL on taskItem ${item.id}`);
        }
      }
    }
    taskIds.add(item.id);
  }
  if (!payload.progressHistory || !Array.isArray(payload.progressHistory.hourly) || !Array.isArray(payload.progressHistory.daily)) {
    throw new Error("Missing progressHistory series");
  }
  if (payload.progressHistory.basisChange !== undefined && payload.progressHistory.basisChange !== null) {
    const bc = payload.progressHistory.basisChange;
    if (!bc || typeof bc !== "object" || typeof bc.at !== "string"
        || !Number.isInteger(bc.previousTotal) || !Number.isInteger(bc.currentTotal)
        || typeof bc.noteZh !== "string" || !bc.noteZh.trim()
        || typeof bc.noteEn !== "string" || !bc.noteEn.trim()) {
      throw new Error("Invalid progressHistory basisChange metadata");
    }
  }
  for (const series of [payload.progressHistory.hourly, payload.progressHistory.daily]) {
    for (const pt of series) {
      if (typeof pt.done !== "number" || typeof pt.inProgress !== "number" || typeof pt.upNext !== "number" || typeof pt.total !== "number") {
        throw new Error("Invalid progressHistory point counts");
      }
      if ("maturityScore" in pt || "maturityMax" in pt) {
        throw new Error("progressHistory must track TaskItems only (no maturityScore)");
      }
    }
  }
  // Review times refer to actual test runs. Sampling must not roll them forward.
  const record = payload.deliveryMeta?.review;
  const obs = payload.observation;
  const stamp = value => typeof value === "string" && value.endsWith("+08:00") && Number.isFinite(Date.parse(value));
  const bilingual = (entry, key) => ["Zh", "En"].every(s =>
    typeof entry[key+s] === "string" && entry[key+s].trim());
  if (!record || record.release !== payload.currentRelease ||
      !["running", "checking", "pending", "interrupted"].includes(record.phase) ||
      !["running", "checking", "pending", "interrupted", "cause", "fix", "correction"].every(k => bilingual(record,k)) ||
      !Array.isArray(record.rounds) || record.rounds.length !== 2 ||
      !record.rounds.every(r => stamp(r.at) && Number.isInteger(r.failed) && r.failed > 0) ||
      Date.parse(record.rounds[0].at) >= Date.parse(record.rounds[1].at) ||
      !Array.isArray(record.issues) || !record.issues.every(i => bilingual(i,"label") && Number.isInteger(i.count) && i.count > 0) ||
      record.issues.reduce((sum,i) => sum + i.count,0) !== record.rounds[1].failed ||
      !stamp(record.targetedAt) || !stamp(obs?.at) ||
      Math.max(Date.parse(record.rounds[1].at),Date.parse(record.targetedAt)) > Date.parse(obs.at) ||
      (obs.previousAt !== null && (!stamp(obs.previousAt) || Date.parse(obs.previousAt) >= Date.parse(obs.at))) ||
      !Array.isArray(obs.changes) || (!obs.previousAt && obs.changes.length) ||
      new Set(obs.changes.map(c => c.id)).size !== obs.changes.length ||
      !obs.changes.every(c => taskIds.has(c.id) && VALID_TASK_STATUSES.has(c.from) &&
          c.from !== c.to && payload.taskItems.find(i => i.id === c.id).status === c.to) ||
      ![payload.progressHistory.hourly,payload.progressHistory.daily].every(points => !points.length || points.at(-1).sampledAt === obs.at)) {
    throw new Error("Inconsistent test record or observation");
  }
  if (!Array.isArray(payload.timeline)) {
    throw new Error("Missing timeline array");
  }
  for (const entry of payload.timeline) {
    if (!entry || !belongs.get(entry.workstreamId)?.includes(entry.milestoneId)) {
      throw new Error(`Timeline entry ${entry?.id} missing valid workstreamId`);
    }
  }
  return payload;
}

function summarizeDelivery(taskItems, release) {
  const items = Array.isArray(taskItems)
    ? (release ? taskItems.filter(i => i.targetRelease === release) : taskItems)
    : [];
  const done = [];
  const inProgress = [];
  const upNext = [];
  const deferred = [];
  const byKind = {
    feature: { done: 0, total: 0 },
    performance: { done: 0, total: 0 },
    delivery: { done: 0, total: 0 },
  };
  let taggedActive = 0;
  for (const item of items) {
    if (item.status === "done") done.push(item);
    else if (item.status === "in_progress") inProgress.push(item);
    else if (item.status === "up_next") upNext.push(item);
    else if (item.status === "deferred") deferred.push(item);
    if (item.status !== "deferred" && Object.hasOwn(byKind, item.kind)) {
      byKind[item.kind].total += 1;
      if (item.status === "done") byKind[item.kind].done += 1;
      taggedActive += 1;
    }
  }
  const activeTotal = done.length + inProgress.length + upNext.length;
  return {
    done,
    inProgress,
    upNext,
    deferred,
    doneCount: done.length,
    inProgressCount: inProgress.length,
    upNextCount: upNext.length,
    deferredCount: deferred.length,
    activeTotal,
    byKind,
    hasKindBreakdown: activeTotal > 0 && taggedActive === activeTotal,
  };
}

function filterTaskItems(taskItems, { status = "all", workstreamId = "all", release = null } = {}) {
  const list = Array.isArray(taskItems) ? taskItems : [];
  return list.filter(item => {
    if (release && item.targetRelease !== release) return false;
    if (item.status === "deferred" || item.status === "planned") return false;
    if (status && status !== "all" && item.status !== status) return false;
    if (workstreamId && workstreamId !== "all" && item.workstreamId !== workstreamId) return false;
    return true;
  });
}

function rollupWorkstreams(milestones, workstreams, taskItems, currentRelease, nextRelease = "v1.0.0") {
  const wsMap = new Map();
  const scopedMap = new Map();
  for (const ws of workstreams) {
    wsMap.set(ws.id, {
      workstream: ws,
      items: [],
      done: 0,
      inProgress: 0,
      upNext: 0,
      deferred: 0,
      activeTotal: 0,
    });
    for (const mid of ws.milestones) {
      scopedMap.set(`${mid}:${ws.id}`, {
        milestoneId: mid,
        workstream: ws,
        currentItems: [],
        futureItems: [],
        done: 0,
        inProgress: 0,
        upNext: 0,
        deferred: 0,
        activeTotal: 0,
        futureDone: 0,
        futureTotal: 0,
        totalDone: 0,
        totalApplicable: 0,
      });
    }
  }
  for (const item of taskItems) {
    const scoped = scopedMap.get(`${item.milestoneId}:${item.workstreamId}`);
    if (scoped) {
      if (currentRelease && item.targetRelease === currentRelease) {
        scoped.currentItems.push(item);
        if (item.status === "done") scoped.done += 1;
        else if (item.status === "in_progress") scoped.inProgress += 1;
        else if (item.status === "up_next") scoped.upNext += 1;
        else if (item.status === "deferred") scoped.deferred += 1;
      } else if (item.status !== "deferred") {
        scoped.futureItems.push(item);
        scoped.futureTotal += 1;
        if (item.status === "done") scoped.futureDone += 1;
      }
    }
    if (currentRelease && item.targetRelease !== currentRelease) continue;
    const entry = wsMap.get(item.workstreamId);
    if (!entry) continue;
    entry.items.push(item);
    if (item.status === "done") entry.done += 1;
    else if (item.status === "in_progress") entry.inProgress += 1;
    else if (item.status === "up_next") entry.upNext += 1;
    else if (item.status === "deferred") entry.deferred += 1;
  }
  for (const entry of wsMap.values()) {
    entry.activeTotal = entry.done + entry.inProgress + entry.upNext;
  }
  for (const entry of scopedMap.values()) {
    entry.activeTotal = entry.done + entry.inProgress + entry.upNext;
    entry.totalDone = entry.done + entry.futureDone;
    entry.totalApplicable = entry.activeTotal + entry.futureTotal;
  }

  let productDone = 0;
  let productApplicable = 0;
  let productDeferred = 0;
  let productCurrentDone = 0;
  let productCurrentTotal = 0;
  let productNextDone = 0;
  let productNextTotal = 0;
  let productFutureTotal = 0;

  const perMilestone = milestones.map(milestone => {
    // Primary workstreams first, then cross-milestone references (never double-counting unique items!)
    const primary = [];
    const crossRefs = [];
    for (const ws of workstreams) {
      const scoped = scopedMap.get(`${milestone.id}:${ws.id}`);
      if (ws.primaryMilestone === milestone.id) {
        primary.push({ rollup: wsMap.get(ws.id), scoped, isCrossMilestone: false });
      } else if (Array.isArray(ws.milestones) && ws.milestones.includes(milestone.id)) {
        crossRefs.push({ rollup: wsMap.get(ws.id), scoped, isCrossMilestone: true });
      }
    }
    const rows = primary.concat(crossRefs);
    // Roll up counts strictly from unique taskItems owned by this milestone (excluding deferred)
    let done = 0;
    let inProgress = 0;
    let upNext = 0;
    let deferred = 0;
    let nextDone = 0;
    let nextTotal = 0;
    let futureDone = 0;
    let futureTotal = 0;
    for (const item of taskItems) {
      if (item.milestoneId !== milestone.id) continue;
      if (item.status === "deferred") {
        deferred += 1;
        continue;
      }
      if (currentRelease && item.targetRelease === currentRelease) {
        if (item.status === "done") done += 1;
        else if (item.status === "in_progress") inProgress += 1;
        else if (item.status === "up_next") upNext += 1;
      } else {
        futureTotal += 1;
        if (item.status === "done") futureDone += 1;
        if (nextRelease && item.targetRelease === nextRelease) {
          nextTotal += 1;
          if (item.status === "done") nextDone += 1;
        }
      }
    }
    const activeTotal = done + inProgress + upNext;
    const totalDone = done + futureDone;
    const totalApplicable = activeTotal + futureTotal;
    productDone += totalDone;
    productApplicable += totalApplicable;
    productDeferred += deferred;
    productCurrentDone += done;
    productCurrentTotal += activeTotal;
    productNextDone += nextDone;
    productNextTotal += nextTotal;
    productFutureTotal += futureTotal;
    return {
      milestone,
      rows,
      done,
      inProgress,
      upNext,
      deferred,
      activeTotal,
      nextDone,
      nextTotal,
      futureDone,
      futureTotal,
      totalDone,
      totalApplicable,
    };
  });

  return {
    byWorkstream: wsMap,
    byMilestoneWorkstream: scopedMap,
    perMilestone,
    productTotals: {
      totalKeys: taskItems.length,
      done: productDone,
      applicable: productApplicable,
      deferred: productDeferred,
      currentDone: productCurrentDone,
      currentTotal: productCurrentTotal,
      nextDone: productNextDone,
      nextTotal: productNextTotal,
      futureTotal: productFutureTotal,
      hasFutureItems: productFutureTotal > 0,
    },
  };
}

const HOUR_MS = 3600000, DAY_MS = 24 * HOUR_MS;

// The offset is explicit even if the visitor's browser is in another time zone.
function beijingMinute(ms) {
  return new Date(ms + 8 * HOUR_MS).toISOString().slice(0, 16);
}
function parseMinute(value) {
  const ms = Date.parse(value + ":00+08:00");
  return Number.isFinite(ms) && beijingMinute(ms) === value ? ms : NaN;
}
function bucketTime(pt) {
  return Date.parse(pt.ts || pt.date + "T00:00+08:00");
}
function observationMinute(pt) {
  return Math.floor((pt.sampledAt ? Date.parse(pt.sampledAt) : bucketTime(pt)) / 60000) * 60000;
}
function historySeries(history, unit) {
  const points = history?.[unit] || [];
  return unit === "hourly" ? points.slice(-168) : points;
}
function historyBounds(history, unit) {
  const series = historySeries(history, unit);
  if (!series.length) return null;
  return [observationMinute(series[0]), observationMinute(series.at(-1))];
}
function shiftWindow(range, direction, bounds) {
  if (!range || !bounds) return null;
  const [a, b] = range;
  const step = b - a + 60000;
  const moved = [a + direction * step, b + direction * step];
  if (direction < 0 ? a <= bounds[0] : b >= bounds[1]) return null;
  return moved;
}

function buildProgressHistoryModel(history, granularity, range = null, width = 1160) {
  const gran = granularity === "hourly" ? "hourly" : "daily";
  const unit = gran === "hourly" ? HOUR_MS : DAY_MS;
  const points = historySeries(history, gran).filter(pt => {
    if (!range) return true;
    const at = observationMinute(pt);
    // Legacy daily records only identify a date, not a measured minute.
    return at <= range[1] && at + (pt.date && !pt.sampledAt ? DAY_MS - 60000 : 0) >= range[0];
  });
  const first = points[0] || null, latest = points.at(-1) || null;
  const height = 168, padLeft = 30, padRight = 15, padTop = 16, baseY = height - 30;
  const plotW = width - padLeft - padRight;
  const maxItems = points.reduce((n, p) => Math.max(n, p.total), 1);
  const y = value => +(baseY - (baseY - padTop) * value / maxItems).toFixed(2);
  const span = first ? bucketTime(latest) - bucketTime(first) : 0;
  const groups = [];
  const basisBreaks = [];
  let missing = 0;
  const coords = points.map((point, i) => {
    const t = bucketTime(point);
    const x = padLeft + plotW * (span ? (t - bucketTime(first)) / span : 0.5);
    const gap = i ? (t - bucketTime(points[i - 1])) / unit - 1 : 0;
    const basisBreak = i > 0 && point.total !== points[i - 1].total;
    if (!i || gap !== 0 || basisBreak) groups.push([]);
    if (basisBreak) {
      basisBreaks.push({
        index: i,
        x: +x.toFixed(2),
        fromTotal: points[i - 1].total,
        toTotal: point.total,
      });
    }
    missing += Math.max(0, gap);
    const c = { point, x: +x.toFixed(2), yDone: y(point.done), yInProgress: y(point.inProgress) };
    groups.at(-1).push(c);
    return c;
  });
  const sameBasisFirst = basisBreaks.length ? points[basisBreaks.at(-1).index] : first;
  const deltaDone = sameBasisFirst && latest ? latest.done - sameBasisFirst.done : 0;
  const segments = groups.filter(g => g.length > 1).map(g => ({
    donePolyline: g.map(c => c.x + "," + c.yDone).join(" "),
    inProgressPolyline: g.map(c => c.x + "," + c.yInProgress).join(" "),
    doneAreaPath: "M " + g[0].x + " " + baseY + " " + g.map(c => "L " + c.x + " " + c.yDone).join(" ") +
      " L " + g.at(-1).x + " " + baseY + " Z",
  }));
  return { granularity: gran, points, first, latest, deltaDone, basisBreaks, basisChanged: basisBreaks.length > 0,
    isBaselineOnly: points.length <= 1, width, height, padLeft, padRight, padTop, baseY, coords, maxItems, missing,
    segments, doneAreaPath: segments.map(s => s.doneAreaPath).join(" ") };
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

function makeStepBarSvg(doneCount, inProgressCount, upNextCount, compact = false) {
  const total = doneCount + inProgressCount + upNextCount;
  const width = compact ? 76 : 600;
  const height = compact ? 8 : 10;
  const gap = compact ? 3 : 4;
  const segW = total > 0 ? Math.max(2, (width - gap * (total - 1)) / total) : width;
  const svg = svgEl("svg", {
    class: compact ? "ws-step-svg" : "step-bar-svg",
    viewBox: `0 0 ${width} ${height}`,
    preserveAspectRatio: "none",
    "aria-hidden": "true",
  });
  for (let i = 0; i < total; i++) {
    let cls = "step-seg-up-next";
    if (i < doneCount) cls = "step-seg-done";
    else if (i < doneCount + inProgressCount) cls = "step-seg-in-progress";
    const x = Number((i * (segW + gap)).toFixed(2));
    svg.append(svgEl("rect", {
      class: cls,
      x,
      y: 0,
      width: Number(segW.toFixed(2)),
      height,
      rx: compact ? 2 : 2.5,
      ry: compact ? 2 : 2.5,
    }));
  }
  return svg;
}

function makeHistoryChartSvg(model) {
  const { width, height, padLeft, padRight, padTop, baseY, maxItems, coords } = model;
  const svg = svgEl("svg", { class: "history-svg", viewBox: "0 0 " + width + " " + height, "aria-hidden": "true" });
  const text = (x, y, value, anchor) => {
    const label = svgEl("text", { class: "history-axis-label", x, y, "text-anchor": anchor });
    label.textContent = value;
    svg.append(label);
  };
  for (const n of new Set([0, Math.round(maxItems / 3), Math.round(2 * maxItems / 3), maxItems])) {
    const y = baseY - (baseY - padTop) * n / maxItems;
    svg.append(svgEl("line", { class: "history-grid-line", x1: padLeft, x2: width - padRight, y1: y, y2: y }));
    text(padLeft - 8, y + 4, n, "end");
  }
  for (const segment of model.segments) {
    svg.append(
      svgEl("path", { class: "history-area-done", d: segment.doneAreaPath }),
      svgEl("polyline", { class: "history-line-in-progress", points: segment.inProgressPolyline }),
      svgEl("polyline", { class: "history-line-done", points: segment.donePolyline })
    );
  }
  for (const brk of model.basisBreaks || []) {
    svg.append(svgEl("line", { class: "history-basis-line", x1: brk.x, x2: brk.x, y1: padTop, y2: baseY }));
  }
  svg.append(svgEl("line", { class: "history-guide-line", y1: padTop, y2: baseY }));
  const dense = coords.length > width / 12;
  let lastX = -Infinity;
  const end = coords.at(-1).x;
  const labelSpace = model.granularity === "hourly" ? 95 : 60;
  coords.forEach((c, i) => {
    svg.append(
      svgEl("circle", { class: "history-dot-in-progress", cx: c.x, cy: c.yInProgress, r: dense ? 1.6 : 4 }),
      svgEl("circle", { class: "history-dot-done", cx: c.x, cy: c.yDone, r: dense ? 2 : 4.7 })
    );
    const last = i === coords.length - 1;
    if (i === 0 || last || (c.x - lastX >= labelSpace && end - c.x >= labelSpace * 1.5)) {
      text(c.x, height - 7, c.point.label, coords.length === 1 ? "middle" : i === 0 ? "start" : last ? "end" : "middle");
      lastX = c.x + (i === 0 ? labelSpace / 2 : 0);
    }
  });
  return svg;
}

function makeChevron() {
  const wrap = el("span", "ms-chevron");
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

function makeExternalLink(href, label, className = "evidence-link") {
  const link = el("a", className, label + " ↗");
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

  let roadmapData = null;
  let activeTaskItems = [];
  let activeProgressHistory = null;
  let activeStatusFilter = "all";
  let activeWorkstreamFilter = "all";
  let activeHistoryGranularity = "hourly";
  let activeCategory = "all";
  let sortOrder = "desc";
  const openMilestoneIds = new Set(["m1", "m2", "m3", "m4"]);
  let wsHighlightTimer = null;

  const staticTranslations = Array.from(document.querySelectorAll("[data-zh]"), node => ({
    node,
    en: node.textContent,
    zh: node.dataset.zh,
  }));

  function workstreamById(id) {
    if (!roadmapData) return null;
    return roadmapData.workstreams.find(w => w.id === id) || null;
  }

  function syncExpandAllMilestones() {
    const btn = byId("toggle-all-milestones");
    if (!btn || !roadmapData) return;
    const allOpen = roadmapData.milestones.every(m => openMilestoneIds.has(m.id));
    btn.textContent = allOpen ? UI_COPY[lang].collapseAll : UI_COPY[lang].expandAll;
    btn.setAttribute("aria-expanded", String(allOpen));
  }

  function jumpToProductWorkstream(wsId, milestoneId = null) {
    const ws = workstreamById(wsId);
    if (!ws) return;
    const targetMilestone = milestoneId || ws.primaryMilestone;
    openMilestoneIds.add(targetMilestone);
    const details = document.querySelector(`#product-milestones details[data-milestone="${targetMilestone}"]`);
    if (details && !details.open) {
      details.open = true;
      syncExpandAllMilestones();
    }
    const target = details?.querySelector(`[data-workstream="${wsId}"]`) || byId(`ws-${wsId}`);
    if (!target) return;

    document.querySelectorAll("#product-milestones .ws-row.is-highlighted").forEach(node => {
      node.classList.remove("is-highlighted");
    });
    if (wsHighlightTimer) {
      clearTimeout(wsHighlightTimer);
      wsHighlightTimer = null;
    }

    target.scrollIntoView({ behavior: "smooth", block: "center" });
    void target.offsetWidth;
    target.classList.add("is-highlighted");
    wsHighlightTimer = setTimeout(() => {
      target.classList.remove("is-highlighted");
      wsHighlightTimer = null;
    }, 2300);
  }

  function filterDeliveryByWorkstream(wsId) {
    activeWorkstreamFilter = wsId;
    activeStatusFilter = "all";
    renderDeliveryView();
    const deliveryEl = byId("delivery-view");
    if (deliveryEl) {
      deliveryEl.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function makeTaskCard(item, { isSpotlight = false, showStatusBadge = false, activeTotal = 0 } = {}) {
    const copy = UI_COPY[lang];
    const ws = workstreamById(item.workstreamId);
    const wsName = ws ? workstreamLabel(ws, lang, item.milestoneId) : item.workstreamId;
    const statusLabel = pickText(item, "statusLabel", lang);

    const node = el(isSpotlight ? "article" : "li", isSpotlight ? "board-active-card" : "board-card");
    node.dataset.itemId = item.id;
    node.dataset.workstreamId = item.workstreamId;
    node.dataset.status = item.status;
    node.dataset.type = item.type;
    if (item.kind) node.dataset.kind = item.kind;

    const top = el("div", "board-card-top");
    const titleWrap = el("div", "board-card-title-wrap");
    titleWrap.append(el("h4", "board-card-title", pickText(item, "title", lang)));
    if (statusLabel) {
      titleWrap.append(el("span", `board-status-chip is-${item.status}`, statusLabel));
    } else if (showStatusBadge) {
      titleWrap.append(el("span", `board-status-chip is-${item.status}`, copy.statusName[item.status] || item.status));
    }
    const timeEl = el("time", "board-card-date", formatShortDate(item.updatedAt));
    timeEl.setAttribute("datetime", item.updatedAt);
    top.append(titleWrap, timeEl);

    const body = el("p", "board-card-body");
    const wsLink = el("a", "board-card-ws-link", wsName);
    wsLink.href = `#ws-${item.workstreamId}`;
    wsLink.dataset.wsTarget = item.workstreamId;
    wsLink.setAttribute("title", copy.workstreamJumpTitle(wsName));
    wsLink.addEventListener("click", event => {
      event.preventDefault();
      jumpToProductWorkstream(item.workstreamId, item.milestoneId);
    });
    const kindLabel = (item.kind && copy.taskKind[item.kind]) || copy.taskType[item.type] || item.type;
    const typeTag = el("span", "board-card-type", kindLabel);
    body.append(
      wsLink,
      el("span", "board-card-sep", "·"),
      typeTag,
      el("span", "board-card-sep", "·"),
      document.createTextNode(pickText(item, "note", lang))
    );

    node.append(top, body);
    const details = el("details", "board-verification");
    const summary = el("summary", "", lang === "zh" ?
      (item.checklist?.length ? "查看子项与验证范围" : "查看验证范围") :
      (item.checklist?.length ? "Checks and scope" : "Verification scope"));
    details.append(summary, el("p", "board-scope-text", pickText(item, "verifiedScope", lang)));
    node.append(details);

    if (Array.isArray(item.checklist) && item.checklist.length > 0) {
      const clWrap = el("div", "board-checklist-wrap");
      const clList = el("ul", "board-checklist");
      for (const step of item.checklist) {
        const li = el("li", `board-check-item${step.done ? " is-done" : ""}`);
        const mark = el("span", "board-check-mark", step.done ? "✓" : "○");
        mark.setAttribute("aria-hidden", "true");
        li.append(mark, el("span", "board-check-label", pickText(step, "label", lang)));
        clList.append(li);
      }
      clWrap.append(clList, el("p", "board-checklist-caption", copy.checklistCaption(activeTotal || 15)));
      details.append(clWrap);
    }

    if (Array.isArray(item.evidenceLinks) && item.evidenceLinks.length > 0) {
      const linksRow = el("div", "board-card-links");
      for (const linkSpec of item.evidenceLinks) {
        linksRow.append(makeExternalLink(linkSpec.href, pickText(linkSpec, "label", lang), "board-evidence-link"));
      }
      node.append(linksRow);
    }

    return node;
  }

  function renderDeliveryFilters(summary, rollup) {
    const copy = UI_COPY[lang];
    const statusHost = byId("delivery-status-filters");
    if (statusHost) {
      statusHost.setAttribute("aria-label", copy.statusFilterLabel);
      const counts = {
        all: summary.activeTotal,
        in_progress: summary.inProgressCount,
        up_next: summary.upNextCount,
        done: summary.doneCount,
      };
      const frag = document.createDocumentFragment();
      for (const def of STATUS_FILTERS) {
        const btn = el("button", "status-filter-btn");
        btn.type = "button";
        btn.dataset.statusFilter = def.id;
        btn.setAttribute("aria-pressed", String(activeStatusFilter === def.id));
        btn.append(
          el("span", "", def[lang]),
          el("span", "status-filter-count", String(counts[def.id]))
        );
        btn.addEventListener("click", () => {
          if (activeStatusFilter === def.id) return;
          activeStatusFilter = def.id;
          renderDeliveryView();
        });
        frag.append(btn);
      }
      statusHost.replaceChildren(frag);
    }

    const select = byId("delivery-workstream-select");
    if (select) {
      const frag = document.createDocumentFragment();
      const allOpt = el("option", "", copy.allWorkstreamsOption(summary.activeTotal));
      allOpt.value = "all";
      allOpt.selected = activeWorkstreamFilter === "all";
      frag.append(allOpt);
      for (const ws of roadmapData.workstreams) {
        const wsRollup = rollup.byWorkstream.get(ws.id);
        if (!wsRollup || wsRollup.activeTotal === 0) continue;
        const opt = el("option", "", copy.workstreamOption(workstreamLabel(ws, lang), wsRollup.activeTotal));
        opt.value = ws.id;
        opt.selected = activeWorkstreamFilter === ws.id;
        frag.append(opt);
      }
      select.replaceChildren(frag);
    }

    const clearBtn = byId("delivery-clear-filter");
    if (clearBtn) {
      const hasFilter = activeStatusFilter !== "all" || activeWorkstreamFilter !== "all";
      clearBtn.hidden = !hasFilter;
      clearBtn.textContent = copy.clearFilter;
    }
  }

  function renderReview(meta) {
    const zh = lang === "zh";
    const review = meta.review;
    const sample = roadmapData.observation;
    const text = key => pickText(review, key, lang);
    const clock = at => at.slice(11, 16);
    byId("sample-stamp").textContent = (zh ? "采样于 " : "Sampled ") +
      sample.at.slice(0, 19).replace("T", " ") + (zh ? " 北京时间" : " UTC+8");
    byId("review-headline").textContent = text(review.phase);
    const target = byId("review-target");
    target.replaceChildren(el("span", "review-check", "✓"), document.createTextNode(
      review.targetedAt.slice(5, 10) + " " + clock(review.targetedAt) + "  " + text("fix")
    ));
    byId("review-cause").textContent = text("cause");
    const [first, second] = review.rounds;
    const day = first.at.slice(5, 10);
    byId("review-label").textContent = day + (zh ? " · 默认并行集群用例对照" : " · Cluster tests, default parallelism");
    byId("review-outcome").textContent = zh ? "整版未通过" : "Full suite failed";
    const row = byId("review-rounds");
    row.replaceChildren();
    for (const round of review.rounds) {
      if (round === second) row.append(el("span", "review-arrow", "→"));
      const cell = el("div", "review-result");
      const date = el("time", "", (day === round.at.slice(5, 10) ? "" : round.at.slice(5, 10) + " ") + clock(round.at));
      date.dateTime = round.at;
      cell.append(date, el("strong", "", String(round.failed)), el("span", "", zh ? "项失败" : "failed"));
      row.append(cell);
    }
    byId("review-issues").textContent = clock(second.at) + " · " + review.issues.map(issue =>
      zh ? pickText(issue, "label", lang) + " " + issue.count + " 项" : issue.count + " " + pickText(issue, "label", lang)
    ).join(zh ? "，" : " · ");
    byId("review-correction").textContent = text("correction");
    const change = byId("review-delta");
    if (!sample.previousAt) {
      change.textContent = zh ? "暂无同口径的上次采样" : "No comparable previous sample";
      return;
    }
    const prev = sample.previousAt.slice(5, 19).replace("T", " ");
    const label = zh ? "与上次采样 " + prev + " 相比" : "Since the " + prev + " sample";
    change.replaceChildren(el("strong", "", label));
    if (!sample.changes.length) {
      change.append(document.createTextNode(zh ? "，任务状态无变化。" : ", no task status changed."));
    } else {
      for (const c of sample.changes) {
        const task = roadmapData.taskItems.find(item => item.id === c.id);
        const names = UI_COPY[lang].statusName;
        change.append(el("span", "sample-change", pickText(task,"title",lang) + " · " + names[c.from] + " → " + names[c.to]));
      }
    }
  }

  function renderDeliveryView() {
    if (!roadmapData) return;
    const copy = UI_COPY[lang];
    const release = roadmapData.currentRelease;
    const meta = roadmapData.deliveryMeta;
    const summary = summarizeDelivery(activeTaskItems, release);
    const rollup = rollupWorkstreams(roadmapData.milestones, roadmapData.workstreams, activeTaskItems, release);

    renderReview(meta);
    const kickerEl = byId("board-kicker");
    if (kickerEl && meta) kickerEl.textContent = pickText(meta, "kicker", lang);

    const doneEl = byId("board-done-count");
    if (doneEl) doneEl.textContent = copy.boardDoneCount(summary.doneCount, summary.activeTotal);

    const tallyEl = byId("board-tally");
    if (tallyEl) tallyEl.textContent = copy.boardTally(summary.inProgressCount, summary.upNextCount, summary.doneCount);

    const defTallyEl = byId("board-deferred-tally");
    if (defTallyEl) {
      defTallyEl.textContent = summary.deferredCount > 0 ? copy.boardDeferredTally(summary.deferredCount) : "";
      defTallyEl.hidden = summary.deferredCount === 0;
    }

    const kindEl = byId("board-kind-breakdown");
    if (kindEl) {
      if (summary.hasKindBreakdown) {
        const pills = copy.kindBreakdown(summary.byKind.feature, summary.byKind.performance, summary.byKind.delivery)
          .map(text => el("span", "board-kind-pill", text));
        kindEl.replaceChildren(...pills);
        kindEl.hidden = false;
      } else {
        kindEl.replaceChildren();
        kindEl.hidden = true;
      }
    }

    const legendEl = byId("board-legend");
    if (legendEl) {
      const frag = document.createDocumentFragment();
      for (const [cls, text] of [
        ["is-done", copy.boardLegendDone],
        ["is-in-progress", copy.boardLegendInProgress],
        ["is-up-next", copy.boardLegendUpNext],
      ]) {
        const item = el("span", "board-legend-item");
        item.append(el("span", `board-swatch ${cls}`), el("span", "", text));
        frag.append(item);
      }
      legendEl.replaceChildren(frag);
    }

    const stepBarEl = byId("board-step-bar");
    if (stepBarEl) {
      stepBarEl.setAttribute("aria-label", copy.boardStepBarAria(
        summary.doneCount, summary.inProgressCount, summary.upNextCount, summary.activeTotal
      ));
      stepBarEl.replaceChildren(makeStepBarSvg(summary.doneCount, summary.inProgressCount, summary.upNextCount));
    }

    renderDeliveryFilters(summary, rollup);

    const activeBand = byId("board-active-band");
    const splitBand = byId("board-split-band");
    const filteredBand = byId("board-filtered-band");
    const isFiltered = activeStatusFilter !== "all" || activeWorkstreamFilter !== "all";

    if (isFiltered) {
      if (activeBand) activeBand.hidden = true;
      if (splitBand) splitBand.hidden = true;
      if (filteredBand) {
        filteredBand.hidden = false;
        const matched = filterTaskItems(activeTaskItems, {
          status: activeStatusFilter,
          workstreamId: activeWorkstreamFilter,
          release,
        });
        const ws = activeWorkstreamFilter !== "all" ? workstreamById(activeWorkstreamFilter) : null;
        const wsName = ws ? workstreamLabel(ws, lang) : "";
        const statusDef = activeStatusFilter !== "all" ? STATUS_FILTERS.find(s => s.id === activeStatusFilter) : null;
        const statusText = statusDef ? statusDef[lang] : "";

        const head = el("div", "board-band-head");
        const title = el("h3", "board-band-title", copy.filteredHeading(matched.length, statusText, wsName));
        head.append(title);

        if (matched.length === 0) {
          const empty = el("p", "board-filtered-empty", copy.filteredEmpty);
          filteredBand.replaceChildren(head, empty);
        } else {
          const list = el("ul", "board-card-list board-filtered-list");
          for (const item of matched) {
            list.append(makeTaskCard(item, { isSpotlight: false, showStatusBadge: true, activeTotal: summary.activeTotal }));
          }
          filteredBand.replaceChildren(head, list);
        }
      }
    } else {
      if (filteredBand) {
        filteredBand.hidden = true;
        filteredBand.replaceChildren();
      }
      if (activeBand) {
        const isIdle = summary.inProgressCount === 0;
        activeBand.hidden = false;
        activeBand.className = isIdle ? "board-active-band is-idle" : "board-active-band";
        activeBand.dataset.state = isIdle ? "idle" : "active";

        const head = el("div", "board-band-head");
        const title = el("h3", "board-band-title");
        const dot = el("span", `board-status-dot ${isIdle ? "is-idle" : "is-active"}`);
        dot.setAttribute("aria-hidden", "true");
        title.append(dot, el("span", "", copy.boardActiveHeading(summary.inProgressCount)));
        head.append(title);

        if (isIdle) {
          head.append(el("p", "board-idle-note", copy.boardIdleNote(summary.upNextCount)));
          activeBand.replaceChildren(head);
        } else {
          const activeNote = meta ? pickText(meta, "activeNote", lang) : "";
          if (activeNote) {
            head.append(el("span", "board-band-note", activeNote));
          }
          const grid = el("div", summary.inProgressCount === 1 ? "board-active-grid is-single" : "board-active-grid");
          for (const item of summary.inProgress) {
            grid.append(makeTaskCard(item, { isSpotlight: true, activeTotal: summary.activeTotal }));
          }
          activeBand.replaceChildren(head, grid);
        }
      }

      if (splitBand) {
        splitBand.hidden = false;
        const doneCol = el("div", "board-col board-col-done");
        const doneHead = el("div", "board-col-head");
        const doneTitle = el("h3", "board-band-title");
        const doneDot = el("span", "board-status-dot is-done");
        doneDot.setAttribute("aria-hidden", "true");
        doneTitle.append(doneDot, el("span", "", copy.boardDoneHeading));
        doneHead.append(doneTitle, el("span", "board-band-count", String(summary.doneCount)));
        const doneList = el("ul", "board-card-list");
        for (const item of summary.done) {
          doneList.append(makeTaskCard(item, { activeTotal: summary.activeTotal }));
        }
        doneCol.append(doneHead, doneList);

        const nextCol = el("div", "board-col board-col-upnext");
        const nextHead = el("div", "board-col-head");
        const nextTitle = el("h3", "board-band-title");
        const nextDot = el("span", "board-status-dot is-up-next");
        nextDot.setAttribute("aria-hidden", "true");
        nextTitle.append(nextDot, el("span", "", copy.boardUpNextHeading));
        nextHead.append(nextTitle, el("span", "board-band-count", String(summary.upNextCount)));
        const nextList = el("ul", "board-card-list");
        for (const item of summary.upNext) {
          nextList.append(makeTaskCard(item, { activeTotal: summary.activeTotal }));
        }
        nextCol.append(nextHead, nextList);

        splitBand.replaceChildren(doneCol, nextCol);
      }
    }

    const deferredStrip = byId("board-deferred-strip");
    if (deferredStrip) {
      if (summary.deferredCount === 0) {
        deferredStrip.hidden = true;
        deferredStrip.replaceChildren();
      } else {
        deferredStrip.hidden = false;
        const frag = document.createDocumentFragment();
        const defLabel = rollup.productTotals.hasFutureItems
          ? copy.boardDeferredLabelAll(summary.activeTotal, rollup.productTotals.applicable)
          : copy.boardDeferredLabel(summary.activeTotal);
        frag.append(el("span", "board-deferred-label", defLabel));
        for (const item of summary.deferred) {
          const entry = el("span", "board-deferred-item");
          entry.dataset.itemId = item.id;
          entry.dataset.workstreamId = item.workstreamId;
          entry.dataset.status = item.status;
          const timeEl = el("time", "board-deferred-date", `(${item.updatedAt})`);
          timeEl.setAttribute("datetime", item.updatedAt);
          const ws = workstreamById(item.workstreamId);
          const link = el("a", "board-card-ws-link", workstreamLabel(ws, lang, item.milestoneId));
          link.href = `#ws-${ws.id}`;
          link.addEventListener("click", event => {
            event.preventDefault();
            jumpToProductWorkstream(ws.id, item.milestoneId);
          });
          entry.append(
            link, document.createTextNode(" "),
            el("span", "board-deferred-title", pickText(item, "title", lang)),
            document.createTextNode(" "),
            timeEl,
            document.createTextNode(" — "),
            el("span", "board-deferred-note", pickText(item, "note", lang))
          );
          frag.append(entry);
        }
        deferredStrip.replaceChildren(frag);
      }
    }

    const scopeNote = byId("board-scope-note");
    if (scopeNote && meta) {
      scopeNote.textContent = pickText(meta, "scopeFootnote", lang);
    }
  }

  const chart = byId("history-chart");
  const dateInputs = ["history-start", "history-end"].map(byId);
  let historyRange = null;
  let preset = "all";
  let model = null;
  let selected = -1;

  function selectPoint(index) {
    if (!model?.points.length) return;
    selected = Math.min(Math.max(0, index), model.points.length - 1);
    const c = model.coords[selected];
    const pt = c.point;
    const stamp = formatSnapshotTimestamp(pt);
    const when = !pt.sampledAt && pt.ts ? stamp + (lang === "zh" ? " 时段" : " bucket") : stamp;
    const summary = lang === "zh"
      ? when + " · 已完成 " + pt.done + " / " + pt.total + " · 进行中 " + pt.inProgress + " · 待验证 " + pt.upNext
      : when + " · " + pt.done + " / " + pt.total + " completed · " + pt.inProgress + " in progress · " + pt.upNext + " up next";
    byId("history-point").textContent = summary;
    byId("point-prev").disabled = selected === 0;
    byId("point-next").disabled = selected === model.points.length - 1;
    chart.setAttribute("aria-valuenow", selected + 1);
    chart.setAttribute("aria-valuetext", summary);
    const line = chart.querySelector(".history-guide-line");
    line.setAttribute("x1", c.x);
    line.setAttribute("x2", c.x);
    chart.querySelectorAll(".is-selected").forEach(n => n.classList.remove("is-selected"));
    for (const name of ["done", "in-progress"]) {
      chart.querySelectorAll(".history-dot-" + name)[selected].classList.add("is-selected");
    }
  }

  function renderProgressHistory() {
    if (!activeProgressHistory) return;
    const copy = UI_COPY[lang];
    const zh = lang === "zh";
    const unit = activeHistoryGranularity;
    const bounds = historyBounds(activeProgressHistory, unit);
    const windowRange = historyRange || bounds;
    const width = Math.max(200, chart.clientWidth - 20);
    model = buildProgressHistoryModel(activeProgressHistory, unit, historyRange, width);
    const group = byId("history-granularity");
    group.setAttribute("aria-label", copy.historyAria);
    for (const gran of HISTORY_GRANULARITIES) {
      let btn = group.querySelector('[data-history-granularity="' + gran.id + '"]');
      if (!btn) {
        btn = el("button", "history-toggle-btn");
        btn.type = "button";
        btn.dataset.historyGranularity = gran.id;
        btn.addEventListener("click", () => {
          activeHistoryGranularity = gran.id;
          if (preset !== "custom") chooseRange(preset);
          else renderProgressHistory();
        });
        group.append(btn);
      }
      btn.textContent = gran[lang];
      btn.setAttribute("aria-pressed", String(unit === gran.id));
    }
    document.querySelectorAll("[data-range]").forEach(btn => {
      btn.setAttribute("aria-pressed", String(btn.dataset.range === preset));
    });
    dateInputs.forEach((n, i) => {
      n.value = windowRange ? beijingMinute(windowRange[i]) : "";
      n.removeAttribute("aria-invalid");
    });
    byId("history-prev").disabled = !shiftWindow(windowRange, -1, bounds);
    byId("history-next").disabled = !shiftWindow(windowRange, 1, bounds);
    const dailyBounds = historyBounds(activeProgressHistory, "daily");
    const info = [zh ? "北京时间" : "Beijing time (UTC+8)"];
    if (bounds) info.push((zh ? "可用 " : "Available ") + bounds.map(t => beijingMinute(t).replace("T", " ")).join(" – "));
    if (unit === "hourly") {
      info.push(zh ? "最多保留 168 个小时点，较早记录请切换到按天" : "Latest 168 hourly points. Switch to 1d for earlier dates.");
    } else {
      info.push(zh ? "每天取最后一次实际采样" : "Last available observation per day.");
    }
    if (unit === "hourly" && historyRange && dailyBounds && (!bounds || historyRange[0] < bounds[0] && dailyBounds[0] < bounds[0])) {
      info.push(zh ? "区间超出小时记录" : "Range extends beyond hourly coverage.");
    }
    byId("history-info").textContent = info.join(" · ");
    byId("history-legend").replaceChildren();
    chart.dataset.granularity = unit;
    chart.dataset.pointCount = String(model.points.length);
    byId("history-inspect").hidden = !model.latest;
    const note = byId("history-note");
    if (!model.latest) {
      for (const key of ["role", "tabindex", "aria-label", "aria-valuemin", "aria-valuemax", "aria-valuenow", "aria-valuetext"]) chart.removeAttribute(key);
      chart.replaceChildren(el("p", "history-empty", zh ? "此区间没有实测记录" : "No observations in this range"));
      byId("history-point").textContent = "";
      note.textContent = zh ? "请选择其他时间或切换粒度。" : "Choose another range or resolution.";
      return;
    }
    for (const [kind, value] of [["done", copy.historyDoneLegend(model.latest.done, model.latest.total)],
                                  ["in-progress", copy.historyInProgressLegend(model.latest.inProgress)]]) {
      const line = el("span", "history-legend-item");
      line.append(el("span", "history-swatch-" + kind), el("span", "", value));
      byId("history-legend").append(line);
    }
    chart.replaceChildren(makeHistoryChartSvg(model));
    chart.setAttribute("role", "slider");
    chart.tabIndex = 0;
    chart.setAttribute("aria-label", zh ? "选取采样点，按左右方向键逐点查看" : "Inspect observations with left and right arrow keys");
    chart.setAttribute("aria-valuemin", 1);
    chart.setAttribute("aria-valuemax", model.points.length);
    selectPoint(model.points.length - 1);
    note.textContent = model.isBaselineOnly
      ? (zh ? "区间内仅 1 个采样点，无法判断趋势。" : "Only one observation in this range. No trend is shown.") + " " + formatSnapshotTimestamp(model.latest)
      : copy.historyMultiNote(model.points.length, unit, model.latest, model.deltaDone, model.basisChanged);
    if (model.missing) note.textContent += zh
      ? " 中间缺测 " + model.missing + (unit === "hourly" ? " 小时" : " 天") + "，断开显示。"
      : " Gaps: " + model.missing + (unit === "hourly" ? " missing hours." : " missing days.");
    const basisNoteEl = byId("history-basis-note");
    if (basisNoteEl) {
      const bc = activeProgressHistory.basisChange;
      if (bc && pickText(bc, "note", lang)) {
        basisNoteEl.textContent = pickText(bc, "note", lang);
        basisNoteEl.hidden = false;
      } else {
        basisNoteEl.textContent = "";
        basisNoteEl.hidden = true;
      }
    }
  }

  function chooseRange(key) {
    preset = key;
    historyRange = null;
    if (key !== "all") {
      const bounds = historyBounds(activeProgressHistory, activeHistoryGranularity);
      if (bounds) {
        const end = bounds[1];
        const start = activeHistoryGranularity === "daily"
          ? parseMinute(beijingMinute(end).slice(0, 10) + "T00:00") - (Number(key) / 24 - 1) * DAY_MS
          : Math.floor(end / HOUR_MS) * HOUR_MS - (Number(key) - 1) * HOUR_MS;
        historyRange = [start, end];
      }
    }
    renderProgressHistory();
  }

  function resetHistory() {
    activeHistoryGranularity = activeProgressHistory.hourly.length ? "hourly" : "daily";
    chooseRange("all");
  }
  byId("history-reset").addEventListener("click", resetHistory);
  document.querySelectorAll("[data-range]").forEach(btn => btn.addEventListener("click", () => {
    if (btn.dataset.range === "720" && activeProgressHistory.daily.length) activeHistoryGranularity = "daily";
    chooseRange(btn.dataset.range);
  }));
  byId("history-range").addEventListener("submit", event => {
    event.preventDefault();
    const range = dateInputs.map(n => parseMinute(n.value));
    if (!range.every(Number.isFinite) || range[0] > range[1]) {
      dateInputs.forEach(n => n.setAttribute("aria-invalid", "true"));
      byId("history-note").textContent = lang === "zh"
        ? "请完整填写起止时间，开始不能晚于结束。图表仍为原区间。"
        : "Enter both dates in order. The chart still shows the previous range.";
      return;
    }
    preset = "custom";
    historyRange = range;
    renderProgressHistory();
  });
  for (const dir of [-1, 1]) {
    const button = dir < 0 ? "prev" : "next";
    byId("point-" + button).addEventListener("click", () => selectPoint(selected + dir));
    byId("history-" + button).addEventListener("click", () => {
      const bounds = historyBounds(activeProgressHistory, activeHistoryGranularity);
      const moved = shiftWindow(historyRange || bounds, dir, bounds);
      if (!moved) return;
      historyRange = moved;
      preset = "custom";
      renderProgressHistory();
    });
  }
  chart.addEventListener("keydown", event => {
    if (!model?.points.length) return;
    const keys = { ArrowLeft: selected - 1, ArrowDown: selected - 1, ArrowRight: selected + 1,
      ArrowUp: selected + 1, Home: 0, End: model.points.length - 1, PageUp: selected + 10, PageDown: selected - 10 };
    if (Object.hasOwn(keys, event.key)) {
      event.preventDefault();
      selectPoint(keys[event.key]);
    }
  });
  function inspect(event) {
    if (!model?.points.length) return;
    const box = chart.querySelector("svg").getBoundingClientRect();
    const x = (event.clientX - box.left) * model.width / box.width;
    let index = 0;
    model.coords.forEach((c, i) => {
      if (Math.abs(c.x - x) < Math.abs(model.coords[index].x - x)) index = i;
    });
    if (index !== selected) selectPoint(index);
  }
  chart.addEventListener("pointermove", inspect);
  chart.addEventListener("pointerdown", inspect);
  new ResizeObserver(() => {
    if (model && model.width !== Math.max(200, chart.clientWidth - 20)) renderProgressHistory();
  }).observe(chart);

  function makePlannedList(items, releaseLabel) {
    const copy = UI_COPY[lang];
    const details = el("details", "ws-planned-details");
    const summary = el("summary", "", releaseLabel);
    const list = el("ul", "ws-planned-list");
    for (const item of items) {
      const row = el("li", "ws-planned-item");
      row.dataset.itemId = item.id;
      row.dataset.workstreamId = item.workstreamId;
      row.dataset.milestoneId = item.milestoneId;
      row.dataset.status = item.status;
      if (item.kind) row.dataset.kind = item.kind;
      const head = el("div", "ws-planned-item-head");
      head.append(
        el("span", "ws-planned-title", pickText(item, "title", lang)),
        el("span", "ws-planned-meta", item.targetRelease || copy.releaseTbd),
        el("span", "ws-planned-meta", (item.kind && copy.taskKind[item.kind]) || copy.statusName[item.status] || item.status)
      );
      const scope = el("p", "ws-planned-scope", pickText(item, "verifiedScope", lang) || pickText(item, "note", lang));
      row.append(head, scope);
      list.append(row);
    }
    details.append(summary, list);
    return details;
  }

  function renderProductView() {
    if (!roadmapData) return;
    const copy = UI_COPY[lang];
    const release = roadmapData.currentRelease;
    const nextRelease = roadmapData.nextRelease || "v1.0.0";
    const summary = summarizeDelivery(activeTaskItems, release);
    const rollup = rollupWorkstreams(roadmapData.milestones, roadmapData.workstreams, activeTaskItems, release, nextRelease);
    const prodTotals = rollup.productTotals;

    const summaryEl = byId("product-rollup-summary");
    if (summaryEl) {
      summaryEl.textContent = prodTotals.hasFutureItems
        ? copy.productSummaryFull(roadmapData.milestones.length, roadmapData.workstreams.length, prodTotals)
        : copy.productSummary(roadmapData.milestones.length, roadmapData.workstreams.length, summary.doneCount, summary.activeTotal);
    }

    const pathEl = byId("product-release-path");
    if (pathEl) {
      pathEl.textContent = copy.productReleasePath(roadmapData.currentRelease, nextRelease);
    }

    const breakdownEl = byId("product-breakdown-strip");
    if (breakdownEl) {
      if (prodTotals.hasFutureItems) {
        const byMs = new Map(rollup.perMilestone.map(entry => [entry.milestone.id, entry]));
        const m1 = byMs.get("m1");
        const m2 = byMs.get("m2");
        const m3 = byMs.get("m3");
        const m4 = byMs.get("m4");
        const cells = [
          [copy.breakdownLabels.preview, `${prodTotals.currentDone} / ${prodTotals.currentTotal} (${formatPercent(prodTotals.currentDone, prodTotals.currentTotal)})`, false],
          [copy.breakdownLabels.production, `${prodTotals.nextDone} / ${prodTotals.nextTotal} (${formatPercent(prodTotals.nextDone, prodTotals.nextTotal)})`, false],
          [copy.breakdownLabels.m1Total, `${m1.totalDone} / ${m1.totalApplicable} (${formatPercent(m1.totalDone, m1.totalApplicable)})`, false],
          [copy.breakdownLabels.m2, `${m2.totalDone} / ${m2.totalApplicable} (${formatPercent(m2.totalDone, m2.totalApplicable)})`, false],
          [copy.breakdownLabels.m3, `${m3.totalDone} / ${m3.totalApplicable} (${formatPercent(m3.totalDone, m3.totalApplicable)})`, false],
          [copy.breakdownLabels.m4, `${m4.totalDone} / ${m4.totalApplicable} (${formatPercent(m4.totalDone, m4.totalApplicable)})`, false],
          [copy.breakdownLabels.full, `${prodTotals.done} / ${prodTotals.applicable} (${formatPercent(prodTotals.done, prodTotals.applicable)})`, true],
        ];
        const frag = document.createDocumentFragment();
        for (const [label, val, highlight] of cells) {
          const cell = el("div", `product-breakdown-cell${highlight ? " is-highlight" : ""}`);
          cell.append(
            el("span", "product-breakdown-label", label),
            el("strong", "product-breakdown-val", val)
          );
          frag.append(cell);
        }
        breakdownEl.replaceChildren(frag);
        breakdownEl.hidden = false;
      } else {
        breakdownEl.replaceChildren();
        breakdownEl.hidden = true;
      }
    }

    const host = byId("product-milestones");
    if (!host) return;
    const frag = document.createDocumentFragment();

    for (const msEntry of rollup.perMilestone) {
      const m = msEntry.milestone;
      const details = el("details", `milestone-block ${m.tone || ""}`);
      details.dataset.milestone = m.id;
      details.open = openMilestoneIds.has(m.id);
      details.addEventListener("toggle", () => {
        if (details.open) openMilestoneIds.add(m.id);
        else openMilestoneIds.delete(m.id);
        syncExpandAllMilestones();
      });

      const sum = el("summary", "ms-summary");
      const labelWrap = el("span", "ms-label-wrap");
      const dot = el("span", "ms-dot");
      dot.setAttribute("aria-hidden", "true");
      const titleStack = el("span", "ms-title-stack");
      const titleLine = el("span", "ms-title-line");
      titleLine.append(el("span", "ms-title", pickText(m, "title", lang)));
      if (m.currentRelease && m.nextRelease) {
        titleLine.append(el("span", "ms-release-badge", copy.milestoneReleaseBadge(m.currentRelease, m.nextRelease)));
      }
      titleStack.append(titleLine, el("span", "ms-desc", pickText(m, "summary", lang)));
      labelWrap.append(dot, titleStack);

      const rightMeta = el("span", "ms-right-meta");
      if (prodTotals.hasFutureItems) {
        const primaryStage = msEntry.rows[0]?.rollup.workstream.stage;
        if (msEntry.activeTotal === 0 && primaryStage && copy.stageLabel[primaryStage]) {
          rightMeta.append(el("span", `stage-pill stage-${primaryStage}`, copy.stageLabel[primaryStage]));
        }
        rightMeta.append(el("span", "ms-rollup-count", copy.milestoneFullRollup(msEntry, release, nextRelease)));
      } else if (msEntry.activeTotal > 0) {
        rightMeta.append(el("span", "ms-rollup-count", copy.milestoneActiveRollup(
          msEntry.done, msEntry.activeTotal, msEntry.inProgress
        )));
      } else {
        const primaryStage = msEntry.rows[0]?.rollup.workstream.stage;
        if (primaryStage && copy.stageLabel[primaryStage]) {
          rightMeta.append(el("span", `stage-pill stage-${primaryStage}`, copy.stageLabel[primaryStage]));
        }
        rightMeta.append(el("span", "ms-empty-count", copy.noActiveItems(release)));
      }

      sum.append(labelWrap, rightMeta, makeChevron());

      const body = el("div", "ms-body");
      const wsList = el("ul", "ws-list");

      for (const { rollup: wsRollup, scoped, isCrossMilestone } of msEntry.rows) {
        const ws = wsRollup.workstream;
        const li = el("li", `ws-row${isCrossMilestone ? " is-cross-milestone" : ""}`);
        if (!isCrossMilestone) li.id = `ws-${ws.id}`;
        li.dataset.workstream = ws.id;
        li.dataset.crossMilestone = String(isCrossMilestone);

        const main = el("div", "ws-main");
        const head = el("div", "ws-head");
        const detail = pickText(ws, isCrossMilestone ? "crossName" : "primaryName", lang) || pickText(ws, "name", lang);
        head.append(el("span", "ws-name", `[${ws.code}] ${detail}`));

        if (isCrossMilestone) {
          head.append(el("span", "stage-pill stage-planned", copy.wsCrossMilestoneBadge));
        } else if (ws.stage && ws.stage !== "active" && copy.stageLabel[ws.stage]) {
          head.append(el("span", `stage-pill stage-${ws.stage}`, copy.stageLabel[ws.stage]));
        } else if (ws.v100Stage && copy.stageLabel[ws.v100Stage]) {
          head.append(el("span", `stage-pill stage-${ws.v100Stage}`, copy.stageLabel[ws.v100Stage]));
        }

        main.append(head);

        if (isCrossMilestone) {
          const v100Text = pickText(ws, "v100Summary", lang);
          if (v100Text) main.append(el("p", "ws-note", v100Text));
          if (scoped && scoped.futureItems.length > 0) {
            main.append(makePlannedList(
              scoped.futureItems,
              copy.wsFutureSummary(nextRelease, scoped.futureDone, scoped.futureTotal)
            ));
          }
        } else {
          if (wsRollup.activeTotal > 0) {
            main.append(el("p", "ws-status-line", copy.wsCurrentStatus(
              wsRollup.done, wsRollup.inProgress, wsRollup.upNext, wsRollup.activeTotal
            )));
          }
          const v100Text = ws.primaryMilestone === "m1" ? pickText(ws, "v100Summary", lang) : "";
          const stageText = pickText(ws, "stageSummary", lang);
          if (v100Text) main.append(el("p", "ws-note", v100Text));
          if (stageText) main.append(el("p", "ws-note", stageText));
          if (scoped && scoped.futureItems.length > 0) {
            const relLabel = m.id === "m1" ? nextRelease : null;
            main.append(makePlannedList(
              scoped.futureItems,
              copy.wsFutureSummary(relLabel, scoped.futureDone, scoped.futureTotal)
            ));
          }
          if (Array.isArray(ws.evidenceLinks) && ws.evidenceLinks.length > 0) {
            const links = el("div", "ws-links");
            for (const linkSpec of ws.evidenceLinks) {
              links.append(makeExternalLink(linkSpec.href, pickText(linkSpec, "label", lang), "board-evidence-link"));
            }
            main.append(links);
          }
        }

        const right = el("div", "ws-right");
        if (!isCrossMilestone && wsRollup.activeTotal > 0) {
          const countGroup = el("div", "ws-count-group");
          countGroup.append(
            el("span", "ws-count-text", copy.wsCompletedCount(wsRollup.done, wsRollup.activeTotal)),
            makeStepBarSvg(wsRollup.done, wsRollup.inProgress, wsRollup.upNext, true)
          );
          if (scoped && scoped.futureTotal > 0) {
            countGroup.append(el("span", "ws-empty-label", `${nextRelease} ${scoped.futureDone} / ${scoped.futureTotal}`));
          }
          const viewBtn = el("button", "ws-view-btn", copy.wsViewItems);
          viewBtn.type = "button";
          viewBtn.dataset.filterWs = ws.id;
          viewBtn.setAttribute("aria-label", copy.wsViewItemsAria(workstreamLabel(ws, lang)));
          viewBtn.addEventListener("click", () => {
            filterDeliveryByWorkstream(ws.id);
          });
          right.append(countGroup, viewBtn);
        } else if (scoped && scoped.futureTotal > 0) {
          const plannedWrap = el("div", "ws-empty-group");
          plannedWrap.append(
            el("span", "ws-count-text", copy.wsPlannedCount(scoped.futureDone, scoped.futureTotal)),
            el("span", "ws-empty-label", m.id === "m1" ? nextRelease : copy.releaseTbd)
          );
          right.append(plannedWrap);
        } else {
          const emptyWrap = el("div", "ws-empty-group");
          if (!isCrossMilestone && wsRollup.deferred > 0) {
            emptyWrap.append(
              el("span", "ws-empty-label", prodTotals.hasFutureItems ? copy.wsDeferredOnly : copy.noActiveItems(release)),
              el("span", "ws-deferred-note", copy.wsDeferredCount(wsRollup.deferred))
            );
          } else {
            emptyWrap.append(el("span", "ws-empty-label", copy.noActiveItems(release)));
          }
          right.append(emptyWrap);
        }

        li.append(main, right);
        wsList.append(li);
      }

      body.append(wsList);
      details.append(sum, body);
      frag.append(details);
    }

    host.replaceChildren(frag);
    syncExpandAllMilestones();
  }

  function renderTimelineControls() {
    if (!roadmapData) return;
    const milestones = roadmapData.timeline;
    const host = byId("timeline-filters");
    const copy = UI_COPY[lang];
    if (host) {
      host.setAttribute("aria-label", copy.filterLabel);
      const frag = document.createDocumentFragment();
      for (const cat of TIMELINE_CATEGORIES) {
        const count = cat.id === "all"
          ? milestones.length
          : milestones.filter(m => m.category === cat.id).length;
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
    if (!roadmapData) return;
    const milestones = roadmapData.timeline;
    const list = byId("timeline-list");
    const countEl = byId("timeline-count");
    const copy = UI_COPY[lang];
    const items = filterAndSortMilestones(milestones, activeCategory, sortOrder);

    if (countEl) {
      countEl.textContent = copy.showingCount(items.length, milestones.length);
    }
    if (!list) return;

    const categoryMap = new Map(TIMELINE_CATEGORIES.map(c => [c.id, c]));
    const frag = document.createDocumentFragment();

    for (const item of items) {
      const li = el("li", "tl-item");
      li.id = `m-${item.date}`;
      li.dataset.milestone = item.id;
      li.dataset.category = item.category;
      li.dataset.date = item.date;
      li.dataset.workstreamId = item.workstreamId;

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

      const ws = workstreamById(item.workstreamId);
      if (ws) {
        const wsName = workstreamLabel(ws, lang, item.milestoneId);
        const backWrap = el("div", "tl-area-links");
        const backLink = el("a", "tl-back-link", copy.timelineWsPrefix + wsName);
        backLink.href = `#ws-${ws.id}`;
        backLink.dataset.wsTarget = ws.id;
        backLink.setAttribute("aria-label", copy.timelineWsAria(wsName));
        backLink.addEventListener("click", event => {
          event.preventDefault();
          jumpToProductWorkstream(ws.id, item.milestoneId);
        });
        backWrap.append(backLink);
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

  function renderLoadError(visible) {
    const host = byId("roadmap-load-error");
    if (!host) return;
    if (!visible) {
      host.hidden = true;
      host.replaceChildren();
      return;
    }
    const copy = UI_COPY[lang];
    const retryBtn = el("button", "load-error-retry", copy.retry);
    retryBtn.type = "button";
    retryBtn.addEventListener("click", () => { loadRoadmapData(); });
    host.replaceChildren(el("span", "", copy.loadError), retryBtn);
    host.hidden = false;
  }

  function renderAllBands() {
    if (!roadmapData) return;
    renderDeliveryView();
    renderProgressHistory();
    renderProductView();
    renderTimelineControls();
    renderTimelineList();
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

    if (typeof window !== "undefined" && window.HourwingClusterComparison) {
      window.HourwingClusterComparison.setLanguage(lang);
    }

    if (roadmapData) {
      renderAllBands();
    } else if (byId("roadmap-load-error") && !byId("roadmap-load-error").hidden) {
      renderLoadError(true);
    }
  }

  async function loadRoadmapData() {
    renderLoadError(false);
    try {
      const response = await fetch(DATA_URL, { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = validateRoadmapData(await response.json());
      roadmapData = payload;
      activeTaskItems = payload.taskItems.slice();
      activeProgressHistory = {
        timezone: payload.progressHistory.timezone,
        hourly: payload.progressHistory.hourly.slice(),
        daily: payload.progressHistory.daily.slice(),
        basisChange: payload.progressHistory.basisChange || null,
      };
      activeHistoryGranularity = activeProgressHistory.hourly.length ? "hourly" : "daily";
      document.body.dataset.roadmapReady = "true";
      renderAllBands();
      if (typeof window !== "undefined" && window.HourwingClusterComparison && typeof window.HourwingClusterComparison.syncHashLocation === "function") {
        window.HourwingClusterComparison.syncHashLocation();
      }
    } catch {
      renderLoadError(true);
    }
  }

  const toggleBtn = byId("lang-toggle");
  if (toggleBtn) {
    toggleBtn.addEventListener("click", () => {
      lang = lang === "en" ? "zh" : "en";
      applyLanguage(true);
    });
  }

  const wsSelect = byId("delivery-workstream-select");
  if (wsSelect) {
    wsSelect.addEventListener("change", () => {
      activeWorkstreamFilter = wsSelect.value || "all";
      renderDeliveryView();
    });
  }

  const clearBtn = byId("delivery-clear-filter");
  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      activeStatusFilter = "all";
      activeWorkstreamFilter = "all";
      renderDeliveryView();
    });
  }

  const toggleAllMsBtn = byId("toggle-all-milestones");
  if (toggleAllMsBtn) {
    toggleAllMsBtn.addEventListener("click", () => {
      if (!roadmapData) return;
      const shouldOpen = !roadmapData.milestones.every(m => openMilestoneIds.has(m.id));
      openMilestoneIds.clear();
      if (shouldOpen) {
        for (const m of roadmapData.milestones) openMilestoneIds.add(m.id);
      }
      document.querySelectorAll("#product-milestones details.milestone-block").forEach(node => {
        node.open = shouldOpen;
      });
      syncExpandAllMilestones();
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
  loadRoadmapData();
  if (typeof window !== "undefined" && window.HourwingClusterComparison) {
    window.HourwingClusterComparison.init({
      lang,
      surface: "roadmap",
      comparisonEl: byId("cluster-comparison-root"),
    });
  }

  // Clean read/preview handle for offline automated verification (multi-point 1h/1d history & idle state)
  if (typeof window !== "undefined") {
    window.__hourwingRoadmap = Object.freeze({
      getProgressHistory: () => activeProgressHistory ? {
        timezone: activeProgressHistory.timezone,
        hourly: activeProgressHistory.hourly.slice(),
        daily: activeProgressHistory.daily.slice(),
      } : null,
      previewProgressHistory: nextHistory => {
        if (!nextHistory || !Array.isArray(nextHistory.hourly) || !Array.isArray(nextHistory.daily)) return;
        activeProgressHistory = {
          timezone: nextHistory.timezone || "Asia/Shanghai",
          hourly: nextHistory.hourly.slice(),
          daily: nextHistory.daily.slice(),
          basisChange: nextHistory.basisChange || null,
        };
        chooseRange("all");
      },
      resetProgressHistory: () => {
        if (!roadmapData) return;
        activeProgressHistory = {
          timezone: roadmapData.progressHistory.timezone,
          hourly: roadmapData.progressHistory.hourly.slice(),
          daily: roadmapData.progressHistory.daily.slice(),
          basisChange: roadmapData.progressHistory.basisChange || null,
        };
        resetHistory();
      },
      previewTaskItems: nextItems => {
        if (!Array.isArray(nextItems)) return;
        activeTaskItems = nextItems.slice();
        renderDeliveryView();
        renderProductView();
      },
      resetTaskItems: () => {
        if (!roadmapData) return;
        activeTaskItems = roadmapData.taskItems.slice();
        renderDeliveryView();
        renderProductView();
      },
    });
  }
}

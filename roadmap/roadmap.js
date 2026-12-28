"use strict";

/**
 * Hourwing Product Progress & Evolution Roadmap (pure static projection renderer).
 *
 * Maintenance guide:
 * - All live public projection data lives in ./data.json (milestoneBoard,
 *   progressHistory, maturity, timeline).
 * - Strict CSP: never use inline styles or innerHTML; render via DOM & SVG helpers only.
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

const TIMELINE_CATEGORIES = [
  { id: "all", en: "All", zh: "全部" },
  { id: "durability", en: "Durability & Recovery", zh: "持久与恢复" },
  { id: "scale", en: "Scale & Memory", zh: "扩容与内存" },
  { id: "promql", en: "PromQL & Alerts", zh: "查询与告警" },
  { id: "governance", en: "Governance & Core", zh: "治理与源码" },
];

const HISTORY_GRANULARITIES = [
  { id: "daily", en: "1d", zh: "按天 (1d)" },
  { id: "hourly", en: "1h", zh: "按小时 (1h)" },
];

const UI_COPY = {
  en: {
    pageTitle: "Hourwing · Product Progress & Roadmap",
    navLabel: "Navigation",
    rubricLabel: "Scoring rubric",
    dashFilterLabel: "Filter product areas",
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
      `${done} of ${total} active milestone cards completed, ${inProgress} in progress, ${upNext} up next`,
    boardActiveHeading: count => `Active Now · ${count} in progress`,
    boardIdleNote: upNext => upNext > 0
      ? `No verification runs are currently active; ${upNext} items are queued in Up Next.`
      : "No verification runs are currently active.",
    boardDoneHeading: "Completed",
    boardUpNextHeading: "Up Next",
    boardDeferredLabel: total => `Deferred (excluded from ${total}-item denominator):`,
    historyAria: "History granularity",
    historyMilestoneLegend: (done, total) => `Milestone ${done} / ${total}`,
    historyMaturityLegend: (score, max) => `Maturity ${score} / ${max}`,
    historyBaselineNote: ts =>
      `Baseline snapshot recorded at ${ts} (UTC+8). Hourly (1h) and daily (1d) points accumulate automatically from here.`,
    historyMultiNote: (count, gran, latest, deltaDone, deltaScore) => {
      const unit = gran === "hourly" ? "hourly (1h)" : "daily (1d)";
      const dStr = deltaDone === 0 ? "±0" : (deltaDone > 0 ? `+${deltaDone}` : String(deltaDone));
      const sStr = deltaScore === 0 ? "±0" : (deltaScore > 0 ? `+${deltaScore}` : String(deltaScore));
      return `${count} ${unit} snapshots (UTC+8) · Latest: ${latest.milestoneDone} / ${latest.milestoneTotal} completed (${dStr}), maturity ${latest.maturityScore} / ${latest.maturityMax} (${sStr}).`;
    },
    expandAll: "Expand all",
    collapseAll: "Collapse all",
    fractionSuffix: "",
    rubricPrefix: "20 equal-weight areas",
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
    dashEmptyActive: "No areas have active verification runs right now. Switch to “All” or “Active (7d)” to inspect recent updates.",
    dashFilterStatus: (filterId, shown, total) => {
      if (filterId === "active-now") {
        if (shown === 0) {
          return `Showing 0 of ${total} areas · No active checks or regressions underway right now.`;
        }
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
    loadError: "无法加载进展与路线数据（/roadmap/data.json）。",
    retry: "重试",
    boardDoneCount: (done, total) => `已完成 ${done} / ${total} 项`,
    boardTally: (inProgress, upNext, done) => `进行中 ${inProgress} · 待验证 ${upNext} · 已完成 ${done}`,
    boardDeferredTally: count => `另 ${count} 项延期不计分母`,
    boardLegendDone: "已完成",
    boardLegendInProgress: "进行中",
    boardLegendUpNext: "待验证",
    boardStepBarAria: (done, inProgress, upNext, total) =>
      `共 ${total} 项当前里程碑卡片：已完成 ${done} 项，进行中 ${inProgress} 项，待验证 ${upNext} 项`,
    boardActiveHeading: count => `此刻进行中 · ${count} 项`,
    boardIdleNote: upNext => upNext > 0
      ? `当前无正在执行的验证，${upNext} 项处于待验证队列中。`
      : "当前无正在执行的验证。",
    boardDoneHeading: "已完成",
    boardUpNextHeading: "待验证",
    boardDeferredLabel: total => `延期（不计入 ${total} 项分母）：`,
    historyAria: "历史曲线粒度",
    historyMilestoneLegend: (done, total) => `里程碑 ${done} / ${total}`,
    historyMaturityLegend: (score, max) => `全产品成熟度 ${score} / ${max}`,
    historyBaselineNote: ts =>
      `首期快照记录于 ${ts}（北京时间），后续将按小时（1h）与按天（1d）自动累积历史进展曲线。`,
    historyMultiNote: (count, gran, latest, deltaDone, deltaScore) => {
      const unit = gran === "hourly" ? "按小时（1h）" : "按天（1d）";
      const dStr = deltaDone === 0 ? "±0" : (deltaDone > 0 ? `+${deltaDone}` : String(deltaDone));
      const sStr = deltaScore === 0 ? "±0" : (deltaScore > 0 ? `+${deltaScore}` : String(deltaScore));
      return `已记录 ${count} 个${unit}快照（北京时间）· 最新：已完成 ${latest.milestoneDone} / ${latest.milestoneTotal}（${dStr}），成熟度 ${latest.maturityScore} / ${latest.maturityMax}（${sStr}）。`;
    },
    expandAll: "全部展开",
    collapseAll: "全部收起",
    fractionSuffix: " 分",
    rubricPrefix: "20 项等权",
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
    dashEmptyActive: "当前暂无正在执行的验证项。可切换至「全部」或「近 7 天工程」查看近期进展。",
    dashFilterStatus: (filterId, shown, total) => {
      if (filterId === "active-now") {
        if (shown === 0) {
          return `显示 0 / ${total} 项 · 当前暂无正在执行的复核或回归。`;
        }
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

function formatSnapshotTimestamp(point) {
  if (!point) return "2026-12-28 16:00";
  if (typeof point.ts === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(point.ts)) {
    return point.ts.slice(0, 16).replace("T", " ");
  }
  if (typeof point.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(point.date)) {
    return point.date;
  }
  return String(point.label || "");
}

function validateRoadmapData(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Roadmap data must be a JSON object");
  }
  if (payload.schemaVersion !== 1) {
    throw new Error("Unsupported roadmap data schemaVersion");
  }
  if (!payload.milestoneBoard || !Array.isArray(payload.milestoneBoard.cards)) {
    throw new Error("Missing milestoneBoard.cards");
  }
  if (!payload.progressHistory || !Array.isArray(payload.progressHistory.hourly) || !Array.isArray(payload.progressHistory.daily)) {
    throw new Error("Missing progressHistory series");
  }
  if (!payload.maturity || !payload.maturity.meta || !Array.isArray(payload.maturity.baselineSnapshots) || !Array.isArray(payload.maturity.tracks)) {
    throw new Error("Missing maturity projection");
  }
  if (!Array.isArray(payload.timeline)) {
    throw new Error("Missing timeline milestones");
  }
  return payload;
}

function summarizeMilestoneBoard(board) {
  const cards = Array.isArray(board?.cards) ? board.cards : [];
  const done = [];
  const inProgress = [];
  const upNext = [];
  const deferred = [];
  for (const card of cards) {
    if (card.status === "done") done.push(card);
    else if (card.status === "in_progress") inProgress.push(card);
    else if (card.status === "up_next") upNext.push(card);
    else if (card.status === "deferred") deferred.push(card);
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
  };
}

function buildProgressHistoryModel(history, granularity) {
  const gran = granularity === "hourly" ? "hourly" : "daily";
  const points = Array.isArray(history?.[gran]) ? history[gran] : [];
  const first = points.length > 0 ? points[0] : null;
  const latest = points.length > 0 ? points[points.length - 1] : null;
  const deltaDone = first && latest ? latest.milestoneDone - first.milestoneDone : 0;
  const deltaScore = first && latest ? latest.maturityScore - first.maturityScore : 0;

  const width = 1160;
  const height = 104;
  const padLeft = 36;
  const padRight = 36;
  const padTop = 14;
  const padBottom = 24;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const coords = points.map((pt, idx) => {
    const x = points.length <= 1
      ? padLeft + plotW * 0.08
      : padLeft + (plotW * idx) / (points.length - 1);
    const mRatio = pt.milestoneTotal > 0 ? Math.max(0, Math.min(1, pt.milestoneDone / pt.milestoneTotal)) : 0;
    const sRatio = pt.maturityMax > 0 ? Math.max(0, Math.min(1, pt.maturityScore / pt.maturityMax)) : 0;
    const yMilestone = padTop + plotH * (1 - mRatio);
    const yMaturity = padTop + plotH * (1 - sRatio);
    return {
      point: pt,
      x: Number(x.toFixed(2)),
      yMilestone: Number(yMilestone.toFixed(2)),
      yMaturity: Number(yMaturity.toFixed(2)),
    };
  });

  const milestonePolyline = coords.map(c => `${c.x},${c.yMilestone}`).join(" ");
  const maturityPolyline = coords.map(c => `${c.x},${c.yMaturity}`).join(" ");
  const baseY = padTop + plotH;
  const milestoneAreaPath = coords.length >= 2
    ? `M ${coords[0].x} ${baseY} ` +
      coords.map(c => `L ${c.x} ${c.yMilestone}`).join(" ") +
      ` L ${coords[coords.length - 1].x} ${baseY} Z`
    : "";

  return {
    granularity: gran,
    points,
    first,
    latest,
    deltaDone,
    deltaScore,
    isBaselineOnly: points.length <= 1,
    width,
    height,
    padLeft,
    padRight,
    padTop,
    padBottom,
    baseY,
    coords,
    milestonePolyline,
    maturityPolyline,
    milestoneAreaPath,
  };
}

function matchesDashboardFilter(item, filterId, meta) {
  if (!filterId || filterId === "all") return true;
  if (filterId === "active-now") {
    return item.activeNow === true;
  }
  if (filterId === "recent-7d") {
    if (!item.updatedAt || !meta) return false;
    if (item.activityKind === "design" || item.activityKind === "none") return false;
    return item.updatedAt >= meta.recentWindowStart && item.updatedAt <= meta.recentWindowEnd;
  }
  if (filterId === "needs-attention") {
    return item.score < 4;
  }
  return true;
}

function filterMaturityTracks(tracks, filterId, meta) {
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

function makeStepBarSvg(doneCount, inProgressCount, upNextCount) {
  const total = doneCount + inProgressCount + upNextCount;
  const width = 600;
  const height = 10;
  const gap = 4;
  const segW = total > 0 ? (width - gap * (total - 1)) / total : width;
  const svg = svgEl("svg", {
    class: "step-bar-svg",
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
      rx: 2.5,
      ry: 2.5,
    }));
  }
  return svg;
}

function makeHistoryChartSvg(model) {
  const svg = svgEl("svg", {
    class: "history-svg",
    viewBox: `0 0 ${model.width} ${model.height}`,
    role: "img",
    "aria-hidden": "true",
  });

  const leftX = model.padLeft;
  const rightX = model.width - model.padRight;
  const topY = model.padTop;
  const midY = Number((model.padTop + (model.baseY - model.padTop) / 2).toFixed(2));
  const botY = model.baseY;

  for (const y of [topY, midY, botY]) {
    svg.append(svgEl("line", {
      class: "history-grid-line",
      x1: leftX,
      y1: y,
      x2: rightX,
      y2: y,
    }));
  }

  const maxCards = model.latest ? model.latest.milestoneTotal : 15;
  const maxMaturity = model.latest ? model.latest.maturityMax : 80;

  const leftTop = svgEl("text", { class: "history-axis-label", x: leftX - 6, y: topY + 3, "text-anchor": "end" });
  leftTop.textContent = String(maxCards);
  const leftBot = svgEl("text", { class: "history-axis-label", x: leftX - 6, y: botY + 3, "text-anchor": "end" });
  leftBot.textContent = "0";
  const rightTop = svgEl("text", { class: "history-axis-label", x: rightX + 6, y: topY + 3, "text-anchor": "start" });
  rightTop.textContent = String(maxMaturity);
  const rightBot = svgEl("text", { class: "history-axis-label", x: rightX + 6, y: botY + 3, "text-anchor": "start" });
  rightBot.textContent = "0";
  svg.append(leftTop, leftBot, rightTop, rightBot);

  if (model.coords.length === 0) {
    return svg;
  }

  if (model.coords.length === 1) {
    const c = model.coords[0];
    svg.append(svgEl("line", {
      class: "history-guide-line",
      x1: c.x,
      y1: topY,
      x2: c.x,
      y2: botY,
    }));
    svg.append(
      svgEl("circle", { class: "history-dot-halo", cx: c.x, cy: c.yMilestone, r: 8 }),
      svgEl("circle", { class: "history-dot-maturity", cx: c.x, cy: c.yMaturity, r: 3.5 }),
      svgEl("circle", { class: "history-dot-milestone", cx: c.x, cy: c.yMilestone, r: 4.5 })
    );
    const labelOffset = Math.abs(c.yMilestone - c.yMaturity) < 16 ? 7 : 0;
    const mY = c.yMilestone >= c.yMaturity ? c.yMilestone + 3 + labelOffset : c.yMilestone + 3 - labelOffset;
    const sY = c.yMilestone >= c.yMaturity ? c.yMaturity + 3 - labelOffset : c.yMaturity + 3 + labelOffset;
    const mText = svgEl("text", {
      class: "history-point-label",
      x: c.x + 14,
      y: Number(mY.toFixed(2)),
      "text-anchor": "start",
    });
    mText.textContent = `${c.point.milestoneDone}/${c.point.milestoneTotal}`;
    const sText = svgEl("text", {
      class: "history-point-label-muted",
      x: c.x + 14,
      y: Number(sY.toFixed(2)),
      "text-anchor": "start",
    });
    sText.textContent = `${c.point.maturityScore}/${c.point.maturityMax}`;
    const xLabel = svgEl("text", {
      class: "history-axis-label",
      x: c.x,
      y: model.height - 5,
      "text-anchor": "middle",
    });
    xLabel.textContent = c.point.label || "";
    svg.append(mText, sText, xLabel);
    return svg;
  }

  svg.append(
    svgEl("path", { class: "history-area-milestone", d: model.milestoneAreaPath }),
    svgEl("polyline", { class: "history-line-maturity", points: model.maturityPolyline }),
    svgEl("polyline", { class: "history-line-milestone", points: model.milestonePolyline })
  );

  const labelStep = model.coords.length <= 7 ? 1 : Math.ceil(model.coords.length / 6);
  model.coords.forEach((c, idx) => {
    svg.append(
      svgEl("circle", { class: "history-dot-maturity", cx: c.x, cy: c.yMaturity, r: 3 }),
      svgEl("circle", { class: "history-dot-milestone", cx: c.x, cy: c.yMilestone, r: 3.8 })
    );
    const isLast = idx === model.coords.length - 1;
    if (idx === 0 || isLast || idx % labelStep === 0) {
      const anchor = idx === 0 ? "start" : (isLast ? "end" : "middle");
      const xLabel = svgEl("text", {
        class: "history-axis-label",
        x: c.x,
        y: model.height - 5,
        "text-anchor": anchor,
      });
      xLabel.textContent = c.point.label || "";
      svg.append(xLabel);
    }
  });

  return svg;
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

  let roadmapData = null;
  let activeHistoryGranularity = "daily";
  let activeProgressHistory = null;
  let activeDashFilter = "all";
  let activeCategory = "all";
  let sortOrder = "desc";
  let activeSnapshots = [];
  let compareBaselineId = "none";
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
    btn.disabled = visible.length === 0;
    btn.textContent = allOpen ? UI_COPY[lang].collapseAll : UI_COPY[lang].expandAll;
    btn.setAttribute("aria-expanded", String(allOpen));
  }

  function makeBoardCard(card, isActiveCard) {
    const node = el(isActiveCard ? "article" : "li", isActiveCard ? "board-active-card" : "board-card");
    node.dataset.cardId = card.id;
    node.dataset.status = card.status;

    const top = el("div", "board-card-top");
    top.append(el("h4", "board-card-title", card.title[lang]));
    const timeEl = el("time", "board-card-date", formatShortDate(card.date));
    timeEl.setAttribute("datetime", card.date);
    top.append(timeEl);

    const body = el("p", "board-card-body");
    body.append(
      el("span", "board-card-domain", card.domain[lang]),
      el("span", "board-card-sep", "·"),
      document.createTextNode(card.note[lang])
    );

    node.append(top, body);
    return node;
  }

  function renderMilestoneBoard() {
    if (!roadmapData) return;
    const board = roadmapData.milestoneBoard;
    const summary = summarizeMilestoneBoard(board);
    const copy = UI_COPY[lang];

    const kickerEl = byId("board-kicker");
    if (kickerEl && board.kicker) kickerEl.textContent = board.kicker[lang];

    const doneEl = byId("board-done-count");
    if (doneEl) doneEl.textContent = copy.boardDoneCount(summary.doneCount, summary.activeTotal);

    const tallyEl = byId("board-tally");
    if (tallyEl) tallyEl.textContent = copy.boardTally(summary.inProgressCount, summary.upNextCount, summary.doneCount);

    const defTallyEl = byId("board-deferred-tally");
    if (defTallyEl) {
      defTallyEl.textContent = summary.deferredCount > 0 ? copy.boardDeferredTally(summary.deferredCount) : "";
      defTallyEl.hidden = summary.deferredCount === 0;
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

    const activeBand = byId("board-active-band");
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
        if (board.activeNote && board.activeNote[lang]) {
          head.append(el("span", "board-band-note", board.activeNote[lang]));
        }
        const grid = el("div", "board-active-grid");
        for (const card of summary.inProgress) {
          grid.append(makeBoardCard(card, true));
        }
        activeBand.replaceChildren(head, grid);
      }
    }

    const splitBand = byId("board-split-band");
    if (splitBand) {
      const doneCol = el("div", "board-col board-col-done");
      const doneHead = el("div", "board-col-head");
      const doneTitle = el("h3", "board-band-title");
      const doneDot = el("span", "board-status-dot is-done");
      doneDot.setAttribute("aria-hidden", "true");
      doneTitle.append(doneDot, el("span", "", copy.boardDoneHeading));
      doneHead.append(doneTitle, el("span", "board-band-count", String(summary.doneCount)));
      const doneList = el("ul", "board-card-list");
      for (const card of summary.done) {
        doneList.append(makeBoardCard(card, false));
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
      for (const card of summary.upNext) {
        nextList.append(makeBoardCard(card, false));
      }
      nextCol.append(nextHead, nextList);

      splitBand.replaceChildren(doneCol, nextCol);
    }

    const deferredStrip = byId("board-deferred-strip");
    if (deferredStrip) {
      if (summary.deferredCount === 0) {
        deferredStrip.hidden = true;
        deferredStrip.replaceChildren();
      } else {
        deferredStrip.hidden = false;
        const frag = document.createDocumentFragment();
        frag.append(el("span", "board-deferred-label", copy.boardDeferredLabel(summary.activeTotal)));
        for (const card of summary.deferred) {
          const item = el("span", "board-deferred-item");
          item.dataset.cardId = card.id;
          item.dataset.status = card.status;
          const timeEl = el("time", "board-deferred-date", `(${card.date})`);
          timeEl.setAttribute("datetime", card.date);
          item.append(
            el("span", "board-deferred-title", card.title[lang]),
            document.createTextNode(" "),
            timeEl,
            document.createTextNode(" — "),
            el("span", "board-deferred-note", card.note[lang])
          );
          frag.append(item);
        }
        deferredStrip.replaceChildren(frag);
      }
    }

    const scopeNote = byId("board-scope-note");
    if (scopeNote && board.scopeFootnote) {
      scopeNote.textContent = board.scopeFootnote[lang];
    }
  }

  function renderProgressHistory() {
    if (!activeProgressHistory) return;
    const copy = UI_COPY[lang];
    const model = buildProgressHistoryModel(activeProgressHistory, activeHistoryGranularity);

    const toggleHost = byId("history-granularity");
    if (toggleHost) {
      toggleHost.setAttribute("aria-label", copy.historyAria);
      const frag = document.createDocumentFragment();
      for (const gran of HISTORY_GRANULARITIES) {
        const btn = el("button", "history-toggle-btn", gran[lang]);
        btn.type = "button";
        btn.dataset.historyGranularity = gran.id;
        btn.setAttribute("aria-pressed", String(activeHistoryGranularity === gran.id));
        btn.addEventListener("click", () => {
          if (activeHistoryGranularity === gran.id) return;
          activeHistoryGranularity = gran.id;
          renderProgressHistory();
        });
        frag.append(btn);
      }
      toggleHost.replaceChildren(frag);
    }

    const legendHost = byId("history-legend");
    if (legendHost && model.latest) {
      const mItem = el("span", "history-legend-item");
      mItem.append(
        el("span", "history-swatch-milestone"),
        el("span", "", copy.historyMilestoneLegend(model.latest.milestoneDone, model.latest.milestoneTotal))
      );
      const sItem = el("span", "history-legend-item");
      sItem.append(
        el("span", "history-swatch-maturity"),
        el("span", "", copy.historyMaturityLegend(model.latest.maturityScore, model.latest.maturityMax))
      );
      legendHost.replaceChildren(mItem, sItem);
    }

    const chartHost = byId("history-chart");
    if (chartHost) {
      chartHost.dataset.granularity = model.granularity;
      chartHost.dataset.pointCount = String(model.points.length);
      chartHost.replaceChildren(makeHistoryChartSvg(model));
    }

    const noteHost = byId("history-note");
    if (noteHost) {
      if (model.isBaselineOnly) {
        const anchorPt = (Array.isArray(activeProgressHistory.hourly) && activeProgressHistory.hourly[0]) || model.latest;
        noteHost.textContent = copy.historyBaselineNote(formatSnapshotTimestamp(anchorPt));
      } else {
        noteHost.textContent = copy.historyMultiNote(
          model.points.length, model.granularity, model.latest, model.deltaDone, model.deltaScore
        );
      }
    }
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
    if (!roadmapData) return;
    const host = byId("baseline-control");
    if (!host) return;
    const copy = UI_COPY[lang];
    const meta = roadmapData.maturity.meta;
    if (activeSnapshots.length < 2) {
      const firstDate = activeSnapshots[0]?.date || meta.latestActivityDate;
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
    if (!roadmapData) return;
    const tracks = roadmapData.maturity.tracks;
    const meta = roadmapData.maturity.meta;
    const host = byId("dashboard-filters");
    const statusEl = byId("dashboard-filter-status");
    const copy = UI_COPY[lang];
    const filtered = filterMaturityTracks(tracks, activeDashFilter, meta);

    if (host) {
      host.setAttribute("aria-label", copy.dashFilterLabel);
      const frag = document.createDocumentFragment();
      for (const def of DASHBOARD_FILTERS) {
        const count = filterMaturityTracks(tracks, def.id, meta).matchedItems;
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
            const nextFiltered = filterMaturityTracks(tracks, activeDashFilter, meta);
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
    if (!roadmapData) return;
    const tracks = roadmapData.maturity.tracks;
    const meta = roadmapData.maturity.meta;
    const baselineSnap = resolveBaselineSnapshot(activeSnapshots, compareBaselineId);
    const summary = summarizeMaturity(tracks, baselineSnap);
    const statsById = new Map(summary.perTrack.map(s => [s.id, s]));
    const filtered = filterMaturityTracks(tracks, activeDashFilter, meta);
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
      if (filtered.tracks.length === 0) {
        const empty = el("div", "maturity-empty", copy.dashEmptyActive);
        empty.setAttribute("role", "status");
        tracksHost.replaceChildren(empty);
      } else {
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
    const tracks = roadmapData.maturity.tracks;
    const list = byId("timeline-list");
    const countEl = byId("timeline-count");
    const copy = UI_COPY[lang];
    const items = filterAndSortMilestones(milestones, activeCategory, sortOrder);

    if (countEl) {
      countEl.textContent = copy.showingCount(items.length, milestones.length);
    }
    if (!list) return;

    const categoryMap = new Map(TIMELINE_CATEGORIES.map(c => [c.id, c]));
    const milestoneAreaMap = buildMilestoneAreaMap(tracks);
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

  function renderAllLayers() {
    if (!roadmapData) return;
    renderMilestoneBoard();
    renderProgressHistory();
    renderMaturityDashboard();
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

    if (roadmapData) {
      renderAllLayers();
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
      activeSnapshots = payload.maturity.baselineSnapshots.slice();
      compareBaselineId = activeSnapshots.length >= 2
        ? activeSnapshots[activeSnapshots.length - 2].id
        : "none";
      activeProgressHistory = {
        timezone: payload.progressHistory.timezone,
        hourly: payload.progressHistory.hourly.slice(),
        daily: payload.progressHistory.daily.slice(),
      };
      document.body.dataset.roadmapReady = "true";
      renderAllLayers();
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
  loadRoadmapData();

  // Clean read/preview handle for offline automated verification of multi-baseline deltas & multi-point progress history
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
        activeSnapshots = roadmapData ? roadmapData.maturity.baselineSnapshots.slice() : [];
        compareBaselineId = activeSnapshots.length >= 2
          ? activeSnapshots[activeSnapshots.length - 2].id
          : "none";
        renderMaturityDashboard();
      },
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
        };
        renderProgressHistory();
      },
      resetProgressHistory: () => {
        if (!roadmapData) return;
        activeProgressHistory = {
          timezone: roadmapData.progressHistory.timezone,
          hourly: roadmapData.progressHistory.hourly.slice(),
          daily: roadmapData.progressHistory.daily.slice(),
        };
        activeHistoryGranularity = "daily";
        renderProgressHistory();
      },
    });
  }
}

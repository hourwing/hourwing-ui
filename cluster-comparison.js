"use strict";

/**
 * Shared bilingual renderer for the 2026-12-30 verified shared Kubernetes cluster
 * comparison (/cluster-comparison.json), mounted on both Home (/) and Roadmap (/roadmap/).
 *
 * Two-layer structure:
 * - Layer 1 (always visible): concise bidirectional takeaway, 4 same-scale SVG visual
 *   comparisons with units & inline caveats, neutral write/rate notes, and core limits.
 * - Layer 2 (collapsible <details id="cluster-comparison-details">, auto-opened on hash
 *   or button click): complete 3-round writes, resources, 6 fixed-result queries, versions,
 *   provenance boundary, and 5-node cluster workload details — zero evidence omitted.
 *
 * Strict CSP: DOM & SVG attribute rendering only, zero inline styles, zero raw HTML.
 */

const CLUSTER_COMPARISON_URL = "/cluster-comparison.json";
const CC_SVG_NS = "http://www.w3.org/2000/svg";

const CC_UI_COPY = {
  en: {
    loadError: "Unable to load shared-cluster comparison data (/cluster-comparison.json).",
    retry: "Retry",
    legendH: "H · Hourwing (6ac49a7c)",
    legendV: "V · VictoriaMetrics (v1.159.0-cluster)",
    barShortH: "H · Hourwing",
    barShortV: "V · VictoriaMetrics",
    reviewSummary: "Full Verification & Audit Layer · Round-by-round writes, 6 queries, resources, versions & workload",
    reviewCta: "Inspect round-by-round data & methodology ↓",
    reviewCtaOpen: "Jump to full verification layer ↓",
    colItem: "Observation",
    colHRounds: "H · Hourwing (3 rounds)",
    colVRounds: "V · VictoriaMetrics (3 rounds)",
    colQuery: "Query class",
    colHP50: "H P50",
    colVP50: "V P50",
    colHP99: "H P99",
    colVP99: "V P99",
    colDistinguishable: "Distinguishable",
    colH: "H · Hourwing",
    colV: "V · VictoriaMetrics",
    colSubject: "Component",
    colBuild: "Tested version & source",
    versionsHeading: "Tested Versions, Build Provenance & Cluster Conditions",
    envTopologyLabel: "Cluster topology & Pod limits",
    envWorkloadLabel: "Alternating order & offered load",
    envReadbackLabel: "Errors & deterministic spot-check readback",
    provenanceLabel: "Build provenance boundary",
    writeNoteLabel: "Write semantics & caveats",
    queryNoteLabel: "Query scope & unranked native rate queries",
    resourceNoteLabel: "Disk & memory scope",
    archiveLimitLabel: "Scope & limit:",
    archiveTimelineLink: "Browse full dated evidence timeline on Roadmap →",
    homeToRoadmapLink: "View comparison alongside v0.1.0 progress on Roadmap →",
    roadmapToHomeLink: "View comparison alongside deployment & archive on Home →",
  },
  zh: {
    loadError: "无法加载共享集群对照数据（/cluster-comparison.json）。",
    retry: "重试",
    legendH: "H · Hourwing（6ac49a7c）",
    legendV: "V · VictoriaMetrics（v1.159.0-cluster）",
    barShortH: "H · Hourwing",
    barShortV: "V · VictoriaMetrics",
    reviewSummary: "完整复查层 · 逐轮写入、6 类查询与极差、资源观测、受测版本与集群条件",
    reviewCta: "展开逐轮数据、极差与方法复查 ↓",
    reviewCtaOpen: "直达完整复查层 ↓",
    colItem: "观测项目",
    colHRounds: "H · Hourwing（三轮）",
    colVRounds: "V · VictoriaMetrics（三轮）",
    colQuery: "查询类别",
    colHP50: "H P50",
    colVP50: "V P50",
    colHP99: "H P99",
    colVP99: "V P99",
    colDistinguishable: "可区分的项",
    colH: "H · Hourwing",
    colV: "V · VictoriaMetrics",
    colSubject: "对象",
    colBuild: "受测版本及来源",
    versionsHeading: "受测版本、构建来源核对边界与集群环境条件",
    envTopologyLabel: "集群拓扑与资源规格",
    envWorkloadLabel: "交替顺序与压测负载",
    envReadbackLabel: "错误统计与确定性抽查读回",
    provenanceLabel: "构建来源核对边界",
    writeNoteLabel: "写入确认语义与链路差异",
    queryNoteLabel: "查询边界与不排名原生速率查询",
    resourceNoteLabel: "空间与内存说明",
    archiveLimitLabel: "单机边界：",
    archiveTimelineLink: "在路线页查看完整历史证据时间轴 →",
    homeToRoadmapLink: "前往路线页查看 v0.1.0 进展与同源对照 →",
    roadmapToHomeLink: "返回首页查看同源对照与部署指南 →",
  },
};

function ccEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function ccSvg(tag, attrs, className) {
  const node = document.createElementNS(CC_SVG_NS, tag);
  if (className) node.setAttribute("class", className);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
  }
  return node;
}

function ccText(field, lang) {
  if (!field || typeof field !== "object") return "";
  const value = field[lang === "zh" ? "zh" : "en"];
  return typeof value === "string" ? value : "";
}

function localizedRoute(path, hash, lang) {
  const base = path.endsWith("/") ? path : path + "/";
  const query = lang === "zh" ? "?lang=zh" : "?lang=en";
  const suffix = hash ? "#" + hash : "";
  return base + query + suffix;
}

function validateClusterComparison(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Cluster comparison payload must be a JSON object");
  }
  if (payload.schemaVersion !== 1) {
    throw new Error("Unsupported cluster comparison schemaVersion (expected 1)");
  }
  if (typeof payload.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(payload.date)) {
    throw new Error("Invalid cluster comparison date");
  }
  if (!payload.meta || !ccText(payload.meta.title, "en") || !ccText(payload.meta.title, "zh")) {
    throw new Error("Missing bilingual meta title");
  }
  if (!ccText(payload.meta.evolutionNote, "en") || !ccText(payload.meta.evolutionNote, "zh")) {
    throw new Error("Missing bilingual meta evolutionNote");
  }
  if (!Array.isArray(payload.visualComparisons) || payload.visualComparisons.length !== 4) {
    throw new Error("Expected 4 same-scale visualComparisons");
  }
  for (const chart of payload.visualComparisons) {
    if (!chart.id || typeof chart.scaleMax !== "number" || chart.scaleMax <= 0) {
      throw new Error(`Invalid visualComparison scaleMax on ${chart && chart.id}`);
    }
    if (!["h", "v", "neutral"].includes(chart.tone)) {
      throw new Error(`Invalid visualComparison tone on ${chart.id}`);
    }
    if (!Array.isArray(chart.groups) || chart.groups.length === 0) {
      throw new Error(`Missing visualComparison groups on ${chart.id}`);
    }
    for (const g of chart.groups) {
      if (typeof g.h !== "number" || typeof g.v !== "number" || g.h < 0 || g.v < 0 || g.h > chart.scaleMax || g.v > chart.scaleMax) {
        throw new Error(`visualComparison value out of scaleMax on ${chart.id}`);
      }
    }
  }
  if (!payload.neutralSummary || !Array.isArray(payload.neutralSummary.items) || payload.neutralSummary.items.length !== 2) {
    throw new Error("Expected 2 neutralSummary items (paced writes & native rate queries)");
  }
  if (!Array.isArray(payload.versions) || payload.versions.length !== 3) {
    throw new Error("Expected 3 tested component version entries");
  }
  if (!payload.writes || !Array.isArray(payload.writes.rows) || payload.writes.rows.length !== 3) {
    throw new Error("Expected 3 write observation rows");
  }
  if (!payload.queries || !Array.isArray(payload.queries.rows) || payload.queries.rows.length !== 6) {
    throw new Error("Expected 6 fixed-result query rows");
  }
  for (const row of payload.queries.rows) {
    if (!row.query || !row.hP50 || !row.vP50 || !row.hP99 || !row.vP99) {
      throw new Error(`Incomplete query row: ${row && row.query}`);
    }
    if (!["h", "v", "neutral"].includes(row.tone)) {
      throw new Error(`Invalid query verdict tone on ${row.query}`);
    }
  }
  if (!payload.resources || !Array.isArray(payload.resources.rows) || payload.resources.rows.length !== 4) {
    throw new Error("Expected 4 resource observation rows");
  }
  if (!payload.limits || !Array.isArray(payload.limits.items) || payload.limits.items.length < 4) {
    throw new Error("Expected at least 4 unmeasured limit items");
  }
  if (!payload.historicalArchive || !Array.isArray(payload.historicalArchive.items) || payload.historicalArchive.items.length === 0) {
    throw new Error("Expected dated historicalArchive items");
  }
  for (const item of payload.historicalArchive.items) {
    if (!item.date || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) {
      throw new Error("Historical archive item requires YYYY-MM-DD date");
    }
    if (!Array.isArray(item.links) || item.links.length === 0) {
      throw new Error(`Historical archive item ${item.date} missing evidence links`);
    }
    for (const link of item.links) {
      if (!link || typeof link.href !== "string" || !/^https:\/\/github\.com\/hourwing\//.test(link.href)) {
        throw new Error(`Unverified historical archive URL on ${item.date}`);
      }
    }
  }
  return payload;
}

function makeExternalAnchor(href, label) {
  const link = ccEl("a", "cc-ext-link", label + " ↗");
  link.href = href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function makeLabeledTd(className, label, valueNodeOrText) {
  const td = ccEl("td", className);
  td.dataset.label = label;
  if (typeof valueNodeOrText === "string") {
    td.append(ccEl("span", "cc-cell-val", valueNodeOrText));
  } else {
    td.append(valueNodeOrText);
  }
  return td;
}

function buildScaleBarRow(sideClass, labelText, value, valueText, scaleMax) {
  const row = ccEl("div", `cc-bar-row ${sideClass}`);
  const meta = ccEl("div", "cc-bar-meta");
  meta.append(
    ccEl("span", "cc-bar-side", labelText),
    ccEl("strong", "cc-bar-val", valueText)
  );
  const ratio = Math.max(0, Math.min(1, value / scaleMax));
  const barW = Math.max(3, Number((ratio * 280).toFixed(2)));
  const svg = ccSvg("svg", { viewBox: "0 0 280 12", preserveAspectRatio: "none", "aria-hidden": "true" }, "cc-bar-svg");
  svg.append(
    ccSvg("rect", { x: 0, y: 0, width: 280, height: 12, rx: 6 }, "cc-bar-track"),
    ccSvg("rect", { x: 0, y: 0, width: barW, height: 12, rx: 6 }, `cc-bar-fill ${sideClass}`)
  );
  row.append(meta, svg);
  return row;
}

if (typeof document !== "undefined") {
  let cachedPayload = null;
  let loadPromise = null;
  let currentLang = "en";
  let detailsOpen = false;
  let pendingInitialHashScroll = false;
  const mounts = [];

  function scrollToDetailsHeading() {
    const node = document.getElementById("cluster-comparison-details");
    if (!node) return;
    if (!node.open) node.open = true;
    const target = node.querySelector(".cc-review-summary") || node;
    const align = () => {
      const header = document.querySelector(".site-header");
      const hRect = header ? header.getBoundingClientRect() : null;
      const headerBottom = hRect && hRect.bottom > 0 && hRect.top <= 4 ? Math.ceil(hRect.bottom) : 0;
      const gap = 14;
      const top = Math.max(0, Math.round(window.scrollY + target.getBoundingClientRect().top - headerBottom - gap));
      window.scrollTo({ top, behavior: "instant" });
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => requestAnimationFrame(align));
    } else {
      align();
    }
  }

  function syncHashLocation() {
    if (typeof location === "undefined" || location.hash !== "#cluster-comparison-details") return;
    detailsOpen = true;
    const node = document.getElementById("cluster-comparison-details");
    if (!node) return;
    if (!node.open) node.open = true;
    const cta = document.querySelector('a[data-cc-open-details="true"]');
    if (cta) cta.textContent = CC_UI_COPY[currentLang].reviewCtaOpen;
    scrollToDetailsHeading();
  }

  function buildErrorBanner(retryFn) {
    const copy = CC_UI_COPY[currentLang];
    const banner = ccEl("div", "cc-error");
    banner.setAttribute("role", "alert");
    const btn = ccEl("button", "cc-retry-btn", copy.retry);
    btn.type = "button";
    btn.addEventListener("click", retryFn);
    banner.append(ccEl("span", "", copy.loadError), btn);
    return banner;
  }

  function renderComparison(host, data, surface) {
    const lang = currentLang;
    const copy = CC_UI_COPY[lang];
    const frag = document.createDocumentFragment();

    // Header & concise objective takeaway
    const head = ccEl("header", "cc-head");
    const eyebrow = ccEl("div", "cc-eyebrow");
    const dot = ccEl("span", "cc-eyebrow-dot");
    dot.setAttribute("aria-hidden", "true");
    eyebrow.append(dot, ccEl("span", "", ccText(data.meta.eyebrow, lang)));
    const title = ccEl("h2", "cc-title", ccText(data.meta.title, lang));
    title.id = "cc-heading";
    const lead = ccEl("p", "cc-lead", ccText(data.meta.lead, lang));
    const badges = ccEl("div", "cc-badges");
    for (const badge of data.meta.badges) {
      badges.append(ccEl("span", "cc-badge", ccText(badge, lang)));
    }
    head.append(eyebrow, title, lead, badges);
    if (surface === "roadmap" && data.meta.roadmapContrastNote) {
      head.append(ccEl("p", "cc-contrast-note", ccText(data.meta.roadmapContrastNote, lang)));
    }
    frag.append(head);

    // Legend strip for the 4 same-scale visual comparisons
    const legend = ccEl("div", "cc-legend");
    const legH = ccEl("span", "cc-legend-item");
    legH.append(ccEl("span", "cc-legend-swatch is-h"), ccEl("span", "", copy.legendH));
    const legV = ccEl("span", "cc-legend-item");
    legV.append(ccEl("span", "cc-legend-swatch is-v"), ccEl("span", "", copy.legendV));
    legend.append(legH, legV);
    frag.append(legend);

    // Layer 1: 4 balanced same-scale SVG visual comparison cards
    const vizGrid = ccEl("div", "cc-viz-grid");
    for (const chart of data.visualComparisons) {
      const card = ccEl("article", `cc-viz-card tone-${chart.tone}`);
      card.dataset.chartId = chart.id;
      const cardHead = ccEl("div", "cc-viz-head");
      cardHead.append(
        ccEl("h3", "cc-viz-title", ccText(chart.title, lang)),
        ccEl("span", "cc-viz-dir", ccText(chart.direction, lang))
      );
      const callout = ccEl("p", `cc-viz-callout tone-${chart.tone}`, ccText(chart.callout, lang));
      const barsWrap = ccEl("div", "cc-viz-bars");
      for (const group of chart.groups) {
        const grp = ccEl("div", "cc-bar-group");
        if (group.label) {
          grp.append(ccEl("code", "cc-query-code cc-group-code", group.label));
        }
        grp.append(
          buildScaleBarRow("is-h", copy.barShortH, group.h, group.hText, chart.scaleMax),
          buildScaleBarRow("is-v", copy.barShortV, group.v, group.vText, chart.scaleMax)
        );
        barsWrap.append(grp);
      }
      const axis = ccEl("div", "cc-bar-axis");
      axis.setAttribute("aria-hidden", "true");
      axis.append(
        ccEl("span", "", `0 ${chart.unit}`),
        ccEl("span", "", `${Math.round(chart.scaleMax / 2)} ${chart.unit}`),
        ccEl("span", "", `${chart.scaleMax} ${chart.unit}`)
      );
      const caption = ccEl("p", "cc-viz-caption", ccText(chart.caption, lang));
      card.append(cardHead, callout, barsWrap, axis, caption);
      vizGrid.append(card);
    }
    frag.append(vizGrid);

    // Layer 1: Transparent starting-baseline & ongoing re-measurement note
    const evolutionText = ccText(data.meta.evolutionNote, lang);
    if (evolutionText) {
      frag.append(ccEl("p", "cc-evolution-note", evolutionText));
    }

    // Layer 1: Completely neutral write & native-rate summary card (zero H/V bias, unranked)
    const neutralPanel = ccEl("section", "cc-neutral-panel");
    neutralPanel.dataset.neutralWrite = "true";
    neutralPanel.setAttribute("aria-label", ccText(data.neutralSummary.title, lang));
    neutralPanel.append(ccEl("h3", "cc-panel-title", ccText(data.neutralSummary.title, lang)));
    const neutralGrid = ccEl("div", "cc-neutral-grid");
    for (const item of data.neutralSummary.items) {
      const box = ccEl("div", "cc-neutral-item");
      box.append(
        ccEl("strong", "cc-neutral-heading", ccText(item.heading, lang)),
        ccEl("p", "", ccText(item.body, lang))
      );
      neutralGrid.append(box);
    }
    neutralPanel.append(neutralGrid);
    frag.append(neutralPanel);

    // Layer 1: Core scope & unmeasured limits (always visible alongside conclusions)
    const limitsPanel = ccEl("section", "cc-limits-panel");
    limitsPanel.setAttribute("aria-label", ccText(data.limits.title, lang));
    limitsPanel.append(ccEl("h3", "cc-panel-title", ccText(data.limits.title, lang)));
    const limitsList = ccEl("ul", "cc-limits-list");
    for (const item of data.limits.items) {
      limitsList.append(ccEl("li", "", ccText(item, lang)));
    }
    limitsPanel.append(limitsList);
    frag.append(limitsPanel);

    // Layer 1 -> Layer 2 Action Strip + cross-page link preserving ?lang=zh
    const actionBar = ccEl("div", "cc-action-bar");
    const openBtn = ccEl("a", "cc-review-cta", detailsOpen ? copy.reviewCtaOpen : copy.reviewCta);
    openBtn.href = "#cluster-comparison-details";
    openBtn.dataset.ccOpenDetails = "true";
    const crossLink = ccEl(
      "a",
      "cc-ext-link cc-cross-link",
      surface === "home" ? copy.homeToRoadmapLink : copy.roadmapToHomeLink
    );
    crossLink.href = surface === "home"
      ? localizedRoute("/roadmap", "cluster-comparison", lang)
      : localizedRoute("/", "cluster-comparison", lang);
    actionBar.append(openBtn, crossLink);
    frag.append(actionBar);

    // Layer 2: Collapsible Full Verification & Audit Layer (closed by default; zero evidence omitted)
    const reviewDetails = ccEl("details", "cc-review-details");
    reviewDetails.id = "cluster-comparison-details";
    reviewDetails.open = detailsOpen;
    reviewDetails.addEventListener("toggle", () => {
      detailsOpen = reviewDetails.open;
      openBtn.textContent = detailsOpen ? copy.reviewCtaOpen : copy.reviewCta;
    });
    openBtn.addEventListener("click", event => {
      event.preventDefault();
      detailsOpen = true;
      reviewDetails.open = true;
      openBtn.textContent = copy.reviewCtaOpen;
      try {
        history.replaceState(null, "", "#cluster-comparison-details");
      } catch {}
      scrollToDetailsHeading();
    });

    const reviewSummary = ccEl("summary", "cc-review-summary", copy.reviewSummary);
    const reviewBody = ccEl("div", "cc-review-body");

    // 2.1 Write observations (neutral header tint, unranked)
    const writeCard = ccEl("section", "cc-panel cc-panel-neutral");
    writeCard.setAttribute("aria-label", ccText(data.writes.title, lang));
    writeCard.append(ccEl("h3", "cc-panel-title", ccText(data.writes.title, lang)));
    const writeWrap = ccEl("div", "cc-table-wrap");
    const writeTable = ccEl("table", "cc-table cc-table-writes cc-stack-mobile");
    const writeHead = document.createElement("thead");
    const writeHeadRow = document.createElement("tr");
    writeHeadRow.append(
      ccEl("th", "cc-col-label", copy.colItem),
      ccEl("th", "cc-col-num", copy.colHRounds),
      ccEl("th", "cc-col-num", copy.colVRounds)
    );
    writeHead.append(writeHeadRow);
    const writeBody = document.createElement("tbody");
    for (const row of data.writes.rows) {
      const tr = document.createElement("tr");
      tr.append(
        ccEl("th", "cc-row-label", ccText(row.metric, lang)),
        makeLabeledTd("cc-num", copy.colHRounds, row.h),
        makeLabeledTd("cc-num", copy.colVRounds, row.v)
      );
      writeBody.append(tr);
    }
    writeTable.append(writeHead, writeBody);
    writeWrap.append(writeTable);
    const writeNote = ccEl("div", "cc-callout cc-callout-neutral");
    writeNote.append(
      ccEl("strong", "cc-callout-title", copy.writeNoteLabel),
      ccEl("p", "", ccText(data.writes.note, lang))
    );
    writeCard.append(writeWrap, writeNote);
    reviewBody.append(writeCard);

    // 2.2 Resource observations
    const resCard = ccEl("section", "cc-panel");
    resCard.setAttribute("aria-label", ccText(data.resources.title, lang));
    resCard.append(
      ccEl("h3", "cc-panel-title", ccText(data.resources.title, lang)),
      ccEl("p", "cc-panel-intro", ccText(data.resources.intro, lang))
    );
    const resWrap = ccEl("div", "cc-table-wrap");
    const resTable = ccEl("table", "cc-table cc-table-resources cc-stack-mobile");
    const resHead = document.createElement("thead");
    const resHeadRow = document.createElement("tr");
    resHeadRow.append(
      ccEl("th", "cc-col-label", copy.colItem),
      ccEl("th", "cc-col-num cc-col-h", copy.colH),
      ccEl("th", "cc-col-num cc-col-v", copy.colV)
    );
    resHead.append(resHeadRow);
    const resBody = document.createElement("tbody");
    for (const row of data.resources.rows) {
      const tr = document.createElement("tr");
      tr.append(
        ccEl("th", "cc-row-label", ccText(row.metric, lang)),
        makeLabeledTd("cc-num", copy.colH, row.h),
        makeLabeledTd("cc-num", copy.colV, row.v)
      );
      resBody.append(tr);
    }
    resTable.append(resHead, resBody);
    resWrap.append(resTable);
    const resNote = ccEl("div", "cc-callout");
    resNote.append(
      ccEl("strong", "cc-callout-title", copy.resourceNoteLabel),
      ccEl("p", "", ccText(data.resources.note, lang))
    );
    resCard.append(resWrap, resNote);
    reviewBody.append(resCard);

    // 2.3 Fixed-result queries (6 classes)
    const queryCard = ccEl("section", "cc-panel");
    queryCard.setAttribute("aria-label", ccText(data.queries.title, lang));
    queryCard.append(
      ccEl("h3", "cc-panel-title", ccText(data.queries.title, lang)),
      ccEl("p", "cc-panel-intro", ccText(data.queries.intro, lang))
    );
    const queryWrap = ccEl("div", "cc-table-wrap");
    const queryTable = ccEl("table", "cc-table cc-table-queries cc-stack-mobile");
    const qHead = document.createElement("thead");
    const qHeadRow = document.createElement("tr");
    qHeadRow.append(
      ccEl("th", "cc-col-label", copy.colQuery),
      ccEl("th", "cc-col-num cc-col-h", copy.colHP50),
      ccEl("th", "cc-col-num cc-col-v", copy.colVP50),
      ccEl("th", "cc-col-num cc-col-h", copy.colHP99),
      ccEl("th", "cc-col-num cc-col-v", copy.colVP99),
      ccEl("th", "cc-col-verdict", copy.colDistinguishable)
    );
    qHead.append(qHeadRow);
    const qBody = document.createElement("tbody");
    for (const row of data.queries.rows) {
      const tr = document.createElement("tr");
      tr.dataset.query = row.query;
      const qNameCell = ccEl("th", "cc-row-label");
      qNameCell.append(ccEl("code", "cc-query-code", row.query));
      const verdictPill = ccEl("span", `cc-verdict-pill tone-${row.tone}`, ccText(row.distinguishable, lang));
      tr.append(
        qNameCell,
        makeLabeledTd("cc-num", copy.colHP50, row.hP50),
        makeLabeledTd("cc-num", copy.colVP50, row.vP50),
        makeLabeledTd("cc-num", copy.colHP99, row.hP99),
        makeLabeledTd("cc-num", copy.colVP99, row.vP99),
        makeLabeledTd("cc-verdict-cell", copy.colDistinguishable, verdictPill)
      );
      qBody.append(tr);
    }
    queryTable.append(qHead, qBody);
    queryWrap.append(queryTable);
    const queryNote = ccEl("div", "cc-callout cc-callout-warn");
    queryNote.append(
      ccEl("strong", "cc-callout-title", copy.queryNoteLabel),
      ccEl("p", "", ccText(data.queries.note, lang))
    );
    queryCard.append(queryWrap, queryNote);
    reviewBody.append(queryCard);

    // 2.4 Tested versions, build provenance & environment
    const envPanel = ccEl("section", "cc-panel");
    envPanel.setAttribute("aria-label", copy.versionsHeading);
    envPanel.append(ccEl("h3", "cc-panel-title", copy.versionsHeading));
    const verWrap = ccEl("div", "cc-table-wrap");
    const verTable = ccEl("table", "cc-table cc-table-versions cc-stack-mobile");
    const vHead = document.createElement("thead");
    const vHeadRow = document.createElement("tr");
    vHeadRow.append(
      ccEl("th", "cc-col-label", copy.colSubject),
      ccEl("th", "cc-col-desc", copy.colBuild)
    );
    vHead.append(vHeadRow);
    const vBody = document.createElement("tbody");
    for (const ver of data.versions) {
      const tr = document.createElement("tr");
      tr.append(
        ccEl("th", "cc-row-label", ccText(ver.subject, lang)),
        makeLabeledTd("cc-ver-desc", copy.colBuild, ccText(ver.detail, lang))
      );
      vBody.append(tr);
    }
    verTable.append(vHead, vBody);
    verWrap.append(verTable);

    const envGrid = ccEl("div", "cc-env-grid");
    const envSpecs = [
      [copy.envTopologyLabel, data.environment.topology],
      [copy.envWorkloadLabel, data.environment.workload],
      [copy.envReadbackLabel, data.environment.readback],
      [copy.provenanceLabel, data.provenanceBoundary],
    ];
    for (const [label, field] of envSpecs) {
      const box = ccEl("div", "cc-env-card");
      box.append(ccEl("strong", "cc-env-label", label), ccEl("p", "", ccText(field, lang)));
      envGrid.append(box);
    }
    envPanel.append(verWrap, envGrid);
    reviewBody.append(envPanel);

    reviewDetails.append(reviewSummary, reviewBody);
    frag.append(reviewDetails);

    host.replaceChildren(frag);
    host.dataset.ccReady = "true";
  }

  function renderArchive(host, data) {
    const lang = currentLang;
    const copy = CC_UI_COPY[lang];
    const archive = data.historicalArchive;
    const frag = document.createDocumentFragment();

    const head = ccEl("header", "cc-archive-head");
    head.append(
      ccEl("p", "cc-archive-eyebrow", ccText(archive.eyebrow, lang)),
      ccEl("h2", "cc-archive-title", ccText(archive.title, lang)),
      ccEl("p", "cc-archive-lead", ccText(archive.lead, lang))
    );
    frag.append(head);

    const list = ccEl("ol", "cc-archive-grid");
    for (const item of archive.items) {
      const li = ccEl("li", "cc-archive-card");
      li.dataset.archiveDate = item.date;
      const top = ccEl("div", "cc-archive-top");
      const time = ccEl("time", "cc-archive-date", item.date);
      time.setAttribute("datetime", item.date);
      top.append(time, ccEl("span", "cc-archive-scope", ccText(item.scope, lang)));

      const title = ccEl("h3", "cc-archive-card-title", ccText(item.title, lang));
      const summary = ccEl("p", "cc-archive-summary", ccText(item.summary, lang));

      const limit = ccEl("p", "cc-archive-limit");
      limit.append(
        ccEl("span", "cc-archive-limit-label", copy.archiveLimitLabel),
        document.createTextNode(" " + ccText(item.limit, lang))
      );

      const links = ccEl("div", "cc-archive-links");
      for (const link of item.links) {
        links.append(makeExternalAnchor(link.href, ccText(link.label, lang)));
      }

      li.append(top, title, summary, limit, links);
      list.append(li);
    }
    frag.append(list);

    const foot = ccEl("div", "cc-archive-foot");
    const tlLink = ccEl("a", "cc-ext-link cc-archive-timeline-link", copy.archiveTimelineLink);
    tlLink.href = localizedRoute("/roadmap", "timeline", lang);
    foot.append(tlLink);
    frag.append(foot);

    host.replaceChildren(frag);
    host.dataset.ccArchiveReady = "true";
  }

  function renderAllMounts() {
    for (const entry of mounts) {
      if (!cachedPayload) continue;
      if (entry.kind === "comparison") {
        renderComparison(entry.host, cachedPayload, entry.surface);
      } else if (entry.kind === "archive") {
        renderArchive(entry.host, cachedPayload);
      }
    }
    if (pendingInitialHashScroll && document.getElementById("cluster-comparison-details")) {
      pendingInitialHashScroll = false;
      syncHashLocation();
    }
  }

  function ensureLoaded() {
    if (cachedPayload) return Promise.resolve(cachedPayload);
    if (!loadPromise) {
      loadPromise = fetch(CLUSTER_COMPARISON_URL, { cache: "no-store" })
        .then(res => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .then(raw => {
          cachedPayload = validateClusterComparison(raw);
          renderAllMounts();
          return cachedPayload;
        })
        .catch(() => {
          loadPromise = null;
          for (const entry of mounts) {
            if (entry.kind === "comparison") {
              entry.host.replaceChildren(buildErrorBanner(() => ensureLoaded()));
            }
          }
          return null;
        });
    }
    return loadPromise;
  }

  function init(options) {
    const opts = options || {};
    if (opts.lang === "en" || opts.lang === "zh") currentLang = opts.lang;
    if (typeof location !== "undefined" && location.hash === "#cluster-comparison-details") {
      detailsOpen = true;
      pendingInitialHashScroll = true;
    }
    const surface = opts.surface || "home";
    if (opts.comparisonEl && !mounts.some(m => m.host === opts.comparisonEl)) {
      mounts.push({ kind: "comparison", host: opts.comparisonEl, surface });
    }
    if (opts.archiveEl && !mounts.some(m => m.host === opts.archiveEl)) {
      mounts.push({ kind: "archive", host: opts.archiveEl, surface });
    }
    if (cachedPayload) {
      renderAllMounts();
    } else {
      ensureLoaded();
    }
  }

  function setLanguage(nextLang) {
    currentLang = nextLang === "zh" ? "zh" : "en";
    if (cachedPayload) {
      renderAllMounts();
    } else {
      for (const entry of mounts) {
        if (entry.kind === "comparison" && entry.host.querySelector(".cc-error")) {
          entry.host.replaceChildren(buildErrorBanner(() => ensureLoaded()));
        }
      }
    }
  }

  if (typeof window !== "undefined") {
    window.addEventListener("hashchange", syncHashLocation);
    window.HourwingClusterComparison = Object.freeze({
      init,
      setLanguage,
      syncHashLocation,
      validateClusterComparison,
      localizedRoute,
    });
  }
}

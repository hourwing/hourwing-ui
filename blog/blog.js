"use strict";

const byId = id => document.getElementById(id);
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

const LANG_STORAGE_KEY = "hourwing_lang_pref";

function normalizeBlogPath(pathname) {
  let p = String(pathname || "");
  if (!p.startsWith("/")) p = "/" + p;
  if (!p.endsWith("/")) p += "/";
  return p;
}

function counterpartBlogPath(pathname, targetLang) {
  const p = normalizeBlogPath(pathname);
  if (!p.startsWith("/blog/")) return null;
  if (targetLang === "zh") {
    if (p === "/blog/zh/" || p.startsWith("/blog/zh/")) return p;
    return "/blog/zh/" + p.slice("/blog/".length);
  }
  if (targetLang === "en") {
    if (p === "/blog/zh/") return "/blog/";
    if (p.startsWith("/blog/zh/")) return "/blog/" + p.slice("/blog/zh/".length);
    return p;
  }
  return null;
}

function resolveBlogLanguageAction(loc, pageLang, savedLang) {
  const pathname = normalizeBlogPath(loc?.pathname || "");
  const hash = String(loc?.hash || "");
  const param = new URLSearchParams(loc?.search || "").get("lang");
  const isZhPage = pageLang === "zh";

  if (param === "en" || param === "zh") {
    const target = counterpartBlogPath(pathname, param);
    const redirect = target && target !== pathname ? target + hash : null;
    return { persist: param, redirect };
  }

  if (!isZhPage && savedLang === "zh") {
    const target = counterpartBlogPath(pathname, "zh");
    const redirect = target && target !== pathname ? target + hash : null;
    return { persist: null, redirect };
  }

  return { persist: null, redirect: null };
}

function initBlogLanguage() {
  const pageLang = document.documentElement?.dataset?.lang === "zh" ? "zh" : "en";
  let savedLang = null;
  try { savedLang = localStorage.getItem(LANG_STORAGE_KEY); } catch {}
  const action = resolveBlogLanguageAction(location, pageLang, savedLang);
  if (action.persist) {
    try { localStorage.setItem(LANG_STORAGE_KEY, action.persist); } catch {}
  }
  if (action.redirect) {
    location.replace(action.redirect);
    return true;
  }
  document.querySelectorAll("a[data-target-lang]").forEach(link => {
    link.addEventListener("click", () => {
      const target = link.dataset.targetLang;
      if (target === "en" || target === "zh") {
        try { localStorage.setItem(LANG_STORAGE_KEY, target); } catch {}
      }
    });
  });
  if (pageLang === "zh") {
    document.querySelectorAll(".site-header .site-nav a, .site-header .brand, .site-footer .brand").forEach(link => {
      const href = link.getAttribute("href") || "";
      if (link.dataset.targetLang === "en" || href.startsWith("/grafana")) return;
      link.addEventListener("click", () => {
        try { localStorage.setItem(LANG_STORAGE_KEY, "zh"); } catch {}
      });
    });
  }
  return false;
}

const blogRedirected = initBlogLanguage();

renderSiteFilings(byId("site-filings"), location.hostname);

const BLOG_CATALOG = {
  en: {
    indexPath: "/blog/",
    overviewHeading: "Overview",
    collectionsHeading: "Collections",
    allLabel: "All Posts",
    defaultTitle: "Engineering Blog",
    defaultDesc: "Notes from building Hourwing, an open-source, Prometheus-compatible time series database in Rust. Milestone logs on how the work actually went, and storage-engine deep dives that keep the numbers and their caveats together.",
    filterPrefix: "Showing",
    countLabel: n => n + (n === 1 ? " post" : " posts"),
    showAllLabel: "Clear filter",
    plannedTag: "Planned",
    collections: [
      {
        id: "engineering-log",
        title: "Engineering Log",
        shortDesc: "Milestone logs from building with AI",
        desc: "First-person logs, one per milestone, on building Hourwing with several generations of AI models: the trade-offs, the detours, and where verification stops.",
        items: [
          {
            slug: "building-hourwing-with-ai",
            num: "01",
            navTitle: "The First 49 Days with AI",
            href: "/blog/building-hourwing-with-ai/",
            status: "published",
          },
          {
            slug: null,
            num: "02",
            navTitle: "Shipping v0.1.0",
            href: null,
            status: "planned",
          },
        ],
      },
      {
        id: "storage-internals",
        title: "Storage Internals",
        shortDesc: "Storage engine & churn deep dives",
        desc: "How the storage engine works and what each design costs, compared against VictoriaMetrics v1.158.0-cluster, Prometheus TSDB, and Grafana Mimir.",
        items: [
          {
            slug: "churn-memory",
            num: "01",
            navTitle: "Why Churn Blows Up Memory",
            href: "/blog/churn-memory/",
            status: "published",
          },
          {
            slug: null,
            num: "02",
            navTitle: "Pushdown & Alert Freshness",
            href: null,
            status: "planned",
          },
          {
            slug: null,
            num: "03",
            navTitle: "Churn Governance & Entities",
            href: null,
            status: "planned",
          },
        ],
      },
    ],
  },
  zh: {
    indexPath: "/blog/zh/",
    overviewHeading: "总览",
    collectionsHeading: "专题合集",
    allLabel: "全部文章",
    defaultTitle: "工程博客",
    defaultDesc: "记录用 Rust 打造开源、兼容 Prometheus 的时序数据库 Hourwing 的过程：按里程碑写的工程手记，如实交代做法与弯路；存储内核深潜，数据与适用边界一并给出。",
    filterPrefix: "当前筛选：",
    countLabel: n => n + " 篇",
    showAllLabel: "显示全部",
    plannedTag: "筹备中",
    collections: [
      {
        id: "engineering-log",
        title: "工程手记",
        shortDesc: "里程碑手记与人机协作",
        desc: "每个里程碑一篇的一线研发记录：和多代 AI 协作的方式怎么变、做了哪些取舍、绕了哪些弯路、验证做到了哪一步。",
        items: [
          {
            slug: "building-hourwing-with-ai",
            num: "01",
            navTitle: "用 49 天和多代 AI 造时序库",
            href: "/blog/zh/building-hourwing-with-ai/",
            status: "published",
          },
          {
            slug: null,
            num: "02",
            navTitle: "v0.1.0 发版复盘",
            href: null,
            status: "planned",
          },
        ],
      },
      {
        id: "storage-internals",
        title: "存储内核深潜",
        shortDesc: "存储引擎与高基数机制拆解",
        desc: "拆解存储引擎的底层机制与代价，固定对照 VictoriaMetrics v1.158.0-cluster、Prometheus 单机 TSDB 与 Grafana Mimir，并标明实测边界。",
        items: [
          {
            slug: "churn-memory",
            num: "01",
            navTitle: "高基数 Churn 内存深潜",
            href: "/blog/zh/churn-memory/",
            status: "published",
          },
          {
            slug: null,
            num: "02",
            navTitle: "分布式下推与告警新鲜度",
            href: null,
            status: "planned",
          },
          {
            slug: null,
            num: "03",
            navTitle: "实体身份与 Churn 治理",
            href: null,
            status: "planned",
          },
        ],
      },
    ],
  },
};

function getBlogCatalog(lang) {
  return BLOG_CATALOG[lang === "zh" ? "zh" : "en"];
}

function parseCollectionHash(hash, collections) {
  const raw = String(hash || "").replace(/^#/, "").trim();
  if (!raw) return null;
  const id = raw.startsWith("collection=") ? raw.slice("collection=".length) : raw;
  return collections.some(c => c.id === id) ? id : null;
}

function buildSidebarContent(catalog, opts) {
  const { isIndex, activeCollection, activeSlug, onFilter, pageLang } = opts;
  const frag = document.createDocumentFragment();

  const totalPublished = catalog.collections.reduce(
    (sum, col) => sum + col.items.filter(item => item.status === "published").length,
    0
  );

  // Overview section
  const overviewSec = document.createElement("div");
  overviewSec.className = "sidebar-section";
  const overviewLabel = document.createElement("p");
  overviewLabel.className = "sidebar-section-label";
  overviewLabel.textContent = catalog.overviewHeading;
  overviewSec.append(overviewLabel);

  const allEl = document.createElement(isIndex ? "button" : "a");
  allEl.className = "sidebar-overview-link";
  allEl.dataset.filterCollection = "all";
  if (isIndex) {
    allEl.type = "button";
    if (!activeCollection) {
      allEl.classList.add("is-active");
      allEl.setAttribute("aria-current", "true");
    }
    allEl.addEventListener("click", () => onFilter(null));
  } else {
    allEl.href = catalog.indexPath;
    if (pageLang === "zh") {
      allEl.addEventListener("click", () => {
        try { localStorage.setItem(LANG_STORAGE_KEY, "zh"); } catch {}
      });
    }
  }
  const allText = document.createElement("span");
  allText.textContent = catalog.allLabel;
  const allCount = document.createElement("span");
  allCount.className = "sidebar-count";
  allCount.textContent = String(totalPublished);
  allEl.append(allText, allCount);
  overviewSec.append(allEl);
  frag.append(overviewSec);

  // Collections section
  const colSec = document.createElement("div");
  colSec.className = "sidebar-section";
  const colLabel = document.createElement("p");
  colLabel.className = "sidebar-section-label";
  colLabel.textContent = catalog.collectionsHeading;
  colSec.append(colLabel);

  if (isIndex) {
    // Blog index sidebar: pure Collections filter list (no duplicated articles, no planned placeholders)
    const list = document.createElement("div");
    list.className = "sidebar-index-list";
    for (const col of catalog.collections) {
      const publishedInCol = col.items.filter(item => item.status === "published").length;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sidebar-collection is-index-col";
      btn.dataset.filterCollection = col.id;
      if (activeCollection === col.id) {
        btn.classList.add("is-active");
        btn.setAttribute("aria-current", "true");
      }
      btn.addEventListener("click", () => onFilter(col.id));

      const top = document.createElement("span");
      top.className = "sidebar-col-top";
      const headName = document.createElement("span");
      headName.textContent = col.title;
      const headCount = document.createElement("span");
      headCount.className = "sidebar-count";
      headCount.textContent = String(publishedInCol);
      top.append(headName, headCount);
      btn.append(top);

      if (col.shortDesc) {
        const sub = document.createElement("span");
        sub.className = "sidebar-col-sub";
        sub.textContent = col.shortDesc;
        btn.append(sub);
      }
      list.append(btn);
    }
    colSec.append(list);
  } else {
    // Article sidebar: published collections and published articles only (no planned placeholders)
    for (const col of catalog.collections) {
      const publishedItems = col.items.filter(item => item.status === "published" && item.href);
      if (publishedItems.length === 0) continue;

      const group = document.createElement("div");
      group.className = "sidebar-group";
      group.dataset.sidebarCollection = col.id;

      const headEl = document.createElement("a");
      headEl.className = "sidebar-collection";
      headEl.dataset.filterCollection = col.id;
      headEl.href = catalog.indexPath + "#" + col.id;
      if (pageLang === "zh") {
        headEl.addEventListener("click", () => {
          try { localStorage.setItem(LANG_STORAGE_KEY, "zh"); } catch {}
        });
      }
      const headName = document.createElement("span");
      headName.textContent = col.title;
      const headCount = document.createElement("span");
      headCount.className = "sidebar-count";
      headCount.textContent = String(publishedItems.length);
      headEl.append(headName, headCount);
      group.append(headEl);

      const tree = document.createElement("ul");
      tree.className = "sidebar-tree";
      for (const item of publishedItems) {
        const li = document.createElement("li");
        const link = document.createElement("a");
        link.className = "sidebar-post";
        link.href = item.href;
        if (activeSlug && item.slug === activeSlug) {
          link.classList.add("is-active");
          link.setAttribute("aria-current", "page");
        }
        if (pageLang === "zh") {
          link.addEventListener("click", () => {
            try { localStorage.setItem(LANG_STORAGE_KEY, "zh"); } catch {}
          });
        }
        const num = document.createElement("span");
        num.className = "sidebar-num";
        num.textContent = item.num;
        const title = document.createElement("span");
        title.className = "sidebar-post-title";
        title.textContent = item.navTitle;
        link.append(num, title);
        li.append(link);
        tree.append(li);
      }
      group.append(tree);
      colSec.append(group);
    }
  }
  frag.append(colSec);
  return frag;
}

function initBlogNavigation() {
  const sidebarContainers = Array.from(document.querySelectorAll("[data-blog-sidebar-slot]"));
  if (sidebarContainers.length === 0) return;

  const pageLang = document.documentElement?.dataset?.lang === "zh" ? "zh" : "en";
  const catalog = BLOG_CATALOG[pageLang] || BLOG_CATALOG.en;
  const isIndex = Boolean(document.querySelector("[data-blog-index]"));
  const activeSlug = document.body?.dataset?.articleSlug || null;
  const mobileDetails = document.querySelector("details.mobile-blog-nav");

  const feedTitle = byId("blog-feed-title");
  const feedDesc = byId("blog-feed-desc");
  const filterStrip = byId("blog-filter-strip");
  const filterStripLabel = byId("blog-filter-label");
  const filterResetBtn = byId("blog-filter-reset");
  const entryRows = Array.from(document.querySelectorAll(".entry-row[data-collection]"));
  const plannedRows = Array.from(document.querySelectorAll(".planned-row[data-collection]"));
  const plannedSection = document.querySelector(".planned-section");

  let activeCollection = isIndex ? parseCollectionHash(location.hash, catalog.collections) : null;

  const renderSidebars = () => {
    for (const host of sidebarContainers) {
      host.replaceChildren(buildSidebarContent(catalog, {
        isIndex,
        activeCollection,
        activeSlug,
        pageLang,
        onFilter: colId => applyFilter(colId, true),
      }));
    }
  };

  const applyFilter = (colId, syncHistory) => {
    const col = colId ? catalog.collections.find(c => c.id === colId) : null;
    activeCollection = col ? col.id : null;

    if (isIndex) {
      for (const row of entryRows) {
        row.hidden = Boolean(activeCollection && row.dataset.collection !== activeCollection);
      }
      let visiblePlanned = 0;
      for (const row of plannedRows) {
        const hide = Boolean(activeCollection && row.dataset.collection !== activeCollection);
        row.hidden = hide;
        if (!hide) visiblePlanned++;
      }
      if (plannedSection) {
        plannedSection.hidden = visiblePlanned === 0;
      }
      if (feedTitle) {
        feedTitle.textContent = col ? col.title : catalog.defaultTitle;
      }
      if (feedDesc) {
        feedDesc.textContent = col ? col.desc : catalog.defaultDesc;
      }
      if (filterStrip && filterStripLabel) {
        filterStrip.hidden = !col;
        if (col) {
          const visible = entryRows.filter(row => !row.hidden).length;
          const prefix = document.createElement("span");
          prefix.className = "filter-strip-prefix";
          prefix.textContent = catalog.filterPrefix;
          const name = document.createElement("strong");
          name.className = "filter-strip-name";
          name.textContent = col.title;
          const count = document.createElement("span");
          count.className = "filter-strip-count";
          count.textContent = "· " + catalog.countLabel(visible);
          filterStripLabel.replaceChildren(prefix, name, count);
        } else {
          filterStripLabel.replaceChildren();
        }
      }
      if (filterResetBtn) {
        const resetText = filterResetBtn.querySelector(".filter-reset-text");
        if (resetText) resetText.textContent = catalog.showAllLabel;
      }
      if (syncHistory && typeof history !== "undefined" && typeof history.replaceState === "function") {
        const nextUrl = activeCollection ? catalog.indexPath + "#" + activeCollection : catalog.indexPath;
        history.replaceState(null, "", nextUrl);
      }
      if (mobileDetails && mobileDetails.open) {
        mobileDetails.open = false;
      }
    }

    renderSidebars();
  };

  if (filterResetBtn) {
    filterResetBtn.addEventListener("click", () => applyFilter(null, true));
  }

  if (isIndex) {
    window.addEventListener("hashchange", () => {
      const next = parseCollectionHash(location.hash, catalog.collections);
      if (next !== activeCollection) {
        applyFilter(next, false);
      }
    });
    applyFilter(activeCollection, false);
  } else {
    renderSidebars();
  }
}

if (!blogRedirected) {
  initBlogNavigation();
}

const CHART_DATA = {
  zh: {
    same: {
      note: "【开发期 macOS 摸底 · 12/20 配对 p2】同日 B1a 中，p2 单对稳态 RSS 增幅为 HW −9.03% vs VM +164.72%（S3 三对中位数为 +7.06%，明细 [+9.68, −9.03, +7.06]%）；同步列示写入期采样峰值增幅 HW +28.84% vs VM +164.72%。冷跑脚本对 VM 加了 -search.disableCache 而 HW 无对应项，仅列本轮耗时；Q3 ~5.59% 差为 Prometheus 严格窗口 vs VM MetricsQL 前置样本已知语义差（同引擎 1×/10× 均无超容差差异，HW 一致、VM 浮点舍入 ~4–6×10⁻¹⁶）。正式发布前须替换为 Linux 真机复测数据。",
      groups: [
        { label: "10× 历史稳态 RSS 增幅（p2 单对，有符号零轴，越低越好）", signed: true, min: -20, max: 180, rows: [
          { name: "Hourwing S3 (p2)", val: -9.03, text: "−9.03%", vm: false },
          { name: "VM (p2)", val: 164.72, text: "+164.72%", vm: true }
        ]},
        { label: "10× 写入期采样峰值 RSS 增幅（p2 单对，有符号零轴，越低越好）", signed: true, min: -20, max: 180, rows: [
          { name: "Hourwing S3 (p2)", val: 28.84, text: "+28.84%", vm: false },
          { name: "VM (p2)", val: 164.72, text: "+164.72%", vm: true }
        ]},
        { label: "Q1 点查冷 P99（ms，12/20 p2，非清 OS 页缓存）", signed: false, max: 90, rows: [
          { name: "Hourwing S3 (p2)", val: 8.61, text: "8.61 ms", vm: false },
          { name: "VM (p2)", val: 16.67, text: "16.67 ms", vm: true }
        ]},
        { label: "Q2 5m 最大值冷 P99（ms，12/20 p2）", signed: false, max: 90, rows: [
          { name: "Hourwing S3 (p2)", val: 30.73, text: "30.73 ms", vm: false },
          { name: "VM (p2)", val: 72.96, text: "72.96 ms", vm: true }
        ]},
        { label: "Q3 范围 5m rate 冷 P99（ms，12/20 p2；跨引擎语义差 ~5.59%）", signed: false, max: 90, rows: [
          { name: "Hourwing S3 (p2)", val: 30.68, text: "30.68 ms", vm: false },
          { name: "VM (p2)", val: 82.87, text: "82.87 ms", vm: true }
        ]}
      ]
    },
    multi: {
      note: "【开发期 macOS 摸底 · 12/20 配对 p2】跨日 B1b 中，p2 单对稳态 RSS 增幅为 HW −0.11% vs VM +137.53%（S3 三对中位数 −0.11%，明细 [+17.73, −0.11, −10.36]%）；写入期采样峰值增幅 HW +32.59% vs VM +137.53%。VM 凭借按天索引跨日冷查大幅改善（12/19 三对中位 −55.1%/−11.8%/−16.4%）；冷跑配置不对等（VM 启用 -search.disableCache），Q3 ~5.59% 为已知窗口语义差（同引擎 1×/10× 均无超容差差异）。正式发布前须替换为 Linux 真机复测数据。",
      groups: [
        { label: "10× 历史稳态 RSS 增幅（p2 单对，有符号零轴，越低越好）", signed: true, min: -20, max: 180, rows: [
          { name: "Hourwing S3 (p2)", val: -0.11, text: "−0.11%", vm: false },
          { name: "VM (p2)", val: 137.53, text: "+137.53%", vm: true }
        ]},
        { label: "10× 写入期采样峰值 RSS 增幅（p2 单对，有符号零轴，越低越好）", signed: true, min: -20, max: 180, rows: [
          { name: "Hourwing S3 (p2)", val: 32.59, text: "+32.59%", vm: false },
          { name: "VM (p2)", val: 137.53, text: "+137.53%", vm: true }
        ]},
        { label: "Q1 点查冷 P99（ms，12/20 p2，非清 OS 页缓存）", signed: false, max: 90, rows: [
          { name: "Hourwing S3 (p2)", val: 8.93, text: "8.93 ms", vm: false },
          { name: "VM (p2)", val: 9.78, text: "9.78 ms", vm: true }
        ]},
        { label: "Q2 5m 最大值冷 P99（ms，12/20 p2）", signed: false, max: 90, rows: [
          { name: "Hourwing S3 (p2)", val: 30.92, text: "30.92 ms", vm: false },
          { name: "VM (p2)", val: 54.97, text: "54.97 ms", vm: true }
        ]},
        { label: "Q3 范围 5m rate 冷 P99（ms，12/20 p2；跨引擎语义差 ~5.59%）", signed: false, max: 90, rows: [
          { name: "Hourwing S3 (p2)", val: 30.70, text: "30.70 ms", vm: false },
          { name: "VM (p2)", val: 64.32, text: "64.32 ms", vm: true }
        ]}
      ]
    }
  },
  en: {
    same: {
      note: "[macOS Dev Baseline · 12/20 Pair p2] Under same-day churn (B1a), pair p2 steady RSS growth was HW −9.03% vs. VM +164.72% (Hourwing S3 3-pair median: +7.06%, per-pair [+9.68, −9.03, +7.06]%); ingest-phase sampled peak RSS growth was HW +28.84% vs. VM +164.72%. Cold runs pass -search.disableCache to VM with no equivalent toggle on Hourwing, so latencies are reported as observations rather than an apples-to-apples claim. The ~5.59% Q3 cross-engine delta reflects known Prometheus strict-window vs. MetricsQL lookbehind-sample semantics (same-engine 1× vs. 10× stayed within tolerance: exact digest match on HW, ~4–6×10⁻¹⁶ float rounding on VM). All figures await Linux bare-metal re-measurement.",
      groups: [
        { label: "10× history steady RSS growth (p2 pair, signed zero axis, lower is better)", signed: true, min: -20, max: 180, rows: [
          { name: "Hourwing S3 (p2)", val: -9.03, text: "−9.03%", vm: false },
          { name: "VM (p2)", val: 164.72, text: "+164.72%", vm: true }
        ]},
        { label: "10× ingest-phase sampled peak RSS growth (p2 pair, signed zero axis, lower is better)", signed: true, min: -20, max: 180, rows: [
          { name: "Hourwing S3 (p2)", val: 28.84, text: "+28.84%", vm: false },
          { name: "VM (p2)", val: 164.72, text: "+164.72%", vm: true }
        ]},
        { label: "Q1 instant point cold P99 (ms, 12/20 p2, process restart without OS cache drop)", signed: false, max: 90, rows: [
          { name: "Hourwing S3 (p2)", val: 8.61, text: "8.61 ms", vm: false },
          { name: "VM (p2)", val: 16.67, text: "16.67 ms", vm: true }
        ]},
        { label: "Q2 5m max_over_time cold P99 (ms, 12/20 p2)", signed: false, max: 90, rows: [
          { name: "Hourwing S3 (p2)", val: 30.73, text: "30.73 ms", vm: false },
          { name: "VM (p2)", val: 72.96, text: "72.96 ms", vm: true }
        ]},
        { label: "Q3 3m range 5m rate() cold P99 (ms, 12/20 p2; ~5.59% cross-engine semantics delta)", signed: false, max: 90, rows: [
          { name: "Hourwing S3 (p2)", val: 30.68, text: "30.68 ms", vm: false },
          { name: "VM (p2)", val: 82.87, text: "82.87 ms", vm: true }
        ]}
      ]
    },
    multi: {
      note: "[macOS Dev Baseline · 12/20 Pair p2] Under multi-day churn (B1b), pair p2 steady RSS growth was HW −0.11% vs. VM +137.53% (Hourwing S3 3-pair median: −0.11%, per-pair [+17.73, −0.11, −10.36]%); ingest-phase sampled peak RSS growth was HW +32.59% vs. VM +137.53%. VM's per-day index delivers strong cross-day cold query pruning (12/19 3-pair median −55.1% / −11.8% / −16.4%, zero errors). Cold-run flags are asymmetric (VM uses -search.disableCache) and Q3's ~5.59% delta is a known rate-window semantics difference (same-engine 1× vs. 10× within tolerance). All figures await Linux bare-metal re-measurement.",
      groups: [
        { label: "10× history steady RSS growth (p2 pair, signed zero axis, lower is better)", signed: true, min: -20, max: 180, rows: [
          { name: "Hourwing S3 (p2)", val: -0.11, text: "−0.11%", vm: false },
          { name: "VM (p2)", val: 137.53, text: "+137.53%", vm: true }
        ]},
        { label: "10× ingest-phase sampled peak RSS growth (p2 pair, signed zero axis, lower is better)", signed: true, min: -20, max: 180, rows: [
          { name: "Hourwing S3 (p2)", val: 32.59, text: "+32.59%", vm: false },
          { name: "VM (p2)", val: 137.53, text: "+137.53%", vm: true }
        ]},
        { label: "Q1 instant point cold P99 (ms, 12/20 p2, process restart without OS cache drop)", signed: false, max: 90, rows: [
          { name: "Hourwing S3 (p2)", val: 8.93, text: "8.93 ms", vm: false },
          { name: "VM (p2)", val: 9.78, text: "9.78 ms", vm: true }
        ]},
        { label: "Q2 5m max_over_time cold P99 (ms, 12/20 p2)", signed: false, max: 90, rows: [
          { name: "Hourwing S3 (p2)", val: 30.92, text: "30.92 ms", vm: false },
          { name: "VM (p2)", val: 54.97, text: "54.97 ms", vm: true }
        ]},
        { label: "Q3 3m range 5m rate() cold P99 (ms, 12/20 p2; ~5.59% cross-engine semantics delta)", signed: false, max: 90, rows: [
          { name: "Hourwing S3 (p2)", val: 30.70, text: "30.70 ms", vm: false },
          { name: "VM (p2)", val: 64.32, text: "64.32 ms", vm: true }
        ]}
      ]
    }
  }
};

function svgEl(tag, attrs, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

function buildBarRow(g, r) {
  const row = document.createElement("div");
  row.className = "bar-row";

  const nameEl = document.createElement("span");
  nameEl.textContent = r.name;

  const svg = svgEl("svg", {
    class: "bar-svg",
    viewBox: "0 0 400 14",
    preserveAspectRatio: "none",
    "aria-hidden": "true",
  });
  svg.append(svgEl("rect", { x: 0, y: 1, width: 400, height: 12, rx: 6, fill: "#f2f2ef" }));

  const fill = r.vm ? "#b3b5ba" : (r.val < 0 ? "#244b7f" : "#2f5d9a");
  if (g.signed) {
    const span = g.max - g.min;
    const zeroX = ((0 - g.min) / span) * 400;
    const rawW = (Math.abs(r.val) / span) * 400;
    const visW = r.val === 0 ? 0 : Math.max(2.5, Math.min(400, rawW));
    if (r.val < 0) {
      const leftX = Math.max(0, zeroX - visW);
      const drawW = zeroX - leftX;
      svg.append(svgEl("rect", {
        "data-role": "bar",
        "data-sign": "neg",
        x: leftX.toFixed(2),
        y: 1,
        width: drawW.toFixed(2),
        height: 12,
        rx: 2,
        fill,
      }));
    } else if (r.val > 0) {
      const drawW = Math.min(400 - zeroX, visW);
      svg.append(svgEl("rect", {
        "data-role": "bar",
        "data-sign": "pos",
        x: zeroX.toFixed(2),
        y: 1,
        width: drawW.toFixed(2),
        height: 12,
        rx: 2,
        fill,
      }));
    }
    svg.append(svgEl("line", {
      "data-role": "zero",
      x1: zeroX.toFixed(2),
      y1: 0,
      x2: zeroX.toFixed(2),
      y2: 14,
      stroke: "#7b7e85",
      "stroke-width": 1.5,
      "vector-effect": "non-scaling-stroke",
    }));
  } else {
    const barW = Math.min(400, Math.max(0, (r.val / g.max) * 400));
    svg.append(svgEl("rect", {
      "data-role": "bar",
      "data-sign": "pos",
      x: 0,
      y: 1,
      width: (r.val === 0 ? 0 : Math.max(2, barW)).toFixed(2),
      height: 12,
      rx: 3,
      fill,
    }));
  }

  const valEl = document.createElement("span");
  valEl.className = "bar-val";
  valEl.textContent = r.text;

  row.append(nameEl, svg, valEl);
  return row;
}

function buildAxisRow(g) {
  const row = document.createElement("div");
  row.className = "axis-row";
  const leftPad = document.createElement("span");
  const rightPad = document.createElement("span");

  const span = g.max - g.min;
  const zeroPct = Math.round(((0 - g.min) / span) * 100);
  const track = document.createElement("div");
  track.className = "axis-track";
  track.dataset.zeroPct = String(zeroPct);
  track.setAttribute("aria-hidden", "true");

  const minTick = document.createElement("span");
  minTick.className = "axis-tick min";
  minTick.textContent = g.min + "%";

  const zeroTick = document.createElement("span");
  zeroTick.className = "axis-tick zero zero-" + zeroPct;
  zeroTick.textContent = "0%";

  const maxTick = document.createElement("span");
  maxTick.className = "axis-tick max";
  maxTick.textContent = "+" + g.max + "%";

  track.append(minTick, zeroTick, maxTick);
  row.append(leftPad, track, rightPad);
  return row;
}

const barHost = byId("vis-bars");
const barNote = byId("vis-note");
const chooserBtns = document.querySelectorAll(".chooser button");

if (barHost && barNote && chooserBtns.length > 0) {
  const langAttr = document.documentElement.dataset.lang || document.querySelector("main")?.dataset.lang || "en";
  const dataset = CHART_DATA[langAttr === "zh" ? "zh" : "en"];

  const renderChart = mode => {
    chooserBtns.forEach(btn => btn.setAttribute("aria-pressed", String(btn.dataset.mode === mode)));
    const active = dataset[mode] || dataset.same;
    const frag = document.createDocumentFragment();
    for (const group of active.groups) {
      const box = document.createElement("div");
      box.className = "bar-group";
      const lbl = document.createElement("div");
      lbl.className = "lbl";
      lbl.textContent = group.label;
      box.append(lbl);
      for (const row of group.rows) {
        box.append(buildBarRow(group, row));
      }
      if (group.signed) {
        box.append(buildAxisRow(group));
      }
      frag.append(box);
    }
    barHost.replaceChildren(frag);
    barNote.textContent = active.note;
  };

  chooserBtns.forEach(btn => btn.addEventListener("click", () => renderChart(btn.dataset.mode)));
  renderChart("same");
}

document.querySelectorAll(".viz-card").forEach(card => {
  const tabs = card.querySelectorAll(".viz-tabs button");
  const panes = card.querySelectorAll(".viz-pane");
  tabs.forEach(btn => btn.addEventListener("click", () => {
    const key = btn.dataset.pane;
    tabs.forEach(t => t.setAttribute("aria-pressed", String(t.dataset.pane === key)));
    panes.forEach(p => p.classList.toggle("active", p.dataset.pane === key));
  }));
});

// Arrow-key movement inside segmented controls (Figure tabs, chart chooser).
// Each group keeps aria-pressed buttons; arrows move focus and activate.
document.querySelectorAll(".viz-tabs, .chooser").forEach(group => {
  group.addEventListener("keydown", event => {
    const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    const buttons = Array.from(group.querySelectorAll("button"));
    const index = buttons.indexOf(document.activeElement);
    if (index < 0) return;
    let next = null;
    if (event.key in keys) next = (index + keys[event.key] + buttons.length) % buttons.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = buttons.length - 1;
    if (next === null) return;
    event.preventDefault();
    buttons[next].focus();
    buttons[next].click();
  });
});

const reduceMotion = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const articleLang = document.documentElement.dataset.lang === "zh" ? "zh" : "en";

// Shareable section anchors. The "#" glyph is drawn by CSS, so headings keep
// their text content; copy feedback is a data attribute plus a live region.
function initHeadingAnchors() {
  const main = document.querySelector("main.article-main");
  if (!main) return;
  const zh = articleLang === "zh";
  const status = document.createElement("p");
  status.className = "sr-only";
  status.setAttribute("role", "status");
  status.id = "anchor-status";
  document.body.append(status);
  main.querySelectorAll("section[id] > h2, article.story-card[id] > h3").forEach(heading => {
    const host = heading.parentElement;
    const id = host.id;
    if (!id || heading.querySelector(".heading-anchor")) return;
    const anchor = document.createElement("a");
    anchor.className = "heading-anchor";
    anchor.href = "#" + id;
    anchor.setAttribute("aria-label", zh ? "复制本节链接" : "Copy link to this section");
    anchor.dataset.tip = zh ? "链接已复制" : "Link copied";
    anchor.addEventListener("click", async event => {
      event.preventDefault();
      history.replaceState(null, "", "#" + id);
      host.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
      const url = location.origin + location.pathname + "#" + id;
      let copied = false;
      try {
        await navigator.clipboard.writeText(url);
        copied = true;
      } catch {}
      clearTimeout(anchor.resetCopied);
      anchor.dataset.copied = copied ? "true" : "false";
      status.textContent = copied ? anchor.dataset.tip : "";
      anchor.resetCopied = setTimeout(() => {
        delete anchor.dataset.copied;
        status.textContent = "";
      }, 1800);
    });
    heading.append(anchor);
  });
}

// Right-hand TOC scroll-spy: an IntersectionObserver wakes a rAF-throttled
// position check, so the highlight follows the section whose heading most
// recently crossed the reading line. Only classes and aria-current change.
function initScrollSpy() {
  const entries = Array.from(document.querySelectorAll("nav.article-toc a[href^='#']"), link => ({
    link,
    target: document.getElementById(decodeURIComponent(link.hash.slice(1))),
  })).filter(entry => entry.target);
  if (entries.length === 0) return;
  const readingLine = 140;
  let current = null;
  const setActive = link => {
    if (link === current) return;
    current = link;
    for (const entry of entries) {
      const on = entry.link === link;
      entry.link.classList.toggle("is-active", on);
      if (on) entry.link.setAttribute("aria-current", "location");
      else entry.link.removeAttribute("aria-current");
    }
  };
  const compute = () => {
    const doc = document.documentElement;
    if (window.scrollY > 0 && window.innerHeight + window.scrollY >= doc.scrollHeight - 4) {
      setActive(entries[entries.length - 1].link);
      return;
    }
    let active = entries[0];
    for (const entry of entries) {
      if (entry.target.getBoundingClientRect().top - readingLine <= 0) active = entry;
      else break;
    }
    setActive(active.link);
  };
  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      compute();
    });
  };
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(schedule, { rootMargin: "-" + readingLine + "px 0px -40% 0px" });
    entries.forEach(entry => observer.observe(entry.target));
  }
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule, { passive: true });
  compute();
}

initHeadingAnchors();
initScrollSpy();

let openedForPrint = [];
window.addEventListener("beforeprint", () => {
  openedForPrint = Array.from(document.querySelectorAll("details")).filter(d => !d.open);
  openedForPrint.forEach(d => { d.open = true; });
});
window.addEventListener("afterprint", () => {
  openedForPrint.forEach(d => { d.open = false; });
  openedForPrint = [];
});

const printBtn = byId("print");
if (printBtn) {
  printBtn.addEventListener("click", () => window.print());
}

"use strict";

const byId = id => document.getElementById(id);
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

renderSiteFilings(byId("site-filings"), location.hostname);
const languageKey = "hourwing_lang_pref";
const explicitLang = new URLSearchParams(location.search).get("lang");
let lang = explicitLang;
if (lang === "en" || lang === "zh") {
  try { localStorage.setItem(languageKey, lang); } catch {}
} else {
  try { lang = localStorage.getItem(languageKey); } catch {}
  if (lang !== "en" && lang !== "zh") lang = "en";
}

const translations = Array.from(document.querySelectorAll("[data-zh]"), node => ({
  node, en: node.textContent, zh: node.dataset.zh
}));

function translate(persist = false) {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  for (const item of translations) item.node.textContent = item[lang];
  document.querySelectorAll('a[data-blog-link], .site-nav a[href="/blog/"], .site-nav a[href="/blog/zh/"]').forEach(link => {
    link.setAttribute("href", lang === "zh" ? "/blog/zh/" : "/blog/");
  });
  document.querySelectorAll("a[data-blog-post]").forEach(link => {
    const slug = link.dataset.blogPost;
    if (/^[a-z0-9-]+$/.test(slug)) link.setAttribute("href", (lang === "zh" ? "/blog/zh/" : "/blog/") + slug + "/");
  });
  const toggle = document.querySelector(".lang-btn");
  toggle.textContent = lang === "zh" ? "EN" : "中文";
  toggle.setAttribute("aria-label", lang === "zh" ? "Switch to English" : "切换到中文");
  if (persist) {
    try { localStorage.setItem(languageKey, lang); } catch {}
    const url = new URL(location.href);
    if (url.searchParams.has("lang")) {
      url.searchParams.set("lang", lang);
      history.replaceState(null, "", url);
    }
  }
  if (typeof window !== "undefined" && window.HourwingClusterComparison) {
    window.HourwingClusterComparison.setLanguage(lang);
  }
  render();
}

document.querySelector(".lang-btn").addEventListener("click", () => {
  lang = lang === "en" ? "zh" : "en";
  translate(true);
});

async function copyCommand(button, target, live) {
  const text = target.textContent;
  const zh = lang === "zh";
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    const selection = window.getSelection();
    selection.selectAllChildren(target);
    try { copied = document.execCommand("copy"); } catch {}
    if (copied) selection.removeAllRanges();
  }
  const label = button.querySelector("span");
  const message = copied ? (zh ? "已复制" : "Copied") : (zh ? "请手动复制" : "Select and copy");
  label.textContent = message;
  live.textContent = message;
  clearTimeout(button.resetLabel);
  button.resetLabel = setTimeout(() => {
    label.textContent = lang === "zh" ? "复制" : "Copy";
    live.textContent = "";
  }, 2000);
}

const simulation = byId("simulate");
function render() {
  const offline = simulation.getAttribute("aria-pressed") === "true";
  const zh = lang === "zh";
  document.title = zh ? "Hourwing · 开源时序数据库" : "Hourwing · Open source time series database";
  byId("architecture").classList.toggle("offline", offline);
  byId("architecture").dataset.state = offline ? "refused" : "ok";
  byId("ack-code").textContent = offline ? "HTTP 503" : "HTTP 204";
  byId("ack-status").textContent = offline
    ? (zh ? "503 · 无法确认双副本写入，已拒绝" : "503 · Refused: second replica can’t sync its log")
    : (zh ? "204 · 两份日志均已落盘" : "204 · Both logs synced");
}

simulation.addEventListener("click", () => {
  simulation.setAttribute("aria-pressed", String(simulation.getAttribute("aria-pressed") !== "true"));
  render();
});
document.querySelectorAll("[data-step]").forEach(button => {
  button.addEventListener("click", () => {
    const step = button.dataset.step;
    document.querySelectorAll("[data-step]").forEach(item => {
      item.setAttribute("aria-pressed", String(button === item));
    });
    document.querySelectorAll("[data-command], [data-tip]").forEach(item => {
      item.hidden = (item.dataset.command || item.dataset.tip) !== step;
    });
    const copy = document.querySelector(".copy-btn");
    clearTimeout(copy.resetLabel);
    copy.querySelector("span").textContent = lang === "zh" ? "复制" : "Copy";
    byId("copy-note").textContent = "";
  });
});
document.querySelector(".copy-btn").addEventListener("click", event => {
  copyCommand(event.currentTarget, document.querySelector("[data-command]:not([hidden]) code"), byId("copy-note"));
});
translate();
if (typeof window !== "undefined" && window.HourwingClusterComparison) {
  window.HourwingClusterComparison.init({
    lang,
    surface: "home",
    comparisonEl: byId("cluster-comparison-root"),
    archiveEl: byId("historical-archive-root"),
  });
}

// A decorative landscape of stacked signals. Draw once per size, with no
// continuous animation loop or dependency on the benchmark data.
function drawLandscape(canvas) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const scale = canvas.clientWidth < 1600 ? 2 : 1;
  canvas.width = canvas.clientWidth * scale;
  canvas.height = canvas.clientHeight * scale;
  ctx.scale(canvas.width / 920, canvas.height / 500);

  const { sin, cos, exp } = Math;
  const peak = (x, center, width) => exp(-(((x - center) / width) ** 2));
  function height(x, z) {
    const u = x + 52 * sin(6 * z) - 35 * cos(x / 70 + 4 * z);
    const ripple = sin(u / 24 + z * 7) + .44 * sin(u / 11 - z * 4) + .2 * cos(u / 5 + z * 5);
    const hills = 239 * peak(u, 593, 112) * peak(z, .32, .23)
      + 144 * peak(u, 850, 112) * peak(z, .08, .19)
      + 133 * peak(u, 365, 97) * peak(z, .49, .24)
      + 175 * peak(u, 795, 118) * peak(z, .62, .25)
      + 79 * peak(u, 592, 120) * peak(z, .8, .2);
    return 240 + 306 * z + 32 * sin(u / 105 + z * 7) - hills * (1 + .04 * ripple) + 4 * ripple;
  }
  ctx.fillStyle = "#518f7840";
  for (let x = 0; x < 920; x += 18) {
    for (let y = 12; y < 500; y += 18) ctx.fillRect(x, y, 1.25, 1.25);
  }
  const rows = Math.min(96, Math.round(canvas.clientHeight / 4.8));
  for (let i = 0; i <= rows; i++) {
    const z = i / rows;
    const path = new Path2D();
    for (let x = -2; x <= 922; x += 2) path.lineTo(x, height(x, z));
    const shade = ctx.createLinearGradient(0, 80 + 250 * z, 0, 490);
    shade.addColorStop(0, "#ebfae8");
    shade.addColorStop(1, "#daf1dc");
    ctx.fillStyle = shade;
    const body = new Path2D(path);
    body.lineTo(922, 550);
    body.lineTo(-2, 550);
    ctx.fill(body);
    ctx.lineWidth = (1 + z * .7) * 96 / rows;
    ctx.strokeStyle = 'hsla(' + (157 + z * 9) + ', 88%, ' + (43 - z * 27) + '%, ' + Math.min(.98, .2 + z * 1.4) + ')';
    ctx.stroke(path);
  }
  for (const [x, z] of [[345, .41], [523, .24], [702, .57], [849, .09]]) {
    const y = height(x, z);
    ctx.beginPath();
    ctx.moveTo(x, 40);
    ctx.lineTo(x, y);
    ctx.strokeStyle = "#12624f65";
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.save();
    ctx.translate(x, y);
    const size = 5 + 2000 / canvas.clientWidth;
    ctx.scale(size / 6, size / 6 * canvas.clientWidth / canvas.clientHeight * 500 / 920);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = "#f6ac22";
    ctx.strokeStyle = "#fffef6";
    ctx.lineWidth = 2;
    ctx.fillRect(-6, -6, 12, 12);
    ctx.strokeRect(-6, -6, 12, 12);
    ctx.restore();
  }
  const fade = ctx.createLinearGradient(0, 0, 920, 0);
  fade.addColorStop(0, "transparent");
  fade.addColorStop(.24, "#0002");
  fade.addColorStop(.47, "#000");
  ctx.globalCompositeOperation = "destination-in";
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 920, 500);
}
const landscape = byId("landscape");
new ResizeObserver(() => drawLandscape(landscape)).observe(landscape);

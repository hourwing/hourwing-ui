const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

for (const source of [path.join(__dirname, "console.js"), ...process.argv.slice(2)]) {
  const sandbox = { document: { addEventListener() {} } };
  vm.runInNewContext(fs.readFileSync(source, "utf8"), sandbox, { filename: source });
  const replica = { secondary_node: 3, secondary_healthy: true, primary_committed_seq: 26, secondary_committed_seq: 26 };
  const state = (changes) => sandbox.secondaryState({ ...replica, ...changes });
  assert.equal(state({}), "Unknown");
  assert.equal(state({ secondary_caught_up: false }), "Interim");
  assert.equal(state({ secondary_caught_up: false, secondary_backfill_started: true }), "Backfilling");
  assert.equal(state({ secondary_caught_up: true, secondary_committed_seq: 25 }), "Catching up");
  assert.equal(state({ secondary_caught_up: true, secondary_healthy: false }), "Down");
  assert.equal(state({ secondary_node: null }), "Missing");
  assert.equal(state({ secondary_caught_up: true }), "Synced");
  const pair = { ...replica, primary_node: 1, primary_lease_valid: true, primary_healthy: true,
    primary_caught_up: true, secondary_caught_up: true };
  assert.equal(sandbox.pairState(pair), "ok");
  for (const missing of ["primary_lease_valid", "primary_healthy", "primary_caught_up",
    "secondary_healthy", "secondary_caught_up", "primary_committed_seq", "secondary_committed_seq"]) {
    assert.equal(sandbox.pairState({ ...pair, [missing]: undefined }), "unknown", missing);
  }
  const unknown = { ...pair, primary_caught_up: undefined, secondary_caught_up: undefined };
  assert.equal(sandbox.selectTablets([unknown], "", true, 0).total, 0);
  for (const base of [pair, unknown]) {
    for (const seq of [25, 27]) {
      const different = { ...base, secondary_committed_seq: seq };
      assert.equal(sandbox.pairState(different), "different");
      assert.equal(sandbox.selectTablets([different], "", true, 0).total, 1);
      assert.equal(sandbox.pairState({ ...different, primary_lease_valid: false }), "issue");
    }
  }
  for (const issue of [{ primary_node: pair.secondary_node }, { primary_node: null }, { secondary_node: null },
    { primary_lease_valid: false }, { primary_healthy: false }, { secondary_healthy: false },
    { primary_caught_up: false }, { secondary_caught_up: false }]) {
    assert.equal(sandbox.pairState({ ...unknown, ...issue }), "issue", JSON.stringify(issue));
  }
  const single = { ...pair, secondary_node: null, secondary_healthy: null,
    secondary_caught_up: null, secondary_committed_seq: null };
  assert.equal(sandbox.replicationFactor({}), 2);
  assert.equal(sandbox.replicationFactor({ replication_factor: 1 }), 1);
  assert.equal(sandbox.pairState(single), "issue");
  assert.equal(sandbox.pairState(single, 1), "ok");
  assert.equal(sandbox.pairState({ ...single, primary_committed_seq: null }, 1), "unknown");
  for (const key of ["primary_healthy", "primary_lease_valid", "primary_caught_up"]) {
    assert.equal(sandbox.pairState({ ...single, [key]: false }, 1), "issue");
    assert.equal(sandbox.pairState({ ...single, [key]: null }, 1), "unknown");
  }
  assert.equal(sandbox.selectTablets([single], "", true, 0, 1).total, 0);
  assert.equal(sandbox.selectTablets([single], "", true, 0, 2).total, 1);
  const tablets = Array.from({ length: 62 }, (_, tablet_id) => ({ ...pair, tablet_id }));
  tablets[37].secondary_caught_up = false;
  assert.equal(sandbox.selectTablets(tablets, "", false, 3).current, 2);
  assert.equal(sandbox.selectTablets(tablets, "", false, 2).items.length, 14);
  assert.equal(sandbox.selectTablets(tablets, "", true, 1).items[0].tablet_id, 37);
  assert.equal(sandbox.selectTablets(tablets, "3", false, 0).total, 1);
  assert.equal(sandbox.selectTablets(tablets, "3", true, 0).total, 0);
  const value = [5, "6"];
  assert.equal(sandbox.queryRows({ resultType: "scalar", result: value })[0].value, value);
  assert.throws(() => sandbox.queryRows({ resultType: "vector" }));
  assert.equal(sandbox.repairSummary({}), "");
  const repair = { backfill_slices: 2, backfill_rows: 52000, backfill_bytes: 110700838,
    last_backfill_success_ms: 1797048000000,
    last_backfill_failure: { timestamp_ms: 1797047000000, tablet: 7, sources: { 1: "export", 2: "rpc" } } };
  const detail = sandbox.repairSummary({ node_id: 3, repair });
  assert.match(detail, /52,000/);
  assert.match(detail, /Last success|最近成功/);
  assert.match(detail, /Tablet #7.*node-1 \(export\).*node-2 \(rpc\)/);
  const govSample = {
    top_tenants: [{ tenant: "acme", active_series: 60, new_series: 40, new_series_per_sec: 0.44, products: 2 }],
    top_products: [{ product: "acme:payments", active_series: 40, new_series: 30, new_series_per_sec: 0.33,
      quota: { max_active_series: 1000, active_utilization_pct: 4.0 } }],
    top_metrics: [{ metric: "http_requests_total", product: "acme:payments", active_series: 40, new_series: 30, new_series_per_sec: 0.33 }],
    top_labels: [{ label: "pod", active_series: 40, new_series: 30, new_series_per_sec: 0.33, distinct_new_values: 30 }],
  };
  assert.equal(sandbox.selectGovernanceRows(govSample, "top_tenants")[0].name, "acme");
  assert.equal(sandbox.selectGovernanceRows(govSample, "top_products")[0].extra, "4.0% / 1,000");
  assert.equal(sandbox.selectGovernanceRows(govSample, "top_metrics")[0].extra, "acme:payments");
  assert.equal(sandbox.selectGovernanceRows(govSample, "top_labels")[0].extra, "30");

  // W8(a) independent rate ranking + legacy API compatibility (missing *_by_rate / coverage)
  const govRateSample = {
    ...govSample,
    top_tenants_by_rate: [{ tenant: "red", active_series: 12, new_series: 17, new_series_per_sec: 0.057, products: 2 }],
    top_products_by_rate: [{ product: "red:edge", active_series: 12, new_series: 10, new_series_per_sec: 0.033,
      quota: { max_active_series: 1000, active_utilization_pct: 1.2 } }],
    top_metrics_by_rate: [{ metric: "hits", product: "red:edge", active_series: 12, new_series: 10, new_series_per_sec: 0.033 }],
    top_labels_by_rate: [{ label: "env", active_series: 12, new_series: 20, new_series_per_sec: 0.067, distinct_new_values: 1 }],
  };
  assert.equal(sandbox.selectGovernanceRows(govRateSample, "top_tenants", "rate")[0].name, "red");
  assert.equal(sandbox.selectGovernanceRows(govRateSample, "top_products", "rate")[0].name, "red:edge");
  assert.equal(sandbox.selectGovernanceRows(govRateSample, "top_metrics", "rate")[0].name, "hits");
  assert.equal(sandbox.selectGovernanceRows(govRateSample, "top_labels", "rate")[0].name, "env");
  // Legacy backend without *_by_rate must NOT fake rate Top-N from active-truncated rows
  assert.equal(sandbox.selectGovernanceRows(govSample, "top_products", "rate").length, 0);
  assert.equal(sandbox.hasRateRanking(govRateSample, "top_products"), true);
  assert.equal(sandbox.hasRateRanking(govSample, "top_products"), false);
  // Coverage status classification (complete / current_minute_in_progress / history_gap / baseline_incomplete / partial_nodes / unknown / legacy null)
  assert.equal(sandbox.governanceCoverageStatus({ partial: false, coverage: { coverage_status: "current_minute_in_progress" } }), "current_minute_in_progress");
  assert.equal(sandbox.governanceCoverageStatus({ partial: true, coverage: { coverage_status: "partial_nodes" } }), "partial_nodes");
  assert.equal(sandbox.governanceCoverageStatus({ partial: false }), null);

  // Real RC6 (bafe8aeb) legacy backend payloads verbatim (preserving original totals & coverage fields, no coverage_status):
  // 1. 5m continuous window (oldreal.json): continuous_since_ms <= bucket_start_ms, baseline_complete=true, window_complete=false only because current minute is still open.
  const rc6Continuous5m = {
    enabled: true,
    partial: false,
    window_seconds: 300,
    totals: {
      active_series: 8,
      attributed_new_series: 0,
      incomplete_new_series: 0,
      initial_new_series: 0,
      new_series_in_window: 0,
      new_series_per_sec: 0.0,
      no_baseline_new_series: 0,
      overflow_active_series: 0,
      pure_churn_attributed_new_series: 0,
      recombination_new_series: 0,
      sketch_bytes: 1486,
      tracked_schemas: 2,
    },
    coverage: {
      as_of_ms: 1798094343000,
      baseline_complete: true,
      bucket_start_ms: 1798094100000,
      continuous_since_ms: 1798094069736,
      coverage_ratio: 0.81,
      covered_seconds: 243,
      effective_start_ms: 1798094100000,
      requested_window_seconds: 300,
      window_complete: false,
    },
    churn_attribution: { by_label: [], by_product_label: [], initial_distribution: [], pure_churn_by_label: [] },
    top_tenants: [{ tenant: "q", active_series: 8, new_series: 0, new_series_per_sec: 0.0, products: 1 }],
    top_products: [{ product: "q:old", tenant: "q", active_series: 8, new_series: 0, new_series_per_sec: 0.0, quota: { active_utilization_pct: 0.0, max_active_series: 2000000 } }],
    top_metrics: [{ metric: "old", product: "q:old", tenant: "q", active_series: 8, new_series: 0, new_series_per_sec: 0.0 }],
    top_labels: [{ label: "pod", active_series: 8, new_series: 0, new_series_per_sec: 0.0, distinct_new_values: 0 }],
  };
  assert.equal(
    sandbox.governanceCoverageStatus(rc6Continuous5m),
    "current_minute_in_progress",
    "RC6 5m continuous open-minute window must NOT be classified as history_gap"
  );
  // Boundary seconds (:00 -> 240s, :59 -> 299s, and 1m window at :00 -> 0s)
  assert.equal(sandbox.governanceCoverageStatus({
    ...rc6Continuous5m,
    coverage: { ...rc6Continuous5m.coverage, as_of_ms: 1798094340000, covered_seconds: 240, coverage_ratio: 0.8 },
  }), "current_minute_in_progress");
  assert.equal(sandbox.governanceCoverageStatus({
    ...rc6Continuous5m,
    coverage: { ...rc6Continuous5m.coverage, as_of_ms: 1798094399000, covered_seconds: 299, coverage_ratio: 0.997 },
  }), "current_minute_in_progress");
  assert.equal(sandbox.governanceCoverageStatus({
    ...rc6Continuous5m,
    window_seconds: 60,
    coverage: {
      as_of_ms: 1798094340000,
      baseline_complete: true,
      bucket_start_ms: 1798094340000,
      continuous_since_ms: 1798094069736,
      coverage_ratio: 0.0,
      covered_seconds: 0,
      effective_start_ms: 1798094340000,
      requested_window_seconds: 60,
      window_complete: false,
    },
  }), "current_minute_in_progress");

  // 2. Real RC6 5m genuine startup history gap (oldstart.json verbatim): continuous_since_ms > bucket_start_ms
  const rc6StartupGap5m = {
    ...rc6Continuous5m,
    totals: { ...rc6Continuous5m.totals, attributed_new_series: 8, initial_new_series: 8, new_series_in_window: 8, new_series_per_sec: 0.027, no_baseline_new_series: 8 },
    coverage: {
      as_of_ms: 1798094071000,
      baseline_complete: false,
      bucket_start_ms: 1798093800000,
      continuous_since_ms: 1798094069736,
      coverage_ratio: 0.003,
      covered_seconds: 1,
      effective_start_ms: 1798094069736,
      requested_window_seconds: 300,
      window_complete: false,
    },
  };
  assert.equal(sandbox.governanceCoverageStatus(rc6StartupGap5m), "history_gap");

  // 3. Legacy continuous history but baseline_complete=false (memory budget / backfill gap) -> baseline_incomplete
  assert.equal(sandbox.governanceCoverageStatus({
    ...rc6Continuous5m,
    coverage: { ...rc6Continuous5m.coverage, baseline_complete: false },
  }), "baseline_incomplete");

  // 4. Legacy partial nodes (with or without coverage / coverage_status) -> partial_nodes
  assert.equal(sandbox.governanceCoverageStatus({ partial: true }), "partial_nodes");
  assert.equal(sandbox.governanceCoverageStatus({
    ...rc6Continuous5m,
    partial: true,
    failure_reasons: { unsupported: 1 },
  }), "partial_nodes");
  assert.equal(sandbox.governanceCoverageStatus({
    ...rc6Continuous5m,
    partial: false,
    active_only_fallback_nodes: 1,
  }), "partial_nodes");

  // 5. Legacy complete window
  assert.equal(sandbox.governanceCoverageStatus({
    ...rc6Continuous5m,
    coverage: { ...rc6Continuous5m.coverage, covered_seconds: 300, coverage_ratio: 1.0, window_complete: true, baseline_complete: true },
  }), "complete");

  // 6. Legacy unknown (missing continuous_since_ms or contradictory covered_seconds > 60s short) -> unknown (NOT complete, NOT history_gap)
  assert.equal(sandbox.governanceCoverageStatus({
    ...rc6Continuous5m,
    coverage: {
      as_of_ms: 1798094343000,
      baseline_complete: true,
      bucket_start_ms: 1798094100000,
      coverage_ratio: 0.81,
      covered_seconds: 243,
      effective_start_ms: 1798094100000,
      requested_window_seconds: 300,
      window_complete: false,
    },
  }), "unknown");
  assert.equal(sandbox.governanceCoverageStatus({
    ...rc6Continuous5m,
    coverage: { ...rc6Continuous5m.coverage, as_of_ms: 1798094220000, covered_seconds: 120, coverage_ratio: 0.4 },
  }), "unknown");
  assert.equal(sandbox.governanceCoverageStatus({
    partial: false,
    coverage: { window_complete: false, baseline_complete: true },
  }), "unknown");

  // Render-level verification of notices & incompleteView for legacy continuous, history_gap, baseline_incomplete, and unknown
  const makeNode = (tag) => {
    const node = {
      tag,
      dataset: {},
      attrs: {},
      children: [],
      hidden: true,
      textContent: "",
      setAttribute(name, value) { this.attrs[name] = String(value); },
      append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = [...items]; },
    };
    return node;
  };
  const domById = new Map([
    ["gov-notice", makeNode("div")],
    ["gov-kpi-grid", makeNode("div")],
    ["gov-churn-tbody", makeNode("tbody")],
    ["gov-sources-tbody", makeNode("tbody")],
    ["gov-sources-extra-th", makeNode("th")],
  ]);
  sandbox.document.getElementById = (id) => domById.get(id) || makeNode("div");
  sandbox.document.querySelectorAll = () => [];
  sandbox.document.createElement = makeNode;
  sandbox.document.createTextNode = (text) => ({ tag: "#text", text });

  const renderNoticeFor = (payload, lang) => {
    vm.runInNewContext(`activeLang = ${JSON.stringify(lang)}; govRankMode = "active"; govDim = "top_products";`, sandbox);
    sandbox.renderGovernance(payload);
    return {
      hidden: domById.get("gov-notice").hidden,
      notice: domById.get("gov-notice").textContent,
      churnCell: domById.get("gov-churn-tbody").children[0]?.children[0]?.textContent || "",
    };
  };
  // Continuous RC6 5m -> open minute notice, NO false history gap, NO false "incomplete data" churn cell
  for (const lang of ["en", "zh"]) {
    const out = renderNoticeFor(rc6Continuous5m, lang);
    assert.equal(out.hidden, false);
    assert.match(out.notice, lang === "en" ? /no history gap/ : /无历史缺失/);
    assert.doesNotMatch(out.notice, lang === "en" ? /history missing/ : /重启、接管或启动前历史缺失/);
    assert.match(out.churnCell, lang === "en" ? /No churning labels detected/ : /当前窗口内无新增序列变化/);
  }
  // Genuine RC6 startup gap -> MUST show history missing AND preserve Attribution gap from original totals
  for (const lang of ["en", "zh"]) {
    const out = renderNoticeFor(rc6StartupGap5m, lang);
    assert.equal(out.hidden, false);
    assert.match(out.notice, lang === "en" ? /history missing/ : /重启、接管或启动前历史缺失/);
    assert.match(out.notice, lang === "en" ? /8 without baseline/ : /8 条无基线/);
  }
  // Unknown legacy payload -> MUST show unknown notice AND mark churn unverified (never fake complete)
  const rc6Unknown = { ...rc6Continuous5m, coverage: { window_complete: false, baseline_complete: true, coverage_ratio: 0.81 } };
  for (const lang of ["en", "zh"]) {
    const out = renderNoticeFor(rc6Unknown, lang);
    assert.equal(out.hidden, false);
    assert.match(out.notice, lang === "en" ? /Coverage status unknown/ : /覆盖状态未知/);
    assert.match(out.churnCell, lang === "en" ? /Incomplete data/ : /数据不完整/);
  }
  // Rate mode on legacy RC6 -> MUST keep honest unsupported notice
  vm.runInNewContext(`activeLang = "en"; govRankMode = "rate"; govDim = "top_products";`, sandbox);
  sandbox.renderGovernance(rc6Continuous5m);
  assert.match(domById.get("gov-sources-tbody").children[0].children[0].textContent, /does not expose independent new-series-rate/);

  // Standalone-only filing & default-en language tests (unconditional for standalone console.js)
  if (source !== path.join(__dirname, "console.js")) {
    continue;
  }

  // Filing helper unit tests (ICP + optional PSB fail-closed behavior)

  assert.equal(sandbox.psbFilingUrl("44030002000001"), "https://beian.mps.gov.cn/#/query/webSearch?code=44030002000001");
  assert.equal(sandbox.psbFilingUrl(" 44030002000001 "), "https://beian.mps.gov.cn/#/query/webSearch?code=44030002000001");
  for (const bad of ["", "abc", "4403-1", "javascript:alert(1)", null, undefined]) {
    assert.equal(sandbox.psbFilingUrl(bad), "", String(bad));
  }

  for (const host of ["127.0.0.1", "localhost", "hourwing.com.evil.example", "not-hourwing.com", ""]) {
    const box = makeNode("div");
    assert.equal(sandbox.renderSiteFilings(box, host), false, host);
    assert.equal(box.hidden, true, host);
    assert.equal(box.children.length, 0, host);
  }

  for (const host of ["hourwing.com", "www.hourwing.com", "HOURWING.COM"]) {
    const box = makeNode("div");
    assert.equal(sandbox.renderSiteFilings(box, host), true, host);
    assert.equal(box.hidden, false, host);
    assert.equal(box.children.length, 2, host);
    const icp = box.children[0];
    assert.equal(icp.dataset.filing, "icp");
    assert.equal(icp.textContent, "粤ICP备2026208134号-1");
    assert.equal(icp.href, "https://beian.miit.gov.cn/");
    assert.equal(icp.target, "_blank");
    assert.equal(icp.rel, "noopener noreferrer");
    assert.equal(icp.lang, "zh-CN");
    const psb = box.children[1];
    assert.equal(psb.dataset.filing, "psb");
    assert.equal(psb.href, "https://beian.mps.gov.cn/#/query/webSearch?code=44030002021539");
    assert.equal(psb.target, "_blank");
    assert.equal(psb.rel, "noopener noreferrer");
    assert.equal(psb.lang, "zh-CN");
    assert.equal(psb.children.length, 2);
    assert.equal(psb.children[0].tag, "img");
    assert.equal(psb.children[0].src, "/brand/mps-beian.png");
    assert.equal(psb.children[0].attrs["aria-hidden"], "true");
    assert.equal(psb.children[1].text, "粤公网安备44030002021539号");
  }

  // Unconfigured PSB renders only ICP without fake/empty PSB links
  const icpOnly = makeNode("div");
  assert.equal(sandbox.renderSiteFilings(icpOnly, "hourwing.com", {
    hosts: ["hourwing.com"],
    icp: { number: "粤ICP备2026208134号-1", url: "https://beian.miit.gov.cn/" },
    psb: { number: "", code: "", icon: "" },
  }), true);
  assert.equal(icpOnly.children.length, 1);
  assert.equal(icpOnly.children[0].dataset.filing, "icp");

  const unsafeConfig = makeNode("div");
  assert.equal(sandbox.renderSiteFilings(unsafeConfig, "hourwing.com", {
    hosts: ["hourwing.com"],
    icp: { number: "粤ICP备2026208134号-1", url: "https://example.invalid/" },
    psb: { number: "粤公网安备", code: "bad-code", icon: "https://evil.example/a.png" },
  }), false);
  assert.equal(unsafeConfig.hidden, true);
  assert.equal(unsafeConfig.children.length, 0);

  const unsafeIcon = makeNode("div");
  assert.equal(sandbox.renderSiteFilings(unsafeIcon, "hourwing.com", {
    hosts: ["hourwing.com"],
    icp: { number: "", url: "https://beian.miit.gov.cn/" },
    psb: { number: "粤公网安备44030002021539号", code: "44030002021539", icon: "/brand/../secret.png" },
  }), true);
  assert.equal(unsafeIcon.children.length, 1);
  assert.equal(unsafeIcon.children[0].children.length, 1);
  assert.equal(unsafeIcon.children[0].children[0].tag, "#text");

  // Default language is always "en" even under a zh-CN browser locale
  const store = new Map();
  sandbox.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  sandbox.navigator = { language: "zh-CN" };
  sandbox.window = { location: { search: "" } };
  sandbox.URLSearchParams = URLSearchParams;
  assert.equal(sandbox.detectLang(), "en");
  store.set("hourwing_lang_pref", "zh");
  assert.equal(sandbox.detectLang(), "zh");
  sandbox.window.location.search = "?lang=en";
  assert.equal(sandbox.detectLang(), "en");
  sandbox.window.location.search = "?lang=zh";
  store.set("hourwing_lang_pref", "en");
  assert.equal(sandbox.detectLang(), "zh");
}

// Blog language redirect & persistence unit tests (loop-free & CSP-clean)
{
  const blogSource = path.join(__dirname, "blog", "blog.js");
  const store = new Map();
  const blogSandbox = {
    URLSearchParams,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
    location: { hostname: "127.0.0.1", pathname: "/blog/", search: "", hash: "", replace() {} },
    window: { addEventListener() {} },
    document: {
      documentElement: { dataset: { lang: "en" } },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
    },
  };
  vm.runInNewContext(fs.readFileSync(blogSource, "utf8"), blogSandbox, { filename: blogSource });
  const act = (...args) => ({ ...blogSandbox.resolveBlogLanguageAction(...args) });
  assert.deepEqual(act({ pathname: "/blog/", search: "", hash: "" }, "en", null), { persist: null, redirect: null });
  assert.deepEqual(act({ pathname: "/blog/", search: "", hash: "" }, "en", "en"), { persist: null, redirect: null });
  assert.deepEqual(act({ pathname: "/blog/", search: "", hash: "#top" }, "en", "zh"), { persist: null, redirect: "/blog/zh/#top" });
  assert.deepEqual(act({ pathname: "/blog/churn-memory/", search: "", hash: "#lesson5" }, "en", "zh"), { persist: null, redirect: "/blog/zh/churn-memory/#lesson5" });
  assert.deepEqual(act({ pathname: "/blog/building-hourwing-with-ai/", search: "", hash: "#collide" }, "en", "zh"), { persist: null, redirect: "/blog/zh/building-hourwing-with-ai/#collide" });
  assert.deepEqual(act({ pathname: "/blog/building-hourwing-with-ai/", search: "", hash: "" }, "en", "en"), { persist: null, redirect: null });
  assert.deepEqual(act({ pathname: "/blog/building-hourwing-with-ai/", search: "?lang=zh", hash: "#workflow" }, "en", null), { persist: "zh", redirect: "/blog/zh/building-hourwing-with-ai/#workflow" });
  assert.deepEqual(act({ pathname: "/blog/zh/building-hourwing-with-ai/", search: "", hash: "" }, "zh", "en"), { persist: null, redirect: null });
  assert.deepEqual(act({ pathname: "/blog/zh/building-hourwing-with-ai/", search: "?lang=en", hash: "#start" }, "zh", "zh"), { persist: "en", redirect: "/blog/building-hourwing-with-ai/#start" });
  assert.deepEqual(act({ pathname: "/blog/", search: "?lang=en", hash: "" }, "en", "zh"), { persist: "en", redirect: null });
  assert.deepEqual(act({ pathname: "/blog/", search: "?lang=zh", hash: "#t1" }, "en", null), { persist: "zh", redirect: "/blog/zh/#t1" });
  assert.deepEqual(act({ pathname: "/blog/zh/", search: "", hash: "" }, "zh", null), { persist: null, redirect: null });
  assert.deepEqual(act({ pathname: "/blog/zh/", search: "", hash: "" }, "zh", "en"), { persist: null, redirect: null });
  assert.deepEqual(act({ pathname: "/blog/zh/", search: "", hash: "" }, "zh", "zh"), { persist: null, redirect: null });
  assert.deepEqual(act({ pathname: "/blog/zh/", search: "?lang=zh", hash: "" }, "zh", "en"), { persist: "zh", redirect: null });
  assert.deepEqual(act({ pathname: "/blog/zh/", search: "?lang=en", hash: "#a" }, "zh", "zh"), { persist: "en", redirect: "/blog/#a" });
  assert.deepEqual(act({ pathname: "/blog/zh/churn-memory/", search: "?lang=en", hash: "#bench" }, "zh", "zh"), { persist: "en", redirect: "/blog/churn-memory/#bench" });
  const cols = blogSandbox.getBlogCatalog("en").collections;
  assert.equal(blogSandbox.parseCollectionHash("", cols), null);
  assert.equal(blogSandbox.parseCollectionHash("#engineering-log", cols), "engineering-log");
  assert.equal(blogSandbox.parseCollectionHash("#collection=storage-internals", cols), "storage-internals");
  assert.equal(blogSandbox.parseCollectionHash("#unknown-col", cols), null);
}

// Roadmap pure static projection (roadmap/data.json) & renderer helper unit tests
{
  const roadmapSource = path.join(__dirname, "roadmap", "roadmap.js");
  const roadmapDataPath = path.join(__dirname, "roadmap", "data.json");
  const roadmapDataRaw = fs.readFileSync(roadmapDataPath, "utf8");
  const roadmapData = JSON.parse(roadmapDataRaw);
  const roadmapSandbox = {
    URLSearchParams,
    document: { body: null },
  };
  vm.runInNewContext(fs.readFileSync(roadmapSource, "utf8"), roadmapSandbox, { filename: roadmapSource });

  // Validate pure static projection schema & editorial boundaries
  roadmapSandbox.validateRoadmapData(roadmapData);
  assert.equal(roadmapData.schemaVersion, 1);
  assert.equal(roadmapData.updatedAt, "2026-12-28");
  assert.ok(!roadmapDataRaw.includes("33.3%"), "Milestone board must never convert 5/15 into a 33.3% release percentage");

  // Validate 16 exact v0.1.0 milestone board cards (5 done + 0 in_progress + 10 up_next + 1 deferred excluded)
  const boardSummary = roadmapSandbox.summarizeMilestoneBoard(roadmapData.milestoneBoard);
  assert.equal(roadmapData.milestoneBoard.id, "v0.1.0-preview");
  assert.equal(roadmapData.milestoneBoard.activeNote, null);
  assert.equal(roadmapData.milestoneBoard.cards.length, 16);
  assert.equal(boardSummary.activeTotal, 15);
  assert.equal(boardSummary.doneCount, 5);
  assert.equal(boardSummary.inProgressCount, 0);
  assert.equal(boardSummary.upNextCount, 10);
  assert.equal(boardSummary.deferredCount, 1);
  assert.deepEqual(
    roadmapData.milestoneBoard.cards.map(c => `${c.id}:${c.status}`),
    [
      "alert-pushdown-check:done",
      "promql-replay:done",
      "console-compat:done",
      "series-key-storage:done",
      "rolling-restore:done",
      "recovery-regression:up_next",
      "preview-regression:up_next",
      "history-window:up_next",
      "wal-validation:up_next",
      "scale-write-continuity:up_next",
      "backup-cut-consistency:up_next",
      "cluster-attribution:up_next",
      "cluster-comparison:up_next",
      "release-rehearsal:up_next",
      "preview-signoff:up_next",
      "tenant-isolation-check:deferred",
    ]
  );

  // Validate progressHistory initial anchor & multi-point SVG curve builder (1h & 1d)
  assert.equal(roadmapData.progressHistory.timezone, "Asia/Shanghai");
  assert.equal(roadmapData.progressHistory.hourly.length, 1);
  assert.equal(roadmapData.progressHistory.daily.length, 1);
  assert.equal(roadmapData.progressHistory.hourly[0].ts, "2026-12-28T16:00+08:00");
  assert.equal(roadmapData.progressHistory.hourly[0].milestoneDone, 5);
  assert.equal(roadmapData.progressHistory.hourly[0].milestoneInProgress, 0);
  assert.equal(roadmapData.progressHistory.hourly[0].milestoneUpNext, 10);
  assert.equal(roadmapData.progressHistory.hourly[0].milestoneTotal, 15);
  assert.equal(roadmapData.progressHistory.hourly[0].maturityScore, 42);
  assert.equal(roadmapData.progressHistory.hourly[0].maturityMax, 80);
  assert.equal(roadmapData.progressHistory.daily[0].date, "2026-12-28");
  assert.equal(roadmapData.progressHistory.daily[0].milestoneDone, 5);
  assert.equal(roadmapData.progressHistory.daily[0].milestoneInProgress, 0);
  assert.equal(roadmapData.progressHistory.daily[0].milestoneUpNext, 10);
  assert.equal(roadmapData.progressHistory.daily[0].milestoneTotal, 15);
  assert.equal(roadmapData.progressHistory.daily[0].maturityScore, 42);
  assert.equal(roadmapData.progressHistory.daily[0].maturityMax, 80);

  const dailyBaseline = roadmapSandbox.buildProgressHistoryModel(roadmapData.progressHistory, "daily");
  assert.equal(dailyBaseline.isBaselineOnly, true);
  assert.equal(dailyBaseline.points.length, 1);
  assert.equal(dailyBaseline.milestoneAreaPath, "");

  const hourlyBaseline = roadmapSandbox.buildProgressHistoryModel(roadmapData.progressHistory, "hourly");
  assert.equal(hourlyBaseline.isBaselineOnly, true);
  assert.equal(hourlyBaseline.points.length, 1);
  assert.equal(hourlyBaseline.latest.label, "12-28 16:00");

  const multiPointFixture = {
    timezone: "Asia/Shanghai",
    hourly: [
      { ts: "2026-12-28T16:00+08:00", label: "12-28 16:00", milestoneDone: 5, milestoneInProgress: 2, milestoneUpNext: 8, milestoneTotal: 15, maturityScore: 42, maturityMax: 80 },
      { ts: "2026-12-28T17:00+08:00", label: "12-28 17:00", milestoneDone: 6, milestoneInProgress: 2, milestoneUpNext: 7, milestoneTotal: 15, maturityScore: 43, maturityMax: 80 },
      { ts: "2026-12-28T18:00+08:00", label: "12-28 18:00", milestoneDone: 7, milestoneInProgress: 1, milestoneUpNext: 7, milestoneTotal: 15, maturityScore: 44, maturityMax: 80 },
    ],
    daily: [
      { date: "2026-12-28", label: "12-28", milestoneDone: 5, milestoneInProgress: 2, milestoneUpNext: 8, milestoneTotal: 15, maturityScore: 42, maturityMax: 80 },
      { date: "2026-12-29", label: "12-29", milestoneDone: 8, milestoneInProgress: 2, milestoneUpNext: 5, milestoneTotal: 15, maturityScore: 45, maturityMax: 80 },
      { date: "2026-12-30", label: "12-30", milestoneDone: 11, milestoneInProgress: 1, milestoneUpNext: 3, milestoneTotal: 15, maturityScore: 48, maturityMax: 80 },
    ],
  };
  const multiHourly = roadmapSandbox.buildProgressHistoryModel(multiPointFixture, "hourly");
  assert.equal(multiHourly.isBaselineOnly, false);
  assert.equal(multiHourly.coords.length, 3);
  assert.equal(multiHourly.deltaDone, 2);
  assert.equal(multiHourly.deltaScore, 2);
  assert.match(multiHourly.milestoneAreaPath, /^M .* Z$/);
  assert.equal(multiHourly.milestonePolyline.split(" ").length, 3);
  assert.equal(multiHourly.maturityPolyline.split(" ").length, 3);

  const multiDaily = roadmapSandbox.buildProgressHistoryModel(multiPointFixture, "daily");
  assert.equal(multiDaily.isBaselineOnly, false);
  assert.equal(multiDaily.coords.length, 3);
  assert.equal(multiDaily.deltaDone, 6);
  assert.equal(multiDaily.deltaScore, 6);

  // Validate middle-layer maturity model & bottom-layer 12-milestone timeline
  const tracks = roadmapData.maturity.tracks;
  const maturityMeta = roadmapData.maturity.meta;
  const milestones = roadmapData.timeline;
  const scoreLevels = vm.runInContext("SCORE_LEVELS", roadmapSandbox);
  const baselines = roadmapData.maturity.baselineSnapshots;
  assert.equal(tracks.length, 5);
  assert.equal(scoreLevels.length, 5);
  assert.equal(milestones.length, 12);
  assert.equal(baselines.length, 1);
  assert.equal(baselines[0].id, "2026-12-28");
  assert.equal(Object.keys(baselines[0].scores).length, 20);
  assert.equal(Object.values(baselines[0].scores).reduce((a, b) => a + b, 0), 42);
  assert.equal(roadmapSandbox.resolveBaselineSnapshot(baselines, "2026-12-28"), null);
  assert.equal(milestones[0].date, "2026-12-28");
  assert.equal(milestones[milestones.length - 1].date, "2026-11-09");

  const summary = roadmapSandbox.summarizeMaturity(tracks);
  assert.equal(summary.totalItems, 20);
  assert.equal(summary.totalScore, 42);
  assert.equal(summary.totalMax, 80);
  assert.equal(summary.totalPctText, "52.5%");
  assert.equal(summary.totalPrevScore, null);
  assert.equal(summary.totalDelta, null);
  assert.deepEqual(
    Array.from(summary.perTrack, t => `${t.score}/${t.max}:${t.pctText}`),
    ["27/32:84.4%", "6/16:37.5%", "3/8:37.5%", "6/12:50%", "0/12:0%"]
  );
  assert.ok(summary.perTrack.every(t => t.delta === null && t.deltaPct === 0));

  // Verify multi-baseline snapshot comparison & dual-segment delta math
  const syntheticEarlier = {
    id: "2026-12-21",
    date: "2026-12-21",
    scores: {
      ...baselines[0].scores,
      "high-cardinality-memory": 2,
      "s3-archival-tiered": 1,
    },
  };
  const compared = roadmapSandbox.summarizeMaturity(tracks, syntheticEarlier);
  assert.equal(compared.totalPrevScore, 40);
  assert.equal(compared.totalDelta, 2);
  assert.equal(compared.perTrack[0].delta, 1);
  assert.equal(compared.perTrack[0].deltaPct, 3.125);
  assert.equal(compared.perTrack[2].delta, 1);
  assert.equal(compared.perTrack[2].deltaPct, 12.5);
  assert.equal(compared.itemDeltas.get("high-cardinality-memory"), 1);
  assert.equal(compared.itemDeltas.get("s3-archival-tiered"), 1);
  assert.equal(compared.itemDeltas.get("write-path-wal"), 0);

  // Verify bidirectional milestone <-> area mapping
  const areaMap = roadmapSandbox.buildMilestoneAreaMap(tracks);
  assert.equal(areaMap.get("m-2026-12-20").length, 1);
  assert.equal(areaMap.get("m-2026-12-20")[0].itemId, "alert-pushdown");
  assert.equal(areaMap.get("m-2026-12-15").length, 2);

  // Verify 2026-12-28 dashboard filters, explicit activeNow state, & M4/null-date calibration
  const dashFilters = vm.runInContext("DASHBOARD_FILTERS", roadmapSandbox);
  assert.deepEqual(Array.from(dashFilters, f => f.id), ["all", "active-now", "recent-7d", "needs-attention"]);

  const allItems = tracks.flatMap(t => t.items);
  assert.ok(allItems.every(item => typeof item.activeNow === "boolean"),
    "Every roadmap area must declare an explicit boolean activeNow field");

  const allFiltered = roadmapSandbox.filterMaturityTracks(tracks, "all", maturityMeta);
  assert.equal(allFiltered.tracks.length, 5);
  assert.equal(allFiltered.matchedItems, 20);

  const activeNow = roadmapSandbox.filterMaturityTracks(tracks, "active-now", maturityMeta);
  assert.equal(activeNow.tracks.length, 0);
  assert.equal(activeNow.matchedItems, 0);

  const crashRecovery = tracks[0].items.find(item => item.id === "crash-recovery");
  assert.equal(crashRecovery.score, 3);
  assert.equal(crashRecovery.activeNow, false);
  assert.equal(crashRecovery.activityKind, "engineering");
  assert.equal(crashRecovery.activityLabel.en, "Needs re-check");
  assert.equal(crashRecovery.activityLabel.zh, "待复核");

  const previewReadiness = tracks[0].items.find(item => item.id === "preview-readiness");
  assert.equal(previewReadiness.score, 3);
  assert.equal(previewReadiness.activeNow, false);
  assert.equal(previewReadiness.activityKind, "blocked");
  assert.equal(previewReadiness.activityLabel.en, "Blocked");
  assert.equal(previewReadiness.activityLabel.zh, "回归受阻");

  const writePathWal = tracks[0].items.find(item => item.id === "write-path-wal");
  assert.equal(writePathWal.score, 4);
  assert.equal(writePathWal.activeNow, false);
  assert.equal(writePathWal.activityLabel.en, "Targeted check done");
  assert.equal(writePathWal.activityLabel.zh, "专项验证完成");

  const recent7d = roadmapSandbox.filterMaturityTracks(tracks, "recent-7d", maturityMeta);
  assert.equal(recent7d.tracks.length, 4);
  assert.equal(recent7d.matchedItems, 16);
  assert.ok(!recent7d.tracks.some(entry => entry.track.id === "m4-multi-signal"));

  const needsAttn = roadmapSandbox.filterMaturityTracks(tracks, "needs-attention", maturityMeta);
  assert.equal(needsAttn.tracks.length, 5);
  assert.equal(needsAttn.matchedItems, 16);

  const uiCopy = vm.runInContext("UI_COPY", roadmapSandbox);
  assert.equal(
    uiCopy.en.boardIdleNote(10),
    "No verification runs are currently active; 10 items are queued in Up Next."
  );
  assert.equal(
    uiCopy.zh.boardIdleNote(10),
    "当前无正在执行的验证，10 项处于待验证队列中。"
  );
  assert.equal(
    uiCopy.en.dashFilterStatus("active-now", 0, 20),
    "Showing 0 of 20 areas · No active checks or regressions underway right now."
  );
  assert.equal(
    uiCopy.zh.dashFilterStatus("active-now", 0, 20),
    "显示 0 / 20 项 · 当前暂无正在执行的复核或回归。"
  );
  assert.equal(
    uiCopy.zh.dashFilterStatus("needs-attention", 16, 20),
    "显示 16 / 20 项 · 待推进列出尚未满分的能力；查看当前工作请切换「正在验证」或「近 7 天工程」（包含已验范围内的持续优化）。"
  );
  assert.equal(
    uiCopy.en.dashFilterStatus("needs-attention", 16, 20),
    "Showing 16 of 20 areas · Lists areas below 4/4; switch to “Active now” or “Active (7d)” to see current work, including ongoing optimization in verified areas."
  );

  assert.equal(tracks[4].updateKind, "design");
  const crossProcess = tracks[1].items[3];
  assert.equal(crossProcess.updatedAt, null);
  assert.equal(crossProcess.activityKind, "none");
  const tenantIsolation = tracks[0].items[4];
  assert.equal(tenantIsolation.activityKind, "blocked");

  const asc = roadmapSandbox.filterAndSortMilestones(milestones, "all", "asc");
  assert.equal(asc.length, 12);
  assert.equal(asc[0].date, "2026-11-09");
  assert.equal(asc[asc.length - 1].date, "2026-12-28");

  assert.equal(roadmapSandbox.filterAndSortMilestones(milestones, "durability", "desc").length, 3);
  assert.equal(roadmapSandbox.filterAndSortMilestones(milestones, "scale", "desc").length, 4);
  assert.equal(roadmapSandbox.filterAndSortMilestones(milestones, "promql", "desc").length, 3);
  assert.equal(roadmapSandbox.filterAndSortMilestones(milestones, "governance", "desc").length, 2);

  assert.deepEqual({ ...roadmapSandbox.detectInitialLang("", null) }, { lang: "en", persist: false });
  assert.deepEqual({ ...roadmapSandbox.detectInitialLang("", "zh") }, { lang: "zh", persist: false });
  assert.deepEqual({ ...roadmapSandbox.detectInitialLang("?lang=zh", "en") }, { lang: "zh", persist: true });
  assert.deepEqual({ ...roadmapSandbox.detectInitialLang("?lang=en", "zh") }, { lang: "en", persist: true });
}

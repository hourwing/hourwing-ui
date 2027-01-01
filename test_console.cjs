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
  assert.deepEqual(act({ pathname: "/blog/storage-engines-comparison/", search: "", hash: "#core-impl" }, "en", "zh"), { persist: null, redirect: "/blog/zh/storage-engines-comparison/#core-impl" });
  assert.deepEqual(act({ pathname: "/blog/storage-engines-comparison/", search: "?lang=zh", hash: "#six-systems" }, "en", null), { persist: "zh", redirect: "/blog/zh/storage-engines-comparison/#six-systems" });
  assert.deepEqual(act({ pathname: "/blog/zh/storage-engines-comparison/", search: "?lang=en", hash: "#decision" }, "zh", "zh"), { persist: "en", redirect: "/blog/storage-engines-comparison/#decision" });
  assert.deepEqual(act({ pathname: "/blog/pod-rollout-new-series/", search: "", hash: "#s2" }, "en", "zh"), { persist: null, redirect: "/blog/zh/pod-rollout-new-series/#s2" });
  assert.deepEqual(act({ pathname: "/blog/pod-rollout-new-series/", search: "?lang=zh", hash: "#s4" }, "en", null), { persist: "zh", redirect: "/blog/zh/pod-rollout-new-series/#s4" });
  assert.deepEqual(act({ pathname: "/blog/zh/pod-rollout-new-series/", search: "?lang=en", hash: "#s5" }, "zh", "zh"), { persist: "en", redirect: "/blog/pod-rollout-new-series/#s5" });
  const cols = blogSandbox.getBlogCatalog("en").collections;
  assert.equal(blogSandbox.parseCollectionHash("", cols), null);
  assert.equal(blogSandbox.parseCollectionHash("#engineering-log", cols), "engineering-log");
  assert.equal(blogSandbox.parseCollectionHash("#collection=storage-internals", cols), "storage-internals");
  assert.equal(blogSandbox.parseCollectionHash("#unknown-col", cols), null);
}

// Roadmap unified 3-layer projection (Milestone -> Global Workstream -> TaskItem) unit tests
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

  // Validate schemaVersion: 2 unified M -> W -> I tree & editorial guardrails
  roadmapSandbox.validateRoadmapData(roadmapData);
  assert.equal(roadmapData.schemaVersion, 2);
  assert.match(roadmapData.updatedAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(roadmapData.currentRelease, "v0.1.0");
  assert.equal(roadmapData.nextRelease, "v1.0.0");
  assert.ok(!("milestoneBoard" in roadmapData), "Legacy milestoneBoard must be replaced by unified M->W->I tree");
  assert.ok(!("maturity" in roadmapData), "Legacy maturity score model must be removed");
  for (const forbidden of [
    "42/80",
    "42 / 80",
    "52.5%",
    "33.3%",
    "Both share the current integrated regression run",
    "Two independent investigations are active on separate failure paths",
    "两项已分开独立排查不同失败路径",
  ]) {
    assert.ok(!roadmapDataRaw.includes(forbidden), `roadmap/data.json must not contain "${forbidden}"`);
  }

  // Validate 4 fixed milestones (NO duplicate M1)
  assert.deepEqual(roadmapData.milestones.map(m => m.id).sort(), ["m1", "m2", "m3", "m4"]);
  const m1 = roadmapData.milestones.find(m => m.id === "m1");
  assert.equal(m1.currentRelease, "v0.1.0");
  assert.equal(m1.nextRelease, "v1.0.0");

  // Published codes are fixed per slug. Array positions carry no identity.
  // The dashboard ships independently of the data-only update. Permit the previous
  // names solely on the byte-identical public snapshot served during that handover.
  const priorFeed = require("node:crypto").createHash("sha256").update(roadmapDataRaw).digest("hex")
    === "c3018d1c7abe803b176e4477a9a29bdcf73b8e5097fc2d5106b9320b516393eb";
  const codes = {
    "high-cardinality": priorFeed ? ["W1", "高基数", "High cardinality"] : ["W1", "高基数性能", "High-cardinality performance"],
    "write-path": ["W2", "写入与压缩", "Writes & compression"],
    "distributed-alerts": priorFeed ? ["W3", "分布式告警", "Distributed alerts"] : ["W3", "分布式查询", "Distributed Query"],
    "promql-query": ["W4", "协议与查询兼容", "Protocol & query compatibility"],
    "tenant-isolation": ["W5", "租户与产品隔离", "Tenant & product isolation"],
    "cluster-resilience": priorFeed ? ["W6", "集群恢复", "Cluster recovery"] : ["W6", "集群变更与恢复", "Cluster changes & recovery"],
    "release-delivery": ["W7", "版本交付", "Release delivery"],
    "cardinality-governance": ["W8", "基数治理", "Cardinality governance"],
    "cold-storage": ["W9", "冷存储与规模", "Cold storage & scale"],
    "entities-events": ["W10", "实体与事件", "Entities & events"],
    "multi-signal": ["W11", "多信号与诊断", "Multi-signal & diagnostics"]
  };
  const shuffled = structuredClone(roadmapData);
  shuffled.workstreams.reverse();
  shuffled.milestones.reverse();
  shuffled.taskItems.reverse();
  roadmapSandbox.validateRoadmapData(shuffled);
  assert.deepEqual(Object.fromEntries(shuffled.workstreams.map(w => [w.id, [w.code, w.shortZh, w.shortEn]])), codes);
  const byId = new Map(shuffled.workstreams.map(w => [w.id, w]));
  const query = byId.get("distributed-alerts");
  const revisedNames = {
    "high-cardinality": [
      "高基数内存、窗口查询与新序列写入",
      "High-Cardinality Memory, Window Queries & New Series Ingestion"
    ],
    "distributed-alerts": [
      "分布式查询",
      "Distributed Query"
    ],
    "cluster-resilience": [
      "集群恢复、扩容、升级、节点迁移与在线备份",
      "Cluster Recovery, Scaling, Upgrades, Node Migration & Online Backup"
    ],
    "cold-storage": [
      "冷存储、按时间分区放置与大规模索引",
      "Cold Storage, Time-Based Partition Placement & Large-Scale Indexing"
    ],
    "multi-signal": [
      "跨进程诊断与原生多信号联合查询",
      "Cross-Process Diagnostics & Native Cross-Signal Queries"
    ]
  };
  if (!priorFeed) {
    for (const [key, names] of Object.entries(revisedNames)) {
      const ws = byId.get(key);
      assert.deepEqual([ws.nameZh, ws.nameEn], names);
    }
    assert.equal(byId.get("multi-signal").primaryNameZh, "原生日志、链路存查与跨信号联合查询");
    assert.equal(byId.get("multi-signal").primaryNameEn, "Native Log and Trace Storage & Cross-Signal Queries");
  }
  assert.equal(query.primaryMilestone, "m1");
  const alert = roadmapData.taskItems.find(item => item.id === "alert-pushdown-check");
  assert.deepEqual([alert.workstreamId, alert.titleZh, alert.titleEn], [query.id, "告警下推与数据新鲜度", "Alert pushdown & data freshness"]);
  const dual = byId.get("multi-signal");
  assert.deepEqual(dual.milestones, ["m1", "m4"]);
  for (const m of dual.milestones) {
    assert.equal(roadmapSandbox.workstreamLabel(dual, "zh", m), "[" + m.toUpperCase() + "][W11 多信号与诊断]");
  }
  for (const mutate of [
    x => { x.workstreams[0].code = x.workstreams[1].code; },
    x => { delete x.workstreams[0].shortZh; },
    x => { x.milestones[0].code = "M9"; },
    x => { x.taskItems[0].milestoneId = "m2"; },
    x => { x.timeline[0].milestoneId = "m3"; },
    x => { x.deliveryMeta.review.rounds.reverse(); },
    x => { x.deliveryMeta.review.issues[0].count++; },
    x => { delete x.deliveryMeta.review.fixEn; },
    x => { x.deliveryMeta.review.phase = "approved"; },
    x => { x.observation.previousAt = x.observation.at; },
    x => { x.observation.changes = [{ id: "missing", from: "done", to: "in_progress" }]; },
    x => { x.progressHistory.hourly.at(-1).sampledAt = "bad"; },
  ]) {
    const bad = structuredClone(roadmapData);
    mutate(bad);
    assert.throws(() => roadmapSandbox.validateRoadmapData(bad));
  }
  const handoverFeed = require("node:crypto").createHash("sha256").update(roadmapDataRaw).digest("hex")
    === "b12f4f4d9286606ac256a4663eb942f2e4eba8e06ce2c749261c9682254eef93";
  const delivery = roadmapSandbox.summarizeDelivery(roadmapData.taskItems, "v0.1.0");
  const count = (status, stream) => roadmapData.taskItems.filter(i =>
    i.targetRelease === roadmapData.currentRelease && i.status === status && (!stream || i.workstreamId === stream)).length;
  const expectedTotalKeys = handoverFeed ? 16 : 48;
  const expectedActive = handoverFeed ? 15 : 32;
  assert.equal(roadmapData.taskItems.length, expectedTotalKeys);
  assert.equal(delivery.activeTotal, expectedActive);
  assert.equal(delivery.doneCount, count("done"));
  assert.equal(delivery.inProgressCount, count("in_progress"));
  assert.equal(delivery.upNextCount, count("up_next"));
  assert.equal(delivery.deferredCount, 1);
  const tasks = Object.fromEntries(roadmapData.taskItems.map(i => [i.id, i]));
  const legacy16 = [
    "alert-pushdown-check", "promql-replay", "console-compat", "series-key-storage", "rolling-restore",
    "recovery-regression", "preview-regression", "history-window", "wal-validation", "scale-write-continuity",
    "backup-cut-consistency", "cluster-attribution", "cluster-comparison", "release-rehearsal", "preview-signoff",
    "tenant-isolation-check",
  ];
  for (const id of legacy16) {
    assert.ok(id in tasks, `Missing legacy key ${id}`);
  }
  if (handoverFeed) {
    assert.deepEqual(Object.keys(tasks).sort(), legacy16.slice().sort());
  } else {
    assert.equal(delivery.hasKindBreakdown, true);
    assert.equal(delivery.byKind.feature.total, 21);
    assert.equal(delivery.byKind.performance.total, 8);
    assert.equal(delivery.byKind.delivery.total, 3);
  }
  assert.equal(tasks["tenant-isolation-check"].status, "deferred");
  const storage = tasks["series-key-storage"];
  assert.equal(roadmapSandbox.workstreamLabel(byId.get(storage.workstreamId), "en", storage.milestoneId), "[M1][W2 Writes & compression]");
  assert.doesNotMatch(storage.noteZh, /已保留在整合版/);
  assert.doesNotMatch(storage.noteEn, /is kept in the integrated build/);
  if (storage.verifiedScopeEn.includes("remains undecided")) assert.notEqual(storage.status, "done");
  for (const id of ["preview-regression", "recovery-regression"]) {
    const checklist = tasks[id].checklist;
    if (checklist) {
      assert.equal(checklist.length, 3);
      assert.ok(checklist.every(c => typeof c.done === "boolean" && c.labelEn && c.labelZh));
    }
  }

  // Validate exact Workstream & Milestone rollups from the SAME taskItems array
  const rollup = roadmapSandbox.rollupWorkstreams(
    roadmapData.milestones, roadmapData.workstreams, roadmapData.taskItems, "v0.1.0", "v1.0.0"
  );
  assert.equal(rollup.perMilestone.length, 4);
  const perMilestone = Object.fromEntries(rollup.perMilestone.map(row => [row.milestone.id, row]));
  assert.equal(perMilestone.m1.milestone.id, "m1");
  assert.equal(perMilestone.m1.done, delivery.doneCount);
  assert.equal(perMilestone.m1.inProgress, delivery.inProgressCount);
  assert.equal(perMilestone.m1.upNext, delivery.upNextCount);
  assert.equal(perMilestone.m1.activeTotal, expectedActive);
  assert.equal(perMilestone.m1.deferred, 1);
  // M1 shows 8 primary workstreams + 1 cross-milestone multi-signal reference without inflating activeTotal
  assert.equal(perMilestone.m1.rows.length, 9);
  assert.equal(perMilestone.m1.rows.filter(r => r.isCrossMilestone).length, 1);
  assert.equal(perMilestone.m1.rows.find(r => r.isCrossMilestone).rollup.workstream.id, "multi-signal");
  // M2, M3, M4 have zero active v0.1.0 items
  assert.equal(perMilestone.m2.activeTotal, 0);
  assert.equal(perMilestone.m3.activeTotal, 0);
  assert.equal(perMilestone.m4.activeTotal, 0);
  if (!handoverFeed) {
    assert.equal(perMilestone.m1.nextTotal, 9);
    assert.equal(perMilestone.m1.totalApplicable, 41);
    assert.equal(perMilestone.m2.totalApplicable, 2);
    assert.equal(perMilestone.m3.totalApplicable, 3);
    assert.equal(perMilestone.m4.totalApplicable, 1);
    assert.equal(rollup.productTotals.applicable, 47);
    assert.equal(rollup.productTotals.totalKeys, 48);
    assert.equal(rollup.productTotals.deferred, 1);
    assert.equal(rollup.byMilestoneWorkstream.get("m1:multi-signal").futureTotal, 1);
    assert.equal(rollup.byMilestoneWorkstream.get("m4:multi-signal").futureTotal, 1);
  }
  // Spot-check workstream rollups
  assert.equal(rollup.byWorkstream.get("cluster-resilience").activeTotal, handoverFeed ? 4 : 7);
  assert.equal(rollup.byWorkstream.get("cluster-resilience").done, count("done", "cluster-resilience"));
  assert.equal(rollup.byWorkstream.get("cluster-resilience").inProgress, count("in_progress", "cluster-resilience"));
  assert.equal(rollup.byWorkstream.get("release-delivery").activeTotal, handoverFeed ? 4 : 6);
  assert.equal(rollup.byWorkstream.get("release-delivery").inProgress, count("in_progress", "release-delivery"));
  assert.equal(rollup.byWorkstream.get("release-delivery").upNext, count("up_next", "release-delivery"));
  assert.equal(rollup.byWorkstream.get("tenant-isolation").activeTotal, 0);
  assert.equal(rollup.byWorkstream.get("tenant-isolation").deferred, 1);

  // Validate status & workstream filtering
  assert.equal(roadmapSandbox.filterTaskItems(roadmapData.taskItems, { status: "all", workstreamId: "all", release: "v0.1.0" }).length, expectedActive);
  assert.equal(roadmapSandbox.filterTaskItems(roadmapData.taskItems, { status: "in_progress", workstreamId: "all", release: "v0.1.0" }).length, count("in_progress"));
  assert.equal(roadmapSandbox.filterTaskItems(roadmapData.taskItems, { status: "up_next", workstreamId: "all", release: "v0.1.0" }).length, count("up_next"));
  assert.equal(roadmapSandbox.filterTaskItems(roadmapData.taskItems, { status: "all", workstreamId: "cluster-resilience", release: "v0.1.0" }).length, handoverFeed ? 4 : 7);
  assert.equal(roadmapSandbox.filterTaskItems(roadmapData.taskItems, { status: "done", workstreamId: "cluster-resilience", release: "v0.1.0" }).length, count("done", "cluster-resilience"));

  // Compare the latest real observations with the cards, without pinning the release clock.
  const { timezone, hourly, daily } = roadmapData.progressHistory;
  assert.equal(timezone, "Asia/Shanghai");
  assert.equal(roadmapSandbox.formatSnapshotTimestamp({ ts: "2026-12-28T19:00+08:00", sampledAt: "2026-12-28T19:32:08+08:00" }), "2026-12-28 19:32");
  assert.equal(roadmapSandbox.formatSnapshotTimestamp({ ts: "2026-12-28T18:00+08:00" }), "2026-12-28 18:00");
  assert.ok(hourly.length > 0 && hourly.length <= 168 && daily.length > 0);
  for (const [unit, series, key] of [["hourly", hourly, "ts"], ["daily", daily, "date"]]) {
    const model = roadmapSandbox.buildProgressHistoryModel(roadmapData.progressHistory, unit);
    assert.equal(model.points.length, series.length);
    assert.equal(model.isBaselineOnly, series.length === 1);
    const segStart = model.basisBreaks.length ? series[model.basisBreaks.at(-1).index] : series[0];
    assert.equal(model.deltaDone, series.at(-1).done - segStart.done);
    assert.equal(Boolean(model.doneAreaPath), model.segments.length > 0);
    for (const [i, pt] of series.entries()) {
      if (i) assert.ok(series[i - 1][key] < pt[key]);
      assert.equal(pt.total, pt.done + pt.inProgress + pt.upNext);
      assert.ok(pt.total > 0);
      if (pt.sampledAt) assert.equal(pt.sampledAt.slice(0, key === "ts" ? 13 : 10), pt[key].slice(0, key === "ts" ? 13 : 10));
    }
    const latest = series.at(-1);
    assert.deepEqual([latest.done, latest.inProgress, latest.upNext, latest.total],
      [delivery.doneCount, delivery.inProgressCount, delivery.upNextCount, delivery.activeTotal]);
  }

  const multiPointFixture = {
    timezone: "Asia/Shanghai",
    hourly: [
      { ts: "2026-12-28T16:00+08:00", label: "12-28 16:00", done: 5, inProgress: 2, upNext: 8, total: 15 },
      { ts: "2026-12-28T17:00+08:00", label: "12-28 17:00", done: 6, inProgress: 2, upNext: 7, total: 15 },
      { ts: "2026-12-28T18:00+08:00", label: "12-28 18:00", done: 7, inProgress: 1, upNext: 7, total: 15 },
    ],
    daily: [
      { date: "2026-12-28", label: "12-28", done: 5, inProgress: 2, upNext: 8, total: 15 },
      { date: "2026-12-29", label: "12-29", done: 8, inProgress: 2, upNext: 5, total: 15 },
      { date: "2026-12-30", label: "12-30", done: 11, inProgress: 1, upNext: 3, total: 15 },
    ],
  };
  const multiHourly = roadmapSandbox.buildProgressHistoryModel(multiPointFixture, "hourly");
  assert.equal(multiHourly.isBaselineOnly, false);
  assert.equal(multiHourly.coords.length, 3);
  assert.equal(multiHourly.deltaDone, 2);
  assert.match(multiHourly.doneAreaPath, /^M .* Z$/);
  assert.equal(multiHourly.segments[0].donePolyline.split(" ").length, 3);
  assert.equal(multiHourly.segments[0].inProgressPolyline.split(" ").length, 3);

  const multiDaily = roadmapSandbox.buildProgressHistoryModel(multiPointFixture, "daily");
  assert.equal(multiDaily.isBaselineOnly, false);
  assert.equal(multiDaily.coords.length, 3);
  assert.equal(multiDaily.deltaDone, 6);

  const { parseMinute, beijingMinute, shiftWindow, buildProgressHistoryModel } = roadmapSandbox;
  assert.equal(parseMinute("2026-12-29T00:00"), Date.UTC(2026, 11, 28, 16));
  assert.ok(Number.isNaN(parseMinute("2026-02-29T08:32")));
  const base = parseMinute("2026-12-28T22:00");
  const hour = 3600000;
  const generated = Array.from({ length: 200 }, (_, i) => ({
    ...multiPointFixture.hourly[0], ts: beijingMinute(base + hour * i) + "+08:00"
  }));
  assert.equal(buildProgressHistoryModel({ hourly: generated }, "hourly").points.length, 168);
  const sparse = { hourly: [generated[0], generated[1], generated[4], generated[5]] };
  const view = buildProgressHistoryModel(sparse, "hourly");
  assert.equal(view.missing, 2);
  assert.equal(view.segments.length, 2);
  assert.ok(view.coords[2].x - view.coords[1].x > 2 * (view.coords[1].x - view.coords[0].x));
  assert.equal(buildProgressHistoryModel(sparse, "hourly", [base + 2 * hour, base + 3 * hour]).points.length, 0);
  assert.equal(buildProgressHistoryModel(sparse, "hourly", [base, base]).points.length, 1);
  assert.equal(buildProgressHistoryModel({daily:[multiPointFixture.daily[0],multiPointFixture.daily[2]]}, "daily").segments.length, 0);
  const r = [base, base + hour - 60000];
  assert.equal(shiftWindow(r, -1, [base, base + 4 * hour]), null);
  assert.equal(shiftWindow(r, 1, [base, base + 4 * hour])[0], base + hour);
  const observed = {hourly: [{...generated[0], sampledAt: "2026-12-28T22:42:15+08:00"}]};
  assert.equal(buildProgressHistoryModel(observed, "hourly", [base, base + 41*60000]).points.length, 0);
  assert.equal(buildProgressHistoryModel(observed, "hourly", [base, base + 42*60000]).points.length, 1);

  // Catalog denominator transition (15 -> 32) splits polylines & never inflates deltaDone across basis
  const transitionFixture = {
    timezone: "Asia/Shanghai",
    hourly: [
      { ts: "2027-01-01T20:00+08:00", label: "01-01 20:00", done: 7, inProgress: 1, upNext: 7, total: 15 },
      { ts: "2027-01-01T21:00+08:00", label: "01-01 21:00", done: 7, inProgress: 1, upNext: 7, total: 15 },
      { ts: "2027-01-01T22:00+08:00", label: "01-01 22:00", done: 20, inProgress: 2, upNext: 10, total: 32 },
    ],
    daily: [
      { date: "2026-12-31", label: "12-31", done: 7, inProgress: 1, upNext: 7, total: 15 },
      { date: "2027-01-01", label: "01-01", done: 20, inProgress: 2, upNext: 10, total: 32 },
    ],
  };
  const tHourly = buildProgressHistoryModel(transitionFixture, "hourly");
  assert.equal(tHourly.basisChanged, true);
  assert.equal(tHourly.basisBreaks.length, 1);
  assert.equal(tHourly.basisBreaks[0].fromTotal, 15);
  assert.equal(tHourly.basisBreaks[0].toTotal, 32);
  assert.equal(tHourly.segments.length, 1); // Only the 20:00->21:00 pair connects; 22:00 is isolated!
  assert.equal(tHourly.deltaDone, 0); // Onboarding 13 historical items is NEVER counted as +13!
  const tDaily = buildProgressHistoryModel(transitionFixture, "daily");
  assert.equal(tDaily.basisChanged, true);
  assert.equal(tDaily.segments.length, 0);
  assert.equal(tDaily.deltaDone, 0);
  assert.equal(roadmapSandbox.formatPercent(20, 32), "62.5%");
  assert.equal(roadmapSandbox.formatPercent(20, 41), "48.8%");
  assert.equal(roadmapSandbox.formatPercent(20, 47), "42.6%");
  assert.equal(roadmapSandbox.formatPercent(0, 9), "0%");

  // Synthetic 48-key M1-M4 rollup check (exact W11 M1/M4 1:1 carryover, zero double-count)
  const synth48 = [
    ...Array.from({ length: 16 }, (_, i) => ({ id: `f-d-${i}`, milestoneId: "m1", workstreamId: "high-cardinality", targetRelease: "v0.1.0", type: "feature", kind: "feature", status: "done" })),
    ...Array.from({ length: 5 }, (_, i) => ({ id: `f-u-${i}`, milestoneId: "m1", workstreamId: "high-cardinality", targetRelease: "v0.1.0", type: "feature", kind: "feature", status: i === 0 ? "in_progress" : "up_next" })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: `p-d-${i}`, milestoneId: "m1", workstreamId: "write-path", targetRelease: "v0.1.0", type: "test", kind: "performance", status: "done" })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: `p-u-${i}`, milestoneId: "m1", workstreamId: "write-path", targetRelease: "v0.1.0", type: "test", kind: "performance", status: "up_next" })),
    ...Array.from({ length: 3 }, (_, i) => ({ id: `d-u-${i}`, milestoneId: "m1", workstreamId: "release-delivery", targetRelease: "v0.1.0", type: "release", kind: "delivery", status: i === 0 ? "in_progress" : "up_next" })),
    { id: "tenant-isolation-check", milestoneId: "m1", workstreamId: "tenant-isolation", targetRelease: "v0.1.0", type: "test", kind: "feature", status: "deferred" },
    ...Array.from({ length: 8 }, (_, i) => ({ id: `v1-${i}`, milestoneId: "m1", workstreamId: "cluster-resilience", targetRelease: "v1.0.0", type: "test", kind: "planned", status: "planned" })),
    { id: "runtime-tracing", milestoneId: "m1", workstreamId: "multi-signal", targetRelease: "v1.0.0", type: "feature", kind: "carryover", status: "planned" },
    { id: "archive-hot-cache", milestoneId: "m2", workstreamId: "cold-storage", targetRelease: null, type: "feature", kind: "planned", status: "planned" },
    { id: "time-placement-index", milestoneId: "m2", workstreamId: "cold-storage", targetRelease: null, type: "feature", kind: "planned", status: "planned" },
    { id: "entity-history", milestoneId: "m3", workstreamId: "entities-events", targetRelease: null, type: "feature", kind: "planned", status: "planned" },
    { id: "event-metric-query", milestoneId: "m3", workstreamId: "entities-events", targetRelease: null, type: "feature", kind: "planned", status: "planned" },
    { id: "external-datalink", milestoneId: "m3", workstreamId: "entities-events", targetRelease: null, type: "feature", kind: "planned", status: "planned" },
    { id: "native-multisignal", milestoneId: "m4", workstreamId: "multi-signal", targetRelease: null, type: "feature", kind: "carryover", status: "planned" },
  ];
  const sDel = roadmapSandbox.summarizeDelivery(synth48, "v0.1.0");
  assert.deepEqual([sDel.doneCount, sDel.inProgressCount, sDel.upNextCount, sDel.activeTotal, sDel.deferredCount], [20, 2, 10, 32, 1]);
  assert.deepEqual(JSON.parse(JSON.stringify(sDel.byKind)), { feature: { done: 16, total: 21 }, performance: { done: 4, total: 8 }, delivery: { done: 0, total: 3 } });
  const sRoll = roadmapSandbox.rollupWorkstreams(roadmapData.milestones, roadmapData.workstreams, synth48, "v0.1.0", "v1.0.0");
  assert.deepEqual(JSON.parse(JSON.stringify(sRoll.productTotals)), {
    totalKeys: 48, done: 20, applicable: 47, deferred: 1,
    currentDone: 20, currentTotal: 32, nextDone: 0, nextTotal: 9, futureTotal: 15, hasFutureItems: true,
  });
  const sMs = Object.fromEntries(sRoll.perMilestone.map(r => [r.milestone.id, r]));
  assert.deepEqual([sMs.m1.totalDone, sMs.m1.totalApplicable, sMs.m1.nextTotal], [20, 41, 9]);
  assert.deepEqual([sMs.m2.totalDone, sMs.m2.totalApplicable], [0, 2]);
  assert.deepEqual([sMs.m3.totalDone, sMs.m3.totalApplicable], [0, 3]);
  assert.deepEqual([sMs.m4.totalDone, sMs.m4.totalApplicable], [0, 1]);
  assert.equal(sRoll.byMilestoneWorkstream.get("m1:multi-signal").futureItems.length, 1);
  assert.equal(sRoll.byMilestoneWorkstream.get("m4:multi-signal").futureItems.length, 1);

  // Validate verified engineering timeline milestones tagged with valid workstreamId slugs
  const milestones = roadmapData.timeline;
  assert.ok(milestones.length >= 12, `Expected at least 12 timeline items, got ${milestones.length}`);
  assert.equal(milestones[milestones.length - 1].date, "2026-11-09");
  assert.ok(milestones.every(m => rollup.byWorkstream.has(m.workstreamId)));

  const asc = roadmapSandbox.filterAndSortMilestones(milestones, "all", "asc");
  assert.equal(asc.length, milestones.length);
  assert.equal(asc[0].date, "2026-11-09");
  assert.equal(asc[asc.length - 1].date, milestones[0].date);

  for (const [cat, minCount] of [["durability", 3], ["scale", 4], ["promql", 3], ["governance", 2]]) {
    const expected = milestones.filter(m => m.category === cat).length;
    assert.ok(expected >= minCount, `Expected at least ${minCount} ${cat} milestones`);
    assert.equal(roadmapSandbox.filterAndSortMilestones(milestones, cat, "desc").length, expected);
  }

  assert.deepEqual({ ...roadmapSandbox.detectInitialLang("", null) }, { lang: "en", persist: false });
  assert.deepEqual({ ...roadmapSandbox.detectInitialLang("", "zh") }, { lang: "zh", persist: false });
  assert.deepEqual({ ...roadmapSandbox.detectInitialLang("?lang=zh", "en") }, { lang: "zh", persist: true });
  assert.deepEqual({ ...roadmapSandbox.detectInitialLang("?lang=en", "zh") }, { lang: "en", persist: true });
}

// Validate single-source 2026-12-30 shared-cluster comparison JSON & validator
{
  const ccSource = path.join(__dirname, "cluster-comparison.js");
  const ccDataPath = path.join(__dirname, "cluster-comparison.json");
  const ccRaw = fs.readFileSync(ccDataPath, "utf8");
  const ccData = JSON.parse(ccRaw);
  const ccSandbox = {};
  vm.runInNewContext(fs.readFileSync(ccSource, "utf8"), ccSandbox, { filename: ccSource });
  assert.equal(typeof ccSandbox.validateClusterComparison, "function");
  assert.equal(typeof ccSandbox.localizedRoute, "function");
  assert.equal(ccSandbox.localizedRoute("/roadmap", "timeline", "en"), "/roadmap/?lang=en#timeline");
  assert.equal(ccSandbox.localizedRoute("/roadmap", "timeline", "zh"), "/roadmap/?lang=zh#timeline");
  assert.equal(ccSandbox.localizedRoute("/", "cluster-comparison", "en"), "/?lang=en#cluster-comparison");
  assert.equal(ccSandbox.localizedRoute("/", "cluster-comparison", "zh"), "/?lang=zh#cluster-comparison");
  ccSandbox.validateClusterComparison(ccData);
  assert.equal(ccData.schemaVersion, 1);
  assert.equal(ccData.date, "2026-12-30");
  assert.equal(ccData.visualComparisons.length, 4);
  assert.equal(ccData.neutralSummary.items.length, 2);
  assert.equal(ccData.writes.rows.length, 3);
  assert.equal(ccData.queries.rows.length, 6);
  assert.equal(ccData.resources.rows.length, 4);
  assert.equal(ccData.historicalArchive.items.length, 5);
  assert.equal(
    ccData.meta.evolutionNote.en,
    "This is a public starting baseline during active development; future optimizations on regex filtering, label lookups, and other paths will be re-measured under the same setup and logged here."
  );
  assert.equal(
    ccData.meta.evolutionNote.zh,
    "这是一组开发期的公开起跑线基线；后续在正则筛选、标签检索等路径上的优化会按同规格复测并记录在这里。"
  );
  assert.ok(!ccData.meta.lead.zh.includes("另行决定") && !ccData.meta.lead.en.includes("decided separately"));
  assert.ok(!ccData.neutralSummary.items[0].body.zh.includes("25.596") && !ccData.neutralSummary.items[0].body.en.includes("25.596"));
  assert.ok(!ccData.limits.items.some(i => i.zh.includes("另行决定") || i.en.includes("decided separately")));
  const dec18 = ccData.historicalArchive.items.find(x => x.date === "2026-12-18");
  assert.ok(dec18, "Expected 2026-12-18 archive entry");
  assert.doesNotMatch(dec18.title.en, /retired/i);
  assert.doesNotMatch(dec18.title.zh, /退役/);
  assert.match(dec18.limit.zh, /2026-12-19/);
  for (const required of [
    "6ac49a7cdde01aa49496d6aee3eba6795b63a5da",
    "sha256:f6aa758fa1888e21da4172a17394896196a39ae343478f5aa9d49e6aefd1d018",
    "v1.159.0-cluster",
    "f822a140…8c39f3f",
    "6998872d…b4d66c",
    "13cee54d…3de9fc",
    "f15d6b13",
    "677429f0",
    "1,487",
    "0.10%",
    "5,600",
    "7,200",
    "20006.50 / 20006.42 / 20005.67",
    "26.528 / 25.596 / 30.553",
    "45.817 / 47.345 / 59.258",
    "4.846 / 4.843 / 4.777",
    "7.210 / 7.159 / 6.761",
    "28.045 (5.579)",
    "81.355 (13.455)",
    "2.434 (0.175)",
    "52.579 (14.088)",
    "2.722 (0.105)",
    "244.76 (231.87–246.30)",
    "424.18 (418.60–424.70)",
    "245.54 (245.30–245.73)",
    "635.56 (629.68–638.59)",
    "174.57 (172.34–175.24)",
    "94.32 (92.62–95.32)",
    "rate_by_instance",
    "rate_pushdown",
    "range_rate",
    "fdatasync",
    "mTLS",
    "TCP",
  ]) {
    assert.ok(ccRaw.includes(required), `cluster-comparison.json missing required fact: ${required}`);
  }
  assert.doesNotMatch(ccRaw, /#\d+/, "cluster-comparison.json must not contain internal ticket numbers");
  assert.doesNotMatch(ccRaw, /\b(?:ctx|task|msg)_[a-z0-9]+\b/i, "cluster-comparison.json must not contain internal dispatch identifiers");
  assert.ok(!ccRaw.includes("v1.158.0"), "cluster-comparison.json must not include prior shared-cluster engineering baseline version");
  assert.doesNotMatch(ccRaw, /\b(?:10\.0|192\.168|172\.16)\./, "cluster-comparison.json must not contain private network addresses");
  for (const mutate of [
    x => { x.schemaVersion = 99; },
    x => { x.visualComparisons[0].groups[0].v = 9999; },
    x => { x.queries.rows.pop(); },
    x => { x.queries.rows[0].tone = "red"; },
    x => { x.historicalArchive.items[0].links[0].href = "http://example.com"; },
  ]) {
    const bad = structuredClone(ccData);
    mutate(bad);
    assert.throws(() => ccSandbox.validateClusterComparison(bad));
  }
}

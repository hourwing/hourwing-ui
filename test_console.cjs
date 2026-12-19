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
}

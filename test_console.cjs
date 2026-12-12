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
  assert.equal(sandbox.repairSummary({}), "");
  const repair = { backfill_slices: 2, backfill_rows: 52000, backfill_bytes: 110700838,
    last_backfill_success_ms: 1797048000000,
    last_backfill_failure: { timestamp_ms: 1797047000000, tablet: 7, sources: { 1: "export", 2: "rpc" } } };
  const detail = sandbox.repairSummary({ node_id: 3, repair });
  assert.match(detail, /52,000/);
  assert.match(detail, /Last success|最近成功/);
  assert.match(detail, /Tablet #7.*node-1 \(export\).*node-2 \(rpc\)/);
}

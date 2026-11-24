"use strict";

const $ = (id) => document.getElementById(id);
const number = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const activeStates = new Set(["starting", "running", "stopping"]);
const readyStates = new Set(["idle", "completed", "failed"]);
const runIdPattern = /^[a-f0-9]{32}$/;
const unmeasured = "尚未采样";
const runLabels = {
  idle: "等待开始",
  starting: "正在启动临时库",
  running: "正在写入",
  stopping: "正在清理",
  completed: "实测完成",
  failed: "实测失败",
  unavailable: "在线实测暂不可用",
  closed: "实测服务已停止",
};

async function api(url, options) {
  let response;
  try {
    response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
      ...options,
    });
  } catch (error) {
    throw new Error(error.name === "TimeoutError" ? "请求超时" : "无法连接到服务");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    const error = new Error(data?.error || `请求失败（HTTP ${response.status}）`);
    error.status = response.status;
    error.runId = data?.run_id;
    throw error;
  }
  return data;
}

function benchmarkRows(id, values) {
  const body = $(id);
  for (const row of values) {
    const tr = document.createElement("tr");
    for (const value of row) {
      const td = document.createElement("td");
      td.textContent = value;
      tr.append(td);
    }
    body.append(tr);
  }
}

async function benchmarks() {
  try {
    const data = await api("api/benchmarks");
    benchmarkRows("bench-r2", data.r2.rows.map(({concurrency, hourwing, vm}) => [
      concurrency, number.format(hourwing.rate), number.format(vm.rate),
      hourwing.running_disk.toFixed(4), vm.running_disk.toFixed(4),
      hourwing.restarted_disk.toFixed(4), vm.restarted_disk.toFixed(4),
    ]));
    benchmarkRows("bench", data.rows.map(({concurrency, cdb, vm}) => [
      concurrency, number.format(Math.round(cdb.rate)), number.format(Math.round(vm.rate)),
      cdb.disk.toFixed(4), vm.disk.toFixed(4),
    ]));
    $("memory").textContent = "早期版本单独运行 30 分钟的稳态内存，每条活跃序列约占时羽 " +
      data.rss.cdb.toFixed(1) + " 字节，VictoriaMetrics " + data.rss.vm.toFixed(1) + " 字节。";
  } catch {
    $("bench-error").hidden = false;
  }
}

const form = $("benchmark-form");
const anchor = $("run-anchor");
const scope = {
  long: [$("run-interval-preset"), $("run-duration-preset")],
  short: [$("run-interval"), $("run-duration")],
};
const seriesByMode = { long: "100000", short: "3" };
let mode = $("run-mode").value;
let latest;
let sending = false;
let reachable = false;
let actionError = "";
let pollError = "";
let revision = 0;
let pollTimer;

function text(id, value) {
  const node = $(id);
  if (node.textContent !== value) node.textContent = value;
  node.classList.toggle("run-unsampled", value === unmeasured);
}

function measure(value, unit = "") {
  return Number.isFinite(value) ? number.format(value) + unit : unmeasured;
}

function size(value) {
  if (!Number.isFinite(value)) return unmeasured;
  for (const [unit, bytes] of [["GiB", 2 ** 30], ["MiB", 2 ** 20], ["KiB", 2 ** 10]]) {
    if (value >= bytes) return measure(value / bytes, " " + unit);
  }
  return measure(value, " B");
}

function duration(seconds) {
  if (!Number.isFinite(seconds)) return unmeasured;
  if (seconds >= 3600 && seconds % 3600 === 0) return measure(seconds / 3600, " 小时");
  if (seconds >= 60 && seconds % 60 === 0) return measure(seconds / 60, " 分钟");
  return measure(seconds, " 秒");
}

function settings() {
  const [interval, length] = scope[mode];
  return {
    profile: "service",
    series: $("run-series").valueAsNumber,
    interval_seconds: Number(interval.value),
    duration_seconds: Number(length.value),
    write_concurrency: $("run-writers").valueAsNumber,
    query_concurrency: Number($("run-readers").value),
    batch_size: 1000,
  };
}

function updateStart() {
  $("run-start").disabled = sending || !reachable || !readyStates.has(latest?.state);
}

function updatePlan() {
  const { series, interval_seconds: interval, duration_seconds: length } = settings();
  $("run-duration").setCustomValidity(mode === "short" && length < interval ? "时长须至少等于上报间隔。" : "");
  const points = $("run-series").validity.valid && interval >= 1 && length >= interval
    && scope[mode].every(input => input.validity.valid)
    ? series * Math.ceil(length / interval)
    : null;
  text("run-plan-points", points === null ? "等待有效配置" : measure(points, " 点"));
  text("run-plan-rate", points === null ? "—" : measure(points / length, " 点/秒"));
}

function showMode() {
  for (const [key, fields] of Object.entries(scope)) {
    for (const field of fields) {
      field.disabled = key !== mode;
      field.closest("label").hidden = field.disabled;
    }
  }
  updatePlan();
}

$("run-mode").addEventListener("change", () => {
  seriesByMode[mode] = $("run-series").value;
  mode = $("run-mode").value;
  $("run-series").value = seriesByMode[mode];
  showMode();
});
form.addEventListener("input", updatePlan);
form.addEventListener("change", updatePlan);

function selectedId() {
  const hash = window.location.hash;
  const id = hash.slice(5);
  return hash.startsWith("#run-") && runIdPattern.test(id) ? id : null;
}

function pin(id) {
  if (runIdPattern.test(id)) history.replaceState(history.state, "", `#run-${id}`);
}

function link(id, runId) {
  const element = $(id);
  element.hidden = !runId;
  if (runId) element.href = `#run-${runId}`;
  else element.removeAttribute("href");
}

function runDetails(run) {
  const fields = [];
  if (Number.isFinite(run.series)) fields.push(measure(run.series, " 条活跃序列"));
  if (Number.isFinite(run.interval_seconds)) fields.push("每 " + duration(run.interval_seconds) + " 上报");
  if (Number.isFinite(run.duration_seconds)) fields.push("配置 " + duration(run.duration_seconds));
  if (Number.isFinite(run.write_concurrency)) fields.push("写入并发 " + measure(run.write_concurrency));
  if (Number.isFinite(run.query_concurrency)) {
    fields.push(run.query_concurrency === 0 ? "独立查询已关闭" : "独立查询并发 " + measure(run.query_concurrency));
  }
  if (Number.isFinite(run.planned_samples)) fields.push("本轮计划 " + measure(run.planned_samples, " 点"));
  if (Number.isFinite(run.elapsed_seconds)) fields.push("写入计时 " + duration(run.elapsed_seconds));
  return fields.join(" · ");
}

const writeMetrics = {
  "run-sent": ["sent_samples"],
  "run-samples": ["acknowledged_samples"],
  "run-write-errors": ["failed_requests"],
  "run-requests": ["acknowledged_requests"],
  "run-p95": ["p95_ack_ms", " 毫秒"],
  "run-p99": ["p99_ack_ms", " 毫秒"],
  "run-query-requests": ["query_requests"],
  "run-query-errors": ["failed_queries"],
  "run-query-incorrect": ["incorrect_queries"],
  "run-query-p95": ["p95_query_ms", " 毫秒"],
  "run-query-p99": ["p99_query_ms", " 毫秒"],
};
const resourceRows = [
  ["采样次数", "samples", measure],
  ["当前 RSS", "rss_bytes", size],
  ["峰值 RSS", "peak_rss_bytes", size],
  ["CPU 累计", "cpu_seconds", duration],
  ["当前 CPU", "cpu_percent", value => measure(value, "%")],
  ["平均 CPU", "average_cpu_percent", value => measure(value, "%")],
  ["峰值 CPU", "peak_cpu_percent", value => measure(value, "%")],
];
const diskRows = [
  ["WAL", "wal_bytes", size],
  ["索引", "index_bytes", size],
  ["数据", "data_bytes", size],
  ["其他", "other_bytes", size],
  ["文件总量", "total_bytes", size],
  ["实际占盘", "allocated_bytes", size],
  ["采样时间", "sampled_at_ms", sampleTime],
];
const queryNames = {
  instance_range: "实例范围查询",
  service_rate: "服务速率聚合",
  label_values: "标签值",
  series: "序列发现",
};
const queryStatuses = { correct: "结果正确", incorrect: "结果不符", error: "查询错误" };
const restartLabels = {
  pending: "等待重启读回",
  running: "正在重启核验",
  passed: "核验通过",
  failed: "核验失败",
  not_applicable: "本轮未执行",
};
const clock = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
});

function sampleTime(ms) {
  return Number.isFinite(ms) ? clock.format(ms) : unmeasured;
}

function renderTable(id, rows, columns) {
  const body = $(id);
  const values = rows.map(([label, key, format]) => [label, ...columns.map(item => format(item?.[key]))]);
  const signature = JSON.stringify(values);
  if (body.dataset.values === signature) return;
  body.dataset.values = signature;
  body.replaceChildren(...values.map(([name, ...entries]) => {
    const row = document.createElement("tr");
    const heading = document.createElement("th");
    heading.scope = "row";
    heading.textContent = name;
    row.append(heading);
    for (const entry of entries) {
      const cell = document.createElement("td");
      cell.textContent = entry;
      cell.classList.toggle("run-unsampled", entry === unmeasured);
      row.append(cell);
    }
    return row;
  }));
}

function renderQueries(queries) {
  $("run-query-details").hidden = !queries;
  const list = $("run-queries");
  const signature = JSON.stringify(queries || null);
  if (list.dataset.values === signature) return;
  list.dataset.values = signature;
  list.replaceChildren(...Object.entries(queryNames).flatMap(([key, label]) => {
    const sample = queries?.[key];
    if (!sample) return [];
    const item = document.createElement("li");
    const heading = document.createElement("strong");
    heading.textContent = label + " · " + (queryStatuses[sample.last_status] || unmeasured);
    const details = [
      "请求 " + measure(sample.requests),
      "错误 " + measure(sample.errors),
      "结果不符 " + measure(sample.incorrect),
      "P95 " + measure(sample.p95_ms, " 毫秒"),
      "P99 " + measure(sample.p99_ms, " 毫秒"),
    ];
    if (Number.isFinite(sample.last_result_count)) details.push("末次结果 " + measure(sample.last_result_count, " 条"));
    if (Number.isFinite(sample.last_window_start_ms) && Number.isFinite(sample.last_window_end_ms)) {
      details.push("末次窗口 " + sampleTime(sample.last_window_start_ms) + " 至 " + sampleTime(sample.last_window_end_ms));
    }
    if (sample.last_error) details.push(sample.last_error);
    const info = document.createElement("p");
    info.textContent = details.join(" · ");
    item.append(heading, info);
    return [item];
  }));
}

function renderRestart(restart) {
  text("run-restart-status", restartLabels[restart?.status] || unmeasured);
  const sampled = ["running", "passed", "failed"].includes(restart?.status);
  for (const key of ["expected", "checked", "missing", "incorrect", "errors"]) {
    text("run-restart-" + key, measure(sampled ? restart[key] : null));
  }
  const examples = restart?.examples ?? [];
  $("run-restart-details").hidden = !examples.length;
  const list = $("run-restart-examples");
  const signature = JSON.stringify(examples);
  if (list.dataset.values === signature) return;
  list.dataset.values = signature;
  list.replaceChildren(...examples.map(({ labels, timestamp_ms, expected, actual }) => {
    const item = document.createElement("li");
    const heading = document.createElement("strong");
    const { __name__: metric, ...dimensions } = labels;
    const tags = Object.entries(dimensions).map(([key, value]) => key + "=" + value);
    heading.textContent = [metric, ...tags].join(" · ");
    const info = document.createElement("p");
    info.textContent = sampleTime(timestamp_ms) + " · 预计 " + expected
      + " · 读回 " + (actual === null ? "缺失" : actual);
    item.append(heading, info);
    return item;
  }));
}

function renderRun() {
  const requested = selectedId();
  const current = latest?.run_id;
  const expired = requested && latest && requested !== current;
  const run = expired ? null : latest;
  const state = run?.state;
  const active = activeStates.has(state);
  const finished = state === "completed" || state === "failed";
  anchor.id = requested ? "run-" + requested : "run-anchor";
  link("run-link", run?.run_id);
  link("run-current-link", expired ? current : null);

  const status = expired ? "该实测回执已超出服务保留范围" :
    state === "running" && run.phase === "verifying" ? "正在重启并核验读回" :
      runLabels[state] || "正在读取实测状态…";
  text("run-status", sending ? "正在提交实测配置…" : status);
  const config = run?.run_id ? runDetails(run) : "";
  $("run-config").hidden = !config;
  text("run-config", config);
  const progress = $("run-progress");
  progress.hidden = !run?.run_id || !Number.isFinite(run.elapsed_seconds)
    || !Number.isFinite(run.duration_seconds) || run.duration_seconds <= 0;
  if (!progress.hidden) {
    progress.value = state === "completed" ? 1 : Math.min(1, run.elapsed_seconds / run.duration_seconds);
  }

  for (const [id, [key, unit]] of Object.entries(writeMetrics)) text(id, measure(run?.[key], unit));
  text("run-rate", measure(run?.elapsed_seconds > 0 ? run.samples_per_second : null, " 点/秒"));
  const writeNote = run?.last_write_error ? "最近写入错误：" + run.last_write_error : "";
  text("run-write-note", writeNote);
  $("run-write-note").hidden = !writeNote;
  text("run-missing-label", finished ? "全程缺点" : "已结算缺点");
  text("run-missing", measure(finished ? run?.missing_samples : run?.settled_missing_samples));
  text("run-query-history", duration(Number.isFinite(run?.history_sample_start_ms) ? run.history_coverage_seconds : null));
  renderQueries(run?.queries);

  const resources = run?.resources;
  renderTable("run-resources", resourceRows, [resources?.engine, resources?.load_generator]);
  const disks = [resources?.disk_runtime, resources?.disk_after_restart];
  renderTable("run-disk", diskRows, disks);
  const diskNote = disks.some(item => item?.raced_files > 0 || item?.unclassified_part_bytes > 0)
    ? "采样期间有文件变化或数据分区未能归类，分类值可能不完整。" : "";
  text("run-disk-note", diskNote);
  $("run-disk-note").hidden = !diskNote;
  renderRestart(run?.restart_verification);
  const errors = [run?.error, actionError, pollError].filter(Boolean).join(" · ");
  text("run-error", errors);
  $("run-error").hidden = !errors;
  const busyElsewhere = expired && activeStates.has(latest?.state);
  $("run-start").textContent = sending ? "正在提交…" : active || busyElsewhere ? "已有实测在运行" : "开始实测";
  updateStart();
}

async function refreshRun() {
  clearTimeout(pollTimer);
  if (sending) return;
  const epoch = revision;
  try {
    const run = await api("api/run");
    if (epoch !== revision) return;
    latest = run;
    reachable = true;
    pollError = "";
    if (!window.location.hash && run.run_id) pin(run.run_id);
  } catch (error) {
    if (epoch !== revision) return;
    reachable = false;
    pollError = "读取实测状态失败：" + error.message;
  } finally {
    if (epoch === revision) {
      renderRun();
      pollTimer = setTimeout(refreshRun, activeStates.has(latest?.state) ? 1000 : 3000);
    }
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  updatePlan();
  if ($("run-start").disabled || !form.reportValidity()) return;
  const params = settings();
  clearTimeout(pollTimer);
  revision++;
  sending = true;
  actionError = "";
  $("run-settings").disabled = true;
  renderRun();
  try {
    latest = await api("api/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
    pin(latest.run_id);
  } catch (error) {
    actionError = error.message;
    if (error.status === 409) pin(error.runId);
  } finally {
    sending = false;
    $("run-settings").disabled = false;
    reachable = false;
    renderRun();
    refreshRun();
  }
});

window.addEventListener("hashchange", () => {
  renderRun();
  if (selectedId()) anchor.scrollIntoView();
});
if (window.location.pathname.startsWith("/bench/")) {
  $("prometheus-link").hidden = false;
}
showMode();
renderRun();
benchmarks();
refreshRun();

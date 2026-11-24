"use strict";

const $ = (id) => document.getElementById(id);
const number = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const activeStates = new Set(["starting", "running", "stopping"]);
const runLabels = {
  idle: "等待开始",
  starting: "正在启动临时库",
  running: "正在写入并等待确认",
  stopping: "正在清理",
  completed: "实测完成",
  failed: "实测失败",
  unavailable: "实时实测暂不可用",
  closed: "实测服务已停止",
};

async function api(url, options) {
  const response = await fetch(url, { cache: "no-store", ...options });
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    throw Error(data?.error || `请求失败（HTTP ${response.status}）`);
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

let state = "loading";
let sending = false;
let requestError = "";
let revision = 0;

function setError(message) {
  $("run-error").textContent = message;
  $("run-error").hidden = !message;
}

function setStartDisabled() {
  $("run-start").disabled = sending || !["idle", "completed", "failed"].includes(state);
}

function showRun(run) {
  state = run.state;
  for (const [id, value] of [
    ["run-rate", run.samples_per_second],
    ["run-p95", run.p95_ack_ms],
    ["run-samples", run.acknowledged_samples],
    ["run-requests", run.acknowledged_requests],
  ]) {
    $(id).textContent = Number.isFinite(value) ? number.format(value) : "—";
  }
  const elapsed = Math.min(run.elapsed_seconds || 0, run.duration_seconds || 0);
  $("run-progress").value = state === "completed" ? 1 : elapsed / (run.duration_seconds || 1);
  const details = run.run_id
    ? ` · ${number.format(run.series)} 条序列 · 每 ${run.interval_seconds} 秒上报 · ${number.format(elapsed)} / ${run.duration_seconds} 秒`
    : "";
  const failures = run.failed_requests ? ` · ${run.failed_requests} 批失败` : "";
  $("run-status").textContent = (runLabels[state] || "实测状态未知") + details + failures;
  setError(run.error || requestError);
  setStartDisabled();
}

async function refreshRun() {
  const current = revision;
  try {
    if (!sending) {
      const run = await api("api/run");
      if (current === revision) showRun(run);
    }
  } catch (error) {
    if (current === revision) {
      setError(requestError || "读取实测状态失败：" + error.message);
    }
  } finally {
    setTimeout(refreshRun, activeStates.has(state) ? 1000 : 3000);
  }
}

$("benchmark-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if ($("run-start").disabled) return;
  const params = {
    series: $("run-series").valueAsNumber,
    interval_seconds: $("run-interval").valueAsNumber,
    duration_seconds: $("run-duration").valueAsNumber,
  };
  if (params.duration_seconds < params.interval_seconds) {
    requestError = "运行时长须至少等于上报间隔。";
    setError(requestError);
    return;
  }
  revision++;
  sending = true;
  requestError = "";
  setError("");
  setStartDisabled();
  try {
    showRun(await api("api/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    }));
  } catch (error) {
    requestError = error.message;
    setError(requestError);
  } finally {
    sending = false;
    setStartDisabled();
  }
});

if (window.location.pathname.startsWith("/bench/")) {
  $("prometheus-link").hidden = false;
  const description = $("run-description");
  description.textContent = "在共享广州机上" + description.textContent;
}
benchmarks();
refreshRun();

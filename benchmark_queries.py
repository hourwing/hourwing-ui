# SPDX-License-Identifier: Apache-2.0
"""Query the private engine and check results against ACKed service batches."""

from __future__ import annotations

import http.client
import json
import math
import subprocess
import time
from dataclasses import dataclass, field
from functools import cached_property
from urllib.parse import urlencode

from benchmark_observability import Latencies
from benchmark_workload import (
    COUNTER, SERIES_PER_INSTANCE, AckLedger, ServiceWorkload, counter_value, labels, sample_value, selector,
)

QUERY_KINDS = ("instance_range", "service_rate", "label_values", "series")
QUERY_WINDOW_SECONDS = 3600
_REQUEST_TIMEOUT = 5.0
_MAX_RESPONSE_BYTES = 2 * 1024 * 1024
_RESTART_SERIES = 24


class QueryError(RuntimeError):
    pass


def _seconds(stamp_ms: int) -> str:
    return f"{stamp_ms / 1000:.3f}"


class NativeQueries:
    def __init__(self, process: subprocess.Popen, port: int):
        self.process = process
        self.port = port

    def get(self, path: str, parameters: dict) -> tuple[object, float]:
        started = time.monotonic()
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=_REQUEST_TIMEOUT)
        try:
            conn.connect()
            if self.process.poll() is not None:
                raise QueryError("Private Hourwing process stopped")
            conn.request("GET", path + "?" + urlencode(parameters, doseq=True))
            with conn.getresponse() as response:
                if response.status != 200:
                    raise QueryError(f"HTTP {response.status}")
                content = response.read(_MAX_RESPONSE_BYTES + 1)
        except (OSError, http.client.HTTPException) as exc:
            raise QueryError(type(exc).__name__) from exc
        finally:
            conn.close()
        elapsed = (time.monotonic() - started) * 1000
        if len(content) > _MAX_RESPONSE_BYTES:
            raise QueryError("Native query response exceeded the size limit")
        try:
            result = json.loads(content)
        except (UnicodeError, ValueError) as exc:
            raise QueryError("Invalid native query JSON") from exc
        if not isinstance(result, dict) or result.get("status") != "success" or "data" not in result:
            raise QueryError("Native query did not report success")
        if result.get("warnings"):
            raise QueryError("Native query reported warnings")
        return result["data"], elapsed

    def range(self, expression: str, start: int, end: int, step_seconds: int) -> tuple[object, float]:
        return self.get("/api/v1/query_range", {
            "query": expression, "start": _seconds(start), "end": _seconds(end),
            "step": step_seconds, "lookback_delta": "0.001", "timeout": "4s",
        })


def _points(data: object, expected_labels: dict[str, str]) -> dict[int, float]:
    if not isinstance(data, dict) or data.get("resultType") != "matrix" or not isinstance(data.get("result"), list):
        raise ValueError("Expected a range-query matrix")
    rows = data["result"]
    if not rows:
        return {}
    if len(rows) != 1 or rows[0]["metric"] != expected_labels:
        raise ValueError("Unexpected series labels or more than one result series")
    result = {}
    for timestamp, raw in rows[0]["values"]:
        stamp = round(timestamp * 1000)
        value = float(raw)
        if stamp in result or not math.isfinite(value) or abs(timestamp * 1000 - stamp) > 0.001:
            raise ValueError("Invalid or repeated range-query point")
        result[stamp] = value
    if not result or list(result) != sorted(result):
        raise ValueError("Range query returned an empty or unsorted series")
    return result


@dataclass(frozen=True)
class QueryResult:
    start_ms: int
    end_ms: int
    history_coverage_seconds: float
    elapsed_ms: float
    status: str
    count: int | None = None
    error: str | None = None


@dataclass
class QuerySummary:
    latency: Latencies = field(default_factory=Latencies)
    errors: int = 0
    incorrect: int = 0
    last: QueryResult | None = None

    def record(self, result: QueryResult) -> None:
        self.latency.add(result.elapsed_ms)
        self.errors += result.status == "error"
        self.incorrect += result.status == "incorrect"
        if self.last is None or result.end_ms >= self.last.end_ms:
            self.last = result

    def snapshot(self) -> dict:
        p95, p99 = self.latency.quantiles()
        last = self.last
        return {
            "requests": self.latency.count, "errors": self.errors, "incorrect": self.incorrect,
            "p95_ms": p95, "p99_ms": p99,
            "last_window_start_ms": last.start_ms if last else None,
            "last_window_end_ms": last.end_ms if last else None,
            "last_history_coverage_seconds": last.history_coverage_seconds if last else None,
            "last_result_count": last.count if last else None,
            "last_status": last.status if last else None,
            "last_error": last.error if last else None,
        }


class QueryOracle:
    def __init__(self, workload: ServiceWorkload, ledger: AckLedger):
        self.workload = workload
        self.ledger = ledger

    @cached_property
    def step_seconds(self) -> int:
        interval = self.workload.interval_seconds
        # Every evaluation grid contains the latest settled scrape, even for short
        # configurations whose interval is not a divisor of an hour.
        return interval if QUERY_WINDOW_SECONDS % interval == 0 else 1

    def _service_rates(self, evaluations: range) -> dict[int, float]:
        workload = self.workload
        interval = workload.interval_ms
        width = 4 * interval
        samples_by_batch: dict[int, list[int]] = {}
        for index in workload.service_indices:
            samples_by_batch.setdefault(index // workload.batch_size, []).append(index)
        expected = {}
        for stamp in evaluations:
            end = (stamp - workload.epoch_ms) // interval
            start = (stamp - workload.epoch_ms - width) // interval
            contributions = []
            for batch, indices in samples_by_batch.items():
                ticks = [tick for tick in range(max(0, start + 1), end + 1) if self.ledger.acknowledged(tick, batch)]
                if len(ticks) < 2:
                    continue
                first, last = ticks[0], ticks[-1]
                span = (last - first) * interval
                average = span / (len(ticks) - 1)
                to_start = workload.timestamp(first) - (stamp - width)
                to_end = stamp - workload.timestamp(last)
                extent = span + sum(gap if gap < 1.1 * average else average / 2 for gap in (to_start, to_end))
                for index in indices:
                    # These counters start far above zero, do not reset and run on a fixed millisecond grid.
                    instance = index // SERIES_PER_INSTANCE
                    delta = counter_value(instance, last) - counter_value(instance, first)
                    contributions.append(delta * extent / span / (width / 1000))
            if contributions:
                expected[stamp] = math.fsum(contributions)
        return expected

    def measure(
        self, native: NativeQueries, kind: str, frontier: int, first: int | None, last: int | None,
    ) -> QueryResult:
        workload = self.workload
        end = workload.timestamp(frontier)
        start = end - QUERY_WINDOW_SECONDS * 1000
        coverage = 0.0 if first is None or last is None else max(
            0, workload.timestamp(last) - max(start, workload.timestamp(first))
        ) / 1000
        started = time.monotonic()
        count = None
        elapsed = 0.0
        try:
            if kind in ("instance_range", "service_rate"):
                count, elapsed, valid = self._range(native, kind, start, end)
            else:
                count, elapsed, valid = self._discovery(native, kind, start, end, frontier)
        except QueryError as exc:
            return QueryResult(start, end, coverage, (time.monotonic() - started) * 1000, "error", error=str(exc))
        except (KeyError, TypeError, ValueError, OverflowError) as exc:
            return QueryResult(start, end, coverage, (time.monotonic() - started) * 1000, "incorrect",
                               error=f"Invalid {kind} result ({type(exc).__name__})")
        return QueryResult(start, end, coverage, elapsed, "correct" if valid else "incorrect", count,
                           None if valid else "Result differs from ACKed workload")

    def _range(self, native: NativeQueries, kind: str, start: int, end: int) -> tuple[int, float, bool]:
        workload = self.workload
        index = workload.instance_index
        label_set = labels(index) if kind == "instance_range" else {"service": workload.service_labels["service"]}
        if kind == "instance_range":
            expression = selector(label_set)
        else:
            counter = selector({"__name__": COUNTER, **workload.service_labels})
            expression = f"sum by (service) (rate({counter}[{4 * workload.interval_seconds}s]))"
        data, elapsed = native.range(expression, start, end, self.step_seconds)
        actual = _points(data, label_set)
        # The full hour goes to the engine; there were no points before this run started.
        step_ms = self.step_seconds * 1000
        first_evaluation = start + max(0, -((start - workload.epoch_ms) // step_ms)) * step_ms
        evaluations = range(first_evaluation, end + 1, step_ms)
        if kind == "service_rate":
            expected = self._service_rates(evaluations)
        else:
            expected = {}
            for stamp in evaluations:
                tick, offset = divmod(stamp - workload.epoch_ms, workload.interval_ms)
                if offset == 0 and self.ledger.acknowledged(tick, index // workload.batch_size):
                    expected[stamp] = sample_value(index, tick)
            return len(actual), elapsed, actual == expected
        valid = actual.keys() == expected.keys() and all(
            math.isclose(actual[stamp], value, rel_tol=1e-10, abs_tol=1e-10) for stamp, value in expected.items()
        )
        return len(actual), elapsed, valid

    def _discovery(
        self, native: NativeQueries, kind: str, start: int, end: int, frontier: int,
    ) -> tuple[int, float, bool]:
        workload = self.workload
        path = "/api/v1/label/instance/values" if kind == "label_values" else "/api/v1/series"
        data, elapsed = native.get(path, {
            "match[]": selector({"__name__": COUNTER, **workload.service_labels}),
            "start": _seconds(start), "end": _seconds(end),
        })
        if not isinstance(data, list):
            raise ValueError("Expected a discovery array")
        first = max(0, -((workload.epoch_ms - start) // workload.interval_ms))
        batches = {index // workload.batch_size for index in workload.service_indices}
        visible = {
            batch for batch in batches if any(self.ledger.acknowledged(tick, batch) for tick in range(first, frontier + 1))
        }
        expected = [
            labels(index) for index in workload.service_indices if index // workload.batch_size in visible
        ]
        if kind == "label_values":
            return len(data), elapsed, sorted(data) == sorted(row["instance"] for row in expected)
        return len(data), elapsed, sorted(map(_label_key, data)) == sorted(map(_label_key, expected))

    def restart_points(self, tick_count: int) -> dict[int, tuple[int, ...]]:
        workload = self.workload
        # Evenly cover the series space, always include the instance query series and
        # confirmed batches at the edges, even when some writes missed their deadline.
        indices = {position * (workload.series - 1) // (_RESTART_SERIES - 1) for position in range(_RESTART_SERIES)}
        indices.update(index for index in (0, 1, 12, 14) if index < workload.series)
        for position in (self.ledger.first_ack, self.ledger.last_ack):
            if position is not None:
                indices.add(position[1] * workload.batch_size)
        result = {}
        for index in sorted(indices):
            acknowledged = [
                tick for tick in range(tick_count) if self.ledger.acknowledged(tick, index // workload.batch_size)
            ]
            if acknowledged:
                result[index] = tuple(sorted({acknowledged[0], acknowledged[len(acknowledged) // 2], acknowledged[-1]}))
        return result

    def read_restart_points(self, native: NativeQueries, index: int, ticks: tuple[int, ...]) -> dict[int, float]:
        label_set = labels(index)
        workload = self.workload
        data, _ = native.range(
            selector(label_set), workload.timestamp(ticks[0]), workload.timestamp(ticks[-1]), workload.interval_seconds
        )
        return _points(data, label_set)


def _label_key(label_set: dict) -> tuple:
    return tuple(sorted(label_set.items()))

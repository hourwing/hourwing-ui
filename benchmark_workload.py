# SPDX-License-Identifier: Apache-2.0
"""Deterministic service workload and its compact acknowledgement ledger."""

from __future__ import annotations

import struct
from dataclasses import dataclass, field
from itertools import accumulate

from remote_write import remote_write

COUNTER = "hourwing_bench_http_requests_total"
GAUGE = "hourwing_bench_inflight_requests"
BUCKET = "hourwing_bench_request_duration_seconds_bucket"
_BUCKETS = ("0.005", "0.01", "0.025", "0.05", "0.1", "0.25", "0.5", "1", "2.5", "5", "+Inf")
_METRICS = (
    (COUNTER, None), (GAUGE, None),
    *((BUCKET, edge) for edge in _BUCKETS),
    ("hourwing_bench_request_duration_seconds_count", None),
    ("hourwing_bench_request_duration_seconds_sum", None),
    ("hourwing_bench_response_bytes_total", None),
)
SERIES_PER_INSTANCE = len(_METRICS)
_CLUSTERS = ("gz-prod-a", "gz-prod-b", "sh-prod-a", "bj-prod-a", "gz-staging")
# Larger services have more replicas. Cluster and service assignments have distinct periods.
_SERVICES = (
    ("edge", "api-gateway"), ("edge", "web"), ("edge", "auth"),
    ("commerce", "checkout"), ("commerce", "catalog"), ("commerce", "orders"),
    ("data", "search"), ("data", "events"), ("platform", "scheduler"), ("platform", "worker"),
)
_SERVICE_DISTRIBUTION = tuple(
    slot for slot, weight in enumerate((18, 23, 10, 11, 9, 7, 7, 4, 3, 8)) for _ in range(weight)
)
WORKLOAD_VERSION = "service-v1"

# A repeating deterministic trace of request durations in microseconds. An
# instance's counter is its position in this trace, with a per-instance phase.
_REQUEST_US = (
    3100, 42000, 121000, 8700, 62000, 21000, 16100, 180000, 17300, 55500, 620000,
    20400, 11100, 70000, 32000, 920000, 1600, 35000, 18200, 161000, 36200, 4400,
    46500, 71500, 2890000, 17100, 6100, 125000, 29200, 12500, 6210000, 252000,
)
_LATENCY_PREFIX = tuple(
    (0, *accumulate(duration <= round(float(edge) * 1_000_000) for duration in _REQUEST_US))
    for edge in _BUCKETS[:-1]
)
_DURATION_PREFIX = (0, *accumulate(_REQUEST_US))


def _base_labels(instance: int) -> dict[str, str]:
    cluster = _CLUSTERS[(instance * 37 % 101) * len(_CLUSTERS) // 101]
    namespace, service = _SERVICES[_SERVICE_DISTRIBUTION[instance * 47 % 100]]
    return {
        "cluster": cluster, "namespace": namespace, "service": service,
        "instance": f"{service}-{instance:05d}:9100",
    }


def labels(index: int) -> dict[str, str]:
    instance, slot = divmod(index, SERIES_PER_INSTANCE)
    name, edge = _METRICS[slot]
    result = {"__name__": name, **_base_labels(instance)}
    if edge is not None:
        result["le"] = edge
    return result


def counter_value(instance: int, tick: int) -> int:
    cycles, remainder = divmod(tick, 8)
    return 10_000 + instance % 211 + tick * (12 + instance % 7) + cycles * 28 + remainder * (remainder - 1) // 2


def _trace_total(prefix: tuple[int, ...], start: int, count: int) -> int:
    cycles, end = divmod(start + count, len(_REQUEST_US))
    return cycles * prefix[-1] + prefix[end] - prefix[start]


def sample_value(index: int, tick: int) -> float:
    instance, slot = divmod(index, SERIES_PER_INSTANCE)
    counter = counter_value(instance, tick)
    if slot == 0:
        return float(counter)
    if slot == 1:
        return float(1 + (instance * 13 + tick * 7 + tick // 11) % 73)
    bucket = slot - 2
    phase = instance * 17 % len(_REQUEST_US)
    if bucket < len(_LATENCY_PREFIX):
        return float(_trace_total(_LATENCY_PREFIX[bucket], phase, counter))
    if bucket <= len(_BUCKETS):
        return float(counter)
    if bucket == len(_BUCKETS) + 1:
        return _trace_total(_DURATION_PREFIX, phase, counter) / 1_000_000
    return float(counter * (128 + instance % 101) + tick * 11)


def selector(label_set: dict[str, str]) -> str:
    metric = label_set.get("__name__", "")
    pairs = ",".join(f'{key}="{value}"' for key, value in label_set.items() if key != "__name__")
    return f"{metric}{{{pairs}}}"


@dataclass
class ServiceWorkload:
    series: int
    interval_seconds: int
    batch_size: int
    epoch_ms: int
    instance_index: int = field(init=False)
    service_indices: tuple[int, ...] = field(init=False)
    service_labels: dict[str, str] = field(init=False)

    def __post_init__(self) -> None:
        self.instance_index = min(1, self.series - 1)
        self.service_labels = {key: value for key, value in _base_labels(0).items() if key != "instance"}
        indices = []
        for index in range(0, self.series, SERIES_PER_INSTANCE):
            group = _base_labels(index // SERIES_PER_INSTANCE)
            if all(group[key] == value for key, value in self.service_labels.items()):
                indices.append(index)
        self.service_indices = tuple(indices)

    @property
    def interval_ms(self) -> int:
        return self.interval_seconds * 1000

    def timestamp(self, tick: int) -> int:
        return self.epoch_ms + tick * self.interval_ms

    def batch(self, batch: int, tick: int) -> tuple[bytes, int]:
        first = batch * self.batch_size
        stop = min(first + self.batch_size, self.series)
        stamp = self.timestamp(tick)
        return remote_write(
            {
                "labels": labels(index),
                "timestamp_ms": stamp,
                "value_bits": struct.pack(">d", sample_value(index, tick)).hex(),
            }
            for index in range(first, stop)
        ), stop - first

    def count(self, first: int, past_last: int) -> int:
        return min(self.series, past_last * self.batch_size) - first * self.batch_size


class AckLedger:
    """One bit per batch and tick. Only the published prefix is read concurrently."""

    def __init__(self, ticks: int, batches: int):
        self._batches = batches
        self._stride = (batches + 7) // 8
        self._bits = bytearray(ticks * self._stride)
        self._remaining = [batches] * ticks
        self.points = [0] * ticks
        self.frontier = -1
        self.first_ack: tuple[int, int] | None = None
        self.last_ack: tuple[int, int] | None = None
        self.first_published: int | None = None
        self.last_published: int | None = None

    def settle(self, tick: int, count: int = 1, *, batch: int = 0, points: int = 0) -> None:
        # All writers and the scheduler call this under the benchmark status lock.
        if points:
            byte = tick * self._stride + batch // 8
            self._bits[byte] |= 1 << (batch % 8)
            position = (tick, batch)
            self.first_ack = position if self.first_ack is None else min(position, self.first_ack)
            self.last_ack = position if self.last_ack is None else max(position, self.last_ack)
            self.points[tick] += points
        self._remaining[tick] -= count
        while self.frontier + 1 < len(self._remaining) and self._remaining[self.frontier + 1] == 0:
            self.frontier += 1
            if self.points[self.frontier]:
                if self.first_published is None:
                    self.first_published = self.frontier
                self.last_published = self.frontier

    def acknowledged(self, tick: int, batch: int) -> bool:
        # A caller holds a snapshot of the frontier so this row is immutable.
        byte = tick * self._stride + batch // 8
        return bool(self._bits[byte] & (1 << (batch % 8)))

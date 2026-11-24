# SPDX-License-Identifier: Apache-2.0
"""Prometheus v1 writer adapted from Hourwing's bench/scale-oracle/reconcile.py at d9d14ab."""

WRITE_HEADERS = {
    "Content-Type": "application/x-protobuf",
    "Content-Encoding": "snappy",
    "X-Prometheus-Remote-Write-Version": "0.1.0",
}


def varint(value):
    result = bytearray()
    while value >= 128:
        result.append((value & 127) | 128)
        value >>= 7
    result.append(value)
    return bytes(result)


def field(tag, data):
    return bytes([tag]) + varint(len(data)) + data


def remote_write(rows, *, gauge_metadata=()):
    raw = bytearray()
    for row in rows:
        labels = bytearray()
        for name, value in sorted(row["labels"].items()):
            label = field(10, name.encode()) + field(18, value.encode())
            labels.extend(field(10, label))
        value_le = bytes.fromhex(row["value_bits"])[::-1]
        sample = b"\x09" + value_le + b"\x10" + varint(row["timestamp_ms"])
        raw.extend(field(10, labels + field(18, sample)))

    for name, help_text in gauge_metadata:
        # WriteRequest.metadata (3): GAUGE (type=2), metric_family_name (2), help (4).
        record = b"\x08\x02" + field(18, name.encode()) + field(34, help_text.encode())
        raw.extend(field(26, record))

    # A raw Snappy block with a single literal, as used by the engine's test client.
    if not raw:
        return b"\x00"
    length_minus_one = len(raw) - 1
    if length_minus_one < 60:
        tag = bytes([length_minus_one << 2])
    else:
        width = (length_minus_one.bit_length() + 7) // 8
        tag = bytes([(59 + width) << 2]) + length_minus_one.to_bytes(width, "little")
    return varint(len(raw)) + tag + raw

#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""LIVE-002 harness.log 只读扫描。

只读打开日志文件（不写、不改、不加锁、不做轮转）。宿主进程正持有该文件，
因此本脚本以共享读方式打开，且不计算文件 hash（Get-FileHash 会因占用失败，见产物）。

输出 artifacts/LIVE-002-harness-log-scan.json，供产物生成脚本引用，避免人工转录计数。
"""
import json
import re
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path

LOG = Path(r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log")
HERE = Path(__file__).resolve().parent
OUT = HERE / "LIVE-002-harness-log-scan.json"
CST = timezone(timedelta(hours=8))

TS = re.compile(r"^\[(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3})Z\]")

GROUPS = {
    "dsh-agent-team": r"dsh-agent-team",
    "candidate:model-dispatch": r"model-dispatch|modelDispatch",
    "candidate:p0": r"p0-contract|p0-adapter|p0-store|p0-read|p0-api",
    "candidate:DISPATCH_DISABLED": r"DISPATCH_DISABLED",
    "candidate:CHOICE_REQUIRED": r"CHOICE_REQUIRED",
    "candidate:MODEL_SERVICES_UNAVAILABLE": r"MODEL_SERVICES_UNAVAILABLE",
    "workbench": r"workbench",
}


def ts_of(line):
    m = TS.match(line)
    return m.group(1) if m else None


def to_local(z):
    if not z:
        return None
    d = datetime.strptime(z, "%Y-%m-%dT%H:%M:%S.%f").replace(tzinfo=timezone.utc)
    return d.astimezone(CST).isoformat(timespec="milliseconds")


def main():
    raw = LOG.read_bytes()
    text = raw.decode("utf-8", "replace")
    lines = text.splitlines()
    doc = {
        "task": "LIVE-002",
        "path": str(LOG),
        "readMode": "read-only, shared read; no write, no rotation, no lock",
        "sizeBytesAtRead": len(raw),
        "lineCountAtRead": len(lines),
        "hashNote": "未计算 SHA256：宿主进程持有该文件，Get-FileHash 报“正由另一进程使用”（见命令记录）；不强行复制/解锁。",
        "firstTimestampUtc": ts_of(lines[0]) if lines else None,
        "firstTimestampLocal": to_local(ts_of(lines[0]) if lines else None),
        "lastTimestampUtc": None,
        "lastTimestampLocal": None,
        "groups": {},
    }
    for line in reversed(lines):
        z = ts_of(line)
        if z:
            doc["lastTimestampUtc"] = z
            doc["lastTimestampLocal"] = to_local(z)
            break

    for name, pat in GROUPS.items():
        rx = re.compile(pat, re.IGNORECASE)
        hits = [(i + 1, ln) for i, ln in enumerate(lines) if rx.search(ln)]
        entry = {
            "pattern": pat,
            "count": len(hits),
            "firstLine": None,
            "lastLine": None,
            "firstTimestampLocal": None,
            "lastTimestampLocal": None,
            "lastSamples": [],
        }
        if hits:
            entry["firstLine"] = hits[0][0]
            entry["lastLine"] = hits[-1][0]
            entry["firstTimestampLocal"] = to_local(ts_of(hits[0][1]))
            entry["lastTimestampLocal"] = to_local(ts_of(hits[-1][1]))
            entry["lastSamples"] = [
                {"line": n, "timestampLocal": to_local(ts_of(ln)), "text": ln[:400]}
                for n, ln in hits[-8:]
            ]
        doc["groups"][name] = entry

    OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"LOG={doc['path']}")
    print(f"SIZE={doc['sizeBytesAtRead']} LINES={doc['lineCountAtRead']}")
    print(f"RANGE_LOCAL={doc['firstTimestampLocal']} .. {doc['lastTimestampLocal']}")
    for name, e in doc["groups"].items():
        print(f"GROUP {name:<38} count={e['count']:<5} firstL={e['firstLine']} lastL={e['lastLine']} lastLocal={e['lastTimestampLocal']}")
    print(f"WROTE {OUT} ({OUT.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
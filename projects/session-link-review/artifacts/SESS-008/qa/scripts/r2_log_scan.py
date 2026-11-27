#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""SESS-008 (round 2, test_engineer) — harness.log scan.

READ-ONLY: opens harness.log in text mode 'r' and never writes to it.
Scans for:
  * host restart markers ("Harness process exited", "[desktop] starting", "Harness process started")
  * plugin load/registration lines mentioning dsh-agent-team
  * the "请选择主会话" member-session gate warnings
  * the un-attributed ESM URL scheme errors
  * skill-registry warning clusters around the two message deliveries (06:04:46.982Z / 06:04:51.958Z)

Usage: python r2_log_scan.py --log <harness.log> --out-log <path>
"""
import argparse
import datetime
import json
import os
import re
import sys

RESTART_RE = re.compile(r"Harness process exited|Harness process started|\[desktop\] starting|\[desktop\] endpoint|Harness process started")
PLUGIN_RE = re.compile(r"dsh-agent-team")
MEMBER_GATE_RE = re.compile(r"请选择主会话")
ESM_RE = re.compile(r"ERR_UNSUPPORTED_ESM_URL_SCHEME")
SKILLREG_RE = re.compile(r"skill-registry", re.I)

DELIVERY_WINDOWS = [
    ("msg1_delivery_accepted", "2026-11-27T06:04:46.982Z", "2026-11-27T06:04:46.943Z"),
    ("msg2_delivery_accepted", "2026-11-27T06:04:51.958Z", "2026-11-27T06:04:51.834Z"),
]

ISO_RE = re.compile(r"^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)")


def parse_ts(line):
    m = ISO_RE.match(line)
    if not m:
        return None
    return datetime.datetime.strptime(m.group(1), "%Y-%m-%dT%H:%M:%S.%fZ")


def to_dt(s):
    return datetime.datetime.strptime(s, "%Y-%m-%dT%H:%M:%S.%fZ")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--log", required=True)
    ap.add_argument("--out-log", required=True)
    ap.add_argument("--out-json", default=None)
    args = ap.parse_args()

    st = os.stat(args.log)
    lines_out = []
    res = {
        "logPath": os.path.abspath(args.log),
        "logBytes": st.st_size,
        "logMtimeLocal": datetime.datetime.fromtimestamp(st.st_mtime).isoformat(),
        "restartMarkers": [],
        "pluginLines": [],
        "memberGateLines": [],
        "esmErrorLines": [],
        "skillRegistryLines": [],
        "deliveryWindows": {},
        "lineCount": 0,
        "firstTs": None,
        "lastTs": None,
    }

    with open(args.log, "r", encoding="utf-8", errors="replace") as fh:
        for line in fh:
            res["lineCount"] += 1
            ts = parse_ts(line)
            if ts:
                if res["firstTs"] is None:
                    res["firstTs"] = ts.isoformat()
                res["lastTs"] = ts.isoformat()
            if RESTART_RE.search(line):
                res["restartMarkers"].append(line.rstrip("\n"))
            if PLUGIN_RE.search(line):
                res["pluginLines"].append(line.rstrip("\n"))
            if MEMBER_GATE_RE.search(line):
                res["memberGateLines"].append(line.rstrip("\n"))
            if ESM_RE.search(line):
                res["esmErrorLines"].append(line.rstrip("\n"))
            if SKILLREG_RE.search(line):
                res["skillRegistryLines"].append(line.rstrip("\n"))

    for name, center, created in DELIVERY_WINDOWS:
        c = to_dt(center)
        cr = to_dt(created)
        lo = c - datetime.timedelta(minutes=5)
        hi = c + datetime.timedelta(minutes=5)
        res["deliveryWindows"][name] = {
            "createdAt": created,
            "deliveryAcceptedAt": center,
            "windowStartUtc": lo.isoformat(),
            "windowEndUtc": hi.isoformat(),
            "skillRegistryLines": [],
            "pluginLines": [],
        }

    # second pass for the delivery windows (need chronological neighbour context)
    with open(args.log, "r", encoding="utf-8", errors="replace") as fh:
        for line in fh:
            ts = parse_ts(line)
            if not ts:
                continue
            for name, cfg in res["deliveryWindows"].items():
                lo = to_dt(cfg["windowStartUtc"])
                hi = to_dt(cfg["windowEndUtc"])
                if lo <= ts <= hi:
                    if SKILLREG_RE.search(line):
                        cfg["skillRegistryLines"].append(line.rstrip("\n"))
                    if PLUGIN_RE.search(line):
                        cfg["pluginLines"].append(line.rstrip("\n"))

    def dump(title, arr):
        lines_out.append("")
        lines_out.append("=== %s (count=%d) ===" % (title, len(arr)))
        for x in arr:
            lines_out.append(x)

    lines_out.append("LOG: %s" % res["logPath"])
    lines_out.append("LOG bytes: %d" % res["logBytes"])
    lines_out.append("LOG mtime local: %s" % res["logMtimeLocal"])
    lines_out.append("LOG line count: %d" % res["lineCount"])
    lines_out.append("LOG first ts: %s" % res["firstTs"])
    lines_out.append("LOG last  ts: %s" % res["lastTs"])
    dump("HOST RESTART MARKERS", res["restartMarkers"])
    dump("MEMBER-SESSION GATE ('请选择主会话')", res["memberGateLines"])
    dump("UN-ATTRIBUTED ESM URL SCHEME ERRORS", res["esmErrorLines"])
    dump("dsh-agent-team MENTIONS", res["pluginLines"])
    lines_out.append("")
    lines_out.append("=== DELIVERY WINDOWS (+/-5min around delivery accepted) ===")
    for name, cfg in res["deliveryWindows"].items():
        lines_out.append("")
        lines_out.append("--- %s  created=%s deliveryAccepted=%s window=[%s .. %s] ---" % (
            name, cfg["createdAt"], cfg["deliveryAcceptedAt"], cfg["windowStartUtc"], cfg["windowEndUtc"]))
        lines_out.append("  skill-registry lines in window: %d" % len(cfg["skillRegistryLines"]))
        for x in cfg["skillRegistryLines"]:
            lines_out.append("    " + x)
        lines_out.append("  dsh-agent-team lines in window: %d" % len(cfg["pluginLines"]))
        for x in cfg["pluginLines"]:
            lines_out.append("    " + x)

    with open(args.out_log, "w", encoding="utf-8", newline="\n") as fh:
        fh.write("\n".join(lines_out) + "\n")
    if args.out_json:
        with open(args.out_json, "w", encoding="utf-8") as fh:
            json.dump(res, fh, indent=2, ensure_ascii=False)
    print("\n".join(lines_out[:400]))
    print("\n[lines total: %d]" % len(lines_out))
    print("[wrote] %s" % args.out_log)
    return 0


if __name__ == "__main__":
    sys.exit(main())

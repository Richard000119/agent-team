#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""SESS-008: date-windowed extraction of harness.log evidence (read-only).

Focuses on the current host lifecycle (2026-11-27) instead of dumping whole-day history.
Usage: python log_window.py --log <harness.log> [--date 2026-11-27]
"""
import argparse
import io
import re
import sys
from collections import Counter, OrderedDict

TS_RX = re.compile(r"^\[(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d+Z)\]")
MARKERS = OrderedDict([
    ("exited", re.compile(r"Harness process exited")),
    ("desktop_starting", re.compile(r"\[desktop\] starting")),
    ("endpoint", re.compile(r"\[desktop\] endpoint")),
    ("harness_started", re.compile(r"Harness process started")),
])
SELECT_MAIN = re.compile(r"请选择主会话")
ESM = re.compile(r"ERR_UNSUPPORTED_ESM_URL_SCHEME")
PLUGIN_TEAM_FAIL = re.compile(r"dsh-agent-team.{0,40}(team request failed|不支持的操作)")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--log", required=True)
    ap.add_argument("--date", default="2026-11-27")
    args = ap.parse_args()

    marker_hits = {k: [] for k in MARKERS}
    started_all = []
    select_main = {"all_days": Counter(), "today": []}
    esm_today = {"count": 0, "first": None, "last": None, "by_msg": Counter()}
    team_fail_today = []
    total = 0
    with io.open(args.log, "r", encoding="utf-8", errors="replace") as fh:
        for lineno, line in enumerate(fh, 1):
            total = lineno
            m = TS_RX.match(line)
            ts = m.group(1) if m else None
            day = ts[:10] if ts else None
            for key, rx in MARKERS.items():
                if rx.search(line):
                    marker_hits[key].append((lineno, ts, line.rstrip("\n")[:200]))
            if MARKERS["harness_started"].search(line):
                started_all.append((lineno, ts))
            if SELECT_MAIN.search(line):
                select_main["all_days"][day] += 1
                if day == args.date:
                    select_main["today"].append((lineno, ts, line.rstrip("\n")[:220]))
            if ESM.search(line) and day == args.date:
                esm_today["count"] += 1
                if esm_today["first"] is None:
                    esm_today["first"] = (lineno, ts)
                esm_today["last"] = (lineno, ts)
                mm = re.search(r"Received protocol '([^']+)'", line)
                esm_today["by_msg"][mm.group(1) if mm else "(other)"] += 1
            if PLUGIN_TEAM_FAIL.search(line) and day == args.date:
                team_fail_today.append((lineno, ts, line.rstrip("\n")[:240]))

    print("log=%s totalLines=%d focusDate=%s" % (args.log, total, args.date))
    print("")
    print("## 'Harness process started' all occurrences (line, ts) — proves the last restart")
    for lineno, ts in started_all:
        print("   %7d  %s" % (lineno, ts))
    print("   total=%d" % len(started_all))
    print("")
    for key in MARKERS:
        hits = [h for h in marker_hits[key] if h[1] and h[1].startswith(args.date)]
        print("## %s on %s : count=%d" % (key, args.date, len(hits)))
        for lineno, ts, text in hits:
            print("   %7d  %s  %s" % (lineno, ts, text))
        print("")
    print("## '请选择主会话' by day: %s" % dict(select_main["all_days"]))
    print("## '请选择主会话' on %s : count=%d" % (args.date, len(select_main["today"])))
    for lineno, ts, text in select_main["today"]:
        print("   %7d  %s  %s" % (lineno, ts, text))
    print("")
    print("## ERR_UNSUPPORTED_ESM_URL_SCHEME on %s: count=%d first=%s last=%s protocols=%s" % (
        args.date, esm_today["count"], esm_today["first"], esm_today["last"], dict(esm_today["by_msg"])))
    print("")
    print("## dsh-agent-team failure lines on %s: count=%d" % (args.date, len(team_fail_today)))
    for lineno, ts, text in team_fail_today[:40]:
        print("   %7d  %s  %s" % (lineno, ts, text))


if __name__ == "__main__":
    sys.exit(main())

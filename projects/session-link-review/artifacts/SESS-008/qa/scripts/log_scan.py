#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""SESS-008: read-only scan of harness.log for the evidence slices required by the brief.

Never writes to the log. Prints line-numbered matches.
Usage: python log_scan.py --log <harness.log> [--max-hits N]
"""
import argparse
import io
import re
import sys

PATTERNS = [
    ("restart-exit", re.compile(r"Harness process exited")),
    ("restart-desktop-starting", re.compile(r"\[desktop\] starting")),
    ("restart-endpoint", re.compile(r"\[desktop\] endpoint")),
    ("restart-harness-started", re.compile(r"Harness process started")),
    ("plugin-team-request-failed", re.compile(r"dsh-agent-team.{0,40}team request failed")),
    ("plugin-any", re.compile(r"dsh-agent-team")),
    ("esm-c-unsupported", re.compile(r"ERR_UNSUPPORTED_ESM_URL_SCHEME")),
    ("select-main-session", re.compile(r"请选择主会话")),
]

TAIL_WINDOW = 400


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--log", required=True)
    ap.add_argument("--max-hits", type=int, default=80)
    args = ap.parse_args()

    counts = {name: 0 for name, _ in PATTERNS}
    hits = {name: [] for name, _ in PATTERNS}
    total_lines = 0
    last_lines = []
    with io.open(args.log, "r", encoding="utf-8", errors="replace") as fh:
        for lineno, line in enumerate(fh, 1):
            total_lines = lineno
            last_lines.append((lineno, line.rstrip("\n")))
            if len(last_lines) > TAIL_WINDOW:
                last_lines.pop(0)
            for name, rx in PATTERNS:
                if rx.search(line):
                    counts[name] += 1
                    if len(hits[name]) < args.max_hits:
                        hits[name].append((lineno, line.rstrip("\n")))
    print("log=%s totalLines=%d" % (args.log, total_lines))
    print("## match counts")
    for name, _ in PATTERNS:
        print("   %-28s %d" % (name, counts[name]))
    for name, _ in PATTERNS:
        if counts[name] == 0:
            continue
        print("")
        print("## %s (showing up to %d of %d)" % (name, args.max_hits, counts[name]))
        for lineno, line in hits[name]:
            print("%7d: %s" % (lineno, line))
    print("")
    print("## last %d lines of log" % TAIL_WINDOW)
    for lineno, line in last_lines:
        print("%7d: %s" % (lineno, line))


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
rev_logscan.py -- SESS-008 独立复核方自写脚本
扫描 harness.log（只读）：
  1) 2026-11-27 当天所有 "[desktop] starting" / "Harness process started" / "Harness process exited (signal ...)" 标记
  2) 所有 dsh-agent-team 插件活动行
  3) ERR_UNSUPPORTED_ESM_URL_SCHEME 出现次数与时间
  4) "请选择主会话" 行计数与时间戳
  5) 是否存在 2026-11-27 14:20 之后的新 "Harness process started"
  6) SIGTERM -> launch requested -> profile maintenance -> start 的重载模式匹配
"""
import sys, os, re, json, time, pathlib

sys.stdout.reconfigure(encoding="utf-8")

LOG = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log"
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None

print("log exists:", os.path.exists(LOG), "size:", os.path.getsize(LOG) if os.path.exists(LOG) else None)

re_start = re.compile(r"\[desktop\]\s+starting\s+(\S+)")
re_started = re.compile(r"Harness process started")
re_exit = re.compile(r"Harness process exited \(signal ([A-Z]+)\)")
re_launch = re.compile(r"launch requested")
re_maint = re.compile(r"profile maintenance")
re_esm = re.compile(r"ERR_UNSUPPORTED_ESM_URL_SCHEME")
re_main = re.compile(r"请选择主会话")
re_plugin = re.compile(r"dsh-agent-team")

starts, started, exits, launches, maints = [], [], [], [], []
esm, mainlines, pluginlines = [], [], []
ts_re = re.compile(r"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)")

with open(LOG, "r", encoding="utf-8", errors="replace") as f:
    for lineno, line in enumerate(f, 1):
        m = ts_re.search(line)
        ts = m.group(1) if m else None
        if re_start.search(line):
            starts.append((lineno, ts, line.rstrip()[:400]))
        if re_started.search(line):
            started.append((lineno, ts, line.rstrip()[:400]))
        if re_exit.search(line):
            exits.append((lineno, ts, line.rstrip()[:400]))
        if re_launch.search(line):
            launches.append((lineno, ts, line.rstrip()[:300]))
        if re_maint.search(line):
            maints.append((lineno, ts, line.rstrip()[:300]))
        if re_esm.search(line):
            esm.append((lineno, ts, line.rstrip()[:300]))
        if re_main.search(line):
            mainlines.append((lineno, ts, line.rstrip()[:300]))
        if re_plugin.search(line):
            pluginlines.append((lineno, ts, line.rstrip()[:300]))

def day_of(ts):
    return ts[:10] if ts else None

starts_27 = [s for s in starts if (day_of(s[1]) == "2026-11-27")]
started_27 = [s for s in started if (day_of(s[1]) == "2026-11-27")]
exits_27 = [s for s in exits if (day_of(s[1]) == "2026-11-27")]
esm_27 = [s for s in esm if (day_of(s[1]) == "2026-11-27")]

print("\n=== [desktop] starting 标记（全部）: %d ===" % len(starts))
for s in starts:
    print("  L%-8d %s %s" % (s[0], s[1], s[2][:200]))
print("\n=== 其中 2026-11-27: %d ===" % len(starts_27))
for s in starts_27:
    print("  L%-8d %s %s" % (s[0], s[1], s[2][:200]))

print("\n=== 'Harness process started'（全部）: %d ；2026-11-27: %d ===" % (len(started), len(started_27)))
for s in started_27:
    print("  L%-8d %s %s" % (s[0], s[1], s[2][:200]))

print("\n=== 'Harness process exited (signal ...)' 2026-11-27: %d ===" % len(exits_27))
for s in exits_27:
    print("  L%-8d %s %s" % (s[0], s[1], s[2][:200]))

print("\n=== 14:10:58 那次附近的退出/启动上下文 ===")
for s in exits_27 + starts_27:
    if s[1] and ("2026-11-27T06:0" in s[1] or "2026-11-27T06:1" in s[1]):
        print("  L%-8d %s %s" % (s[0], s[1], s[2][:250]))

print("\n=== 16:15:16 那次附近的退出/启动上下文 ===")
for s in exits_27 + starts_27:
    if s[1] and "2026-11-27T08:1" in s[1]:
        print("  L%-8d %s %s" % (s[0], s[1], s[2][:250]))

print("\n=== ERR_UNSUPPORTED_ESM_URL_SCHEME: 全部 %d 行，2026-11-27 %d 行 ===" % (len(esm), len(esm_27)))
for s in esm_27:
    print("  L%-8d %s %s" % (s[0], s[1], s[2][:250]))

print("\n=== '请选择主会话' 行: 全部 %d ===" % len(mainlines))
for s in mainlines:
    print("  L%-8d %s %s" % (s[0], s[1], s[2][:250]))

print("\n=== 'dsh-agent-team' 日志行: %d（显示前 40 条）===" % len(pluginlines))
for s in pluginlines[:40]:
    print("  L%-8d %s %s" % (s[0], s[1], s[2][:250]))

print("\n=== 'launch requested' 行: %d（显示前 30）===" % len(launches))
for s in launches[:30]:
    print("  L%-8d %s %s" % (s[0], s[1], s[2][:250]))
print("\n=== 'profile maintenance' 行: %d（显示前 30）===" % len(maints))
for s in maints[:30]:
    print("  L%-8d %s %s" % (s[0], s[1], s[2][:250]))

# 14:20 之后是否有新 started
late = [s for s in started_27 if s[1] and s[1] > "2026-11-27T06:20:00Z"]
print("\n=== 2026-11-27T06:20:00Z 之后(即本地 14:20 之后)的 'Harness process started' 计数: %d ===" % len(late))
for s in late:
    print("  L%-8d %s %s" % (s[0], s[1], s[2][:200]))

if OUT is not None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "generatedAtLocal": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "script": "rev_logscan.py (independent reviewer rewrite)",
        "log": LOG,
        "counts": {
            "starts_total": len(starts), "starts_2026_11_27": len(starts_27),
            "processStarted_total": len(started), "processStarted_2026_11_27": len(started_27),
            "exits_2026_11_27": len(exits_27),
            "esm_total": len(esm), "esm_2026_11_27": len(esm_27),
            "qingshuzeMain_total": len(mainlines),
            "pluginLine_total": len(pluginlines),
            "launchRequested_total": len(launches),
            "profileMaintenance_total": len(maints),
            "processStarted_after_0620Z": len(late),
        },
        "starts_2026_11_27": starts_27,
        "processStarted_2026_11_27": started_27,
        "exits_2026_11_27": exits_27,
        "esm_2026_11_27": esm_27,
        "mainlines": mainlines,
        "pluginlines": pluginlines,
        "launches": launches[:200],
        "maintenance": maints[:200],
        "started_after_0620Z": late,
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2, default=str)
    print("\nJSON written:", OUT)

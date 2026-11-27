#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
rev_worker_actions.py -- SESS-008 独立复核方自写脚本
独立审计验收 Worker 自己会话转录（session 72bfdcba-...）里的全部工具调用：
  1) 工具名直方图 + 时间窗
  2) 所有 write / edit / bash / pwsh 调用的参数 —— 判定其是否写过 plugin 目录、
     是否调用过 command_message_* / npm / pnpm pack / 重启命令
  3) 与 plugin 源 16:30-16:39 改动窗口做时间相关性
"""
import sys, os, json, re, time, pathlib
from collections import Counter

sys.stdout.reconfigure(encoding="utf-8")

WORK = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None

PLUGIN_RE = re.compile(r"plugin[\\/]dsh-agent-team", re.I)
FORBIDDEN = [
    ("command_message_send", "发消息"),
    ("command_message_reply", "发消息"),
    ("command_message_reconcile", "发消息"),
    ("npm install", "装包"),
    ("npm pack", "打包"),
    ("pnpm install", "装包"),
    ("pnpm pack", "打包"),
    ("pnpm deploy", "装包"),
    ("Stop-Process", "kill 进程"),
    ("taskkill", "kill 进程"),
    ("Restart-Computer", "重启"),
    ("dsh-web restart", "重启"),
]


def ms_to_dt(ms):
    if not isinstance(ms, (int, float)):
        return None
    return time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(ms / 1000.0))


recs = []
with open(WORK / "W-session.v4.jsonl", "r", encoding="utf-8", errors="replace") as f:
    for i, line in enumerate(f, 1):
        line = line.strip()
        if not line:
            continue
        try:
            recs.append((i, json.loads(line)))
        except Exception:
            pass

print("=" * 78)
print(f"### Worker 会话转录 records = {len(recs)}")
print("=" * 78)
types = Counter(r.get("type") for _, r in recs)
print("type 直方图:", json.dumps(dict(types), ensure_ascii=False))

calls = []
for ln, r in recs:
    if r.get("type") != "tool/call":
        continue
    d = r.get("data") or {}
    calls.append({
        "line": ln, "seq": r.get("seq"), "time": d.get("time"),
        "timeLocal": ms_to_dt(d.get("time")),
        "turn": d.get("turn"), "step": d.get("step"),
        "name": d.get("name"), "args": d.get("arguments") or "",
    })

hist = Counter(c["name"] for c in calls)
print("\n--- tool/call 直方图 ---")
for k, v in sorted(hist.items(), key=lambda kv: (-kv[1], kv[0])):
    print(f"  {k}: {v}")

if calls:
    print(f"\n  时间跨度: {calls[0]['timeLocal']} .. {calls[-1]['timeLocal']}")

print("\n--- 写类工具 (write / edit) 明细 ---")
for c in calls:
    if c["name"] in ("write", "edit"):
        a = c["args"]
        try:
            aj = json.loads(a)
            target = aj.get("path") or aj.get("file_path") or aj.get("filePath") or ""
        except Exception:
            target = a[:300]
        print(f"  line {c['line']} {c['timeLocal']} {c['name']} -> {target}")
        print(f"      isPluginDir={bool(PLUGIN_RE.search(str(target)))}")

print("\n--- bash / pwsh 命令全文（判定是否触红线）---")
for c in calls:
    if c["name"] in ("bash", "pwsh"):
        try:
            aj = json.loads(c["args"])
            cmd = aj.get("command") or aj.get("cmd") or ""
        except Exception:
            cmd = c["args"]
        print(f"  line {c['line']} {c['timeLocal']} {c['name']}: {str(cmd)[:500]}")

print("\n--- 红线关键词命中检查（全转录）---")
blob = json.dumps(recs, ensure_ascii=False)
for kw, label in FORBIDDEN:
    n = blob.count(kw)
    print(f"  {kw!r} ({label}): {n} 次")

print("\n--- 访问 plugin 目录的记录（只读也算命中，需辨别读/写）---")
plugin_hits = []
for c in calls:
    if PLUGIN_RE.search(c["args"]):
        a = c["args"]
        is_write = c["name"] in ("write", "edit")
        # bash/pwsh 里若含 plugin 路径，检查是否有 > / Set-Content / cp 等写动词
        write_verb = bool(re.search(r"(Set-Content|Out-File|>\s*['\"]?[^=]|Copy-Item|Move-Item|Remove-Item|pnpm\s+pack|npm\s+pack|pnpm\s+install)", a))
        plugin_hits.append({
            "line": c["line"], "timeLocal": c["timeLocal"], "name": c["name"],
            "isWriteTool": is_write, "writeVerbInArgs": write_verb,
            "argsHead": a[:400],
        })
print(f"  命中 {len(plugin_hits)} 次")
for h in plugin_hits:
    flag = "WRITE!" if (h["isWriteTool"] or h["writeVerbInArgs"]) else "read-only"
    print(f"    line {h['line']} {h['timeLocal']} {h['name']} [{flag}]")
    print(f"       {h['argsHead'][:300]}")

print("\n--- command_message_* 工具调用 ---")
for c in calls:
    if c["name"] and c["name"].startswith("command_message"):
        print(f"  line {c['line']} {c['timeLocal']} {c['name']}: {c['args'][:400]}")

result = {
    "generatedAtLocal": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
    "script": "rev_worker_actions.py (independent reviewer rewrite)",
    "recordCount": len(recs),
    "typeHistogram": dict(types),
    "toolCallHistogram": dict(hist),
    "firstCallTime": calls[0]["timeLocal"] if calls else None,
    "lastCallTime": calls[-1]["timeLocal"] if calls else None,
    "writeToolCalls": [{"line": c["line"], "timeLocal": c["timeLocal"], "name": c["name"], "argsHead": c["args"][:400]} for c in calls if c["name"] in ("write", "edit")],
    "shellCalls": [{"line": c["line"], "timeLocal": c["timeLocal"], "name": c["name"], "argsHead": c["args"][:600]} for c in calls if c["name"] in ("bash", "pwsh")],
    "pluginDirHits": plugin_hits,
    "forbiddenKeywordCounts": {kw: blob.count(kw) for kw, _ in FORBIDDEN},
}
if OUT is not None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2, default=str)
    print("\nJSON written:", OUT)

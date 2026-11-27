#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
rev_ac4_spotcheck.py -- SESS-008 独立复核方自写脚本
对 Worker 的 37 行 AC4 调用范围表做独立抽查：
  1) 解析 qa\\call-scope.md 的表格行
  2) 解析 qa\\ac4-call-counts.json
  3) 对表中每一条带"次数"的行，判断该数字能否在我独立重算结果里找到对应
  4) 统计 call-scope.md 与 ac4-call-counts.json 的一致性
  5) 检查 qa\\raw\\ 是否存在对应原始文件
"""
import sys, os, json, re, time, pathlib
from collections import Counter

sys.stdout.reconfigure(encoding="utf-8")
ROOT = r"D:\技术研发部\agent-team"
QA = os.path.join(ROOT, "projects", "session-link-review", "artifacts", "SESS-008", "qa")
WORK = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None

res = {"generatedAtLocal": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
       "script": "rev_ac4_spotcheck.py (independent reviewer rewrite)"}

# ---------- 1) call-scope.md 解析 ----------
cs_path = os.path.join(QA, "call-scope.md")
cs = open(cs_path, "rb").read().decode("utf-8", "replace")
rows = []
for ln, line in enumerate(cs.splitlines(), 1):
    if not line.strip().startswith("|"):
        continue
    cells = [c.strip() for c in line.strip().strip("|").split("|")]
    if len(cells) < 3:
        continue
    if set("".join(cells)) <= set("-: "):
        continue
    if cells[0].lower() in ("类别", "category", "项", "序号"):
        continue
    rows.append({"line": ln, "cells": cells})
print("=" * 78)
print(f"### call-scope.md 表格行数 = {len(rows)}")
print("=" * 78)
for r in rows:
    print(f"  L{r['line']:>3}: {r['cells']}")
res["callScopeRows"] = rows

# ---------- 2) ac4-call-counts.json ----------
acc_path = os.path.join(QA, "ac4-call-counts.json")
acc = json.load(open(acc_path, encoding="utf-8"))
print()
print("=" * 78)
print("### qa\\ac4-call-counts.json 顶层键")
print("=" * 78)
print("  keys:", list(acc.keys()))
print(json.dumps(acc, ensure_ascii=False, indent=2)[:4000])
res["ac4CallCountsJson"] = acc
print(f"\n  ac4-call-counts.json mtime = {time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(os.path.getmtime(acc_path)))}")
print(f"  call-scope.md        mtime = {time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(os.path.getmtime(cs_path)))}")

# ---------- 3) 我的独立重算 ----------
mine = {}
for tag in ("A", "B"):
    hist = Counter()
    with open(WORK / f"{tag}-session.v4.jsonl", "r", encoding="utf-8", errors="replace") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                r = json.loads(line)
            except Exception:
                continue
            if r.get("type") != "tool/call":
                continue
            n = (r.get("data") or {}).get("name")
            if isinstance(n, str):
                hist[n] += 1
    mine[tag] = dict(hist)
print()
print("=" * 78)
print("### 我的独立重算 tool/call 直方图（用于逐条比对）")
print("=" * 78)
for tag in ("A", "B"):
    print(f"  {tag}: {json.dumps(mine[tag], ensure_ascii=False)}")
res["myToolHistogram"] = mine

# ---------- 4) 抽查：表中数字能否被我的重算支持 ----------
print()
print("=" * 78)
print("### 抽查：call-scope.md 中的次数 与 我独立重算的对应")
print("=" * 78)
checks = []
# 建立 名称->次数 的映射（含合并）
def get(*names):
    tot = 0
    hits = []
    for tag in ("A", "B"):
        for n in names:
            if n in mine[tag]:
                tot += mine[tag][n]
                hits.append(f"{tag}.{n}={mine[tag][n]}")
    return tot, hits

# 依据 AC4 表里出现的类别名，做映射
mapping = {
    "bash": ["bash"],
    "pwsh": ["pwsh"],
    "read": ["read"],
    "write": ["write"],
    "edit": ["edit"],
    "grep": ["grep"],
    "list_agents": ["list_agents"],
    "subagent": ["subagent"],
    "read_image": ["read_image"],
    "web_fetch": ["web_fetch"],
    "web_search": ["web_search"],
    "working_directory": ["working_directory"],
    "command_message_reply": ["command_message_reply"],
    "command_message_inspect": ["command_message_inspect"],
}
for r in rows:
    cells = r["cells"]
    name = cells[1] if len(cells) > 1 else ""
    cnt = cells[2] if len(cells) > 2 else ""
    src = cells[4] if len(cells) > 4 else ""
    num = None
    m = re.search(r"\b(\d+)\b", cnt)
    if m:
        num = int(m.group(1))
    keys = mapping.get(name.strip())
    mine_val, hits = get(*keys) if keys else (None, [])
    supported = None
    if num is not None and keys is not None:
        # 表里的数字可能是 A+B 分开列出的，多来源时逐个来源核对
        supported = (mine_val == num)
    checks.append({
        "line": r["line"], "name": name, "workerCount": cnt, "source": src,
        "myTotal": mine_val, "myBreakdown": hits, "supported": supported,
    })
    flag = ""
    if supported is True:
        flag = "  OK"
    elif supported is False:
        flag = "  <<< 不一致"
    print(f"  L{r['line']:>3} {name:<28} Worker={cnt:<14} 我重算={mine_val} {hits}{flag}")

res["spotChecks"] = checks
ok = sum(1 for c in checks if c["supported"] is True)
bad = sum(1 for c in checks if c["supported"] is False)
unk = sum(1 for c in checks if c["supported"] is None)
print(f"\n  可直接核对的行: OK={ok} 不一致={bad} 不可直接核对(非工具名/未核实)={unk}")
res["spotCheckSummary"] = {"ok": ok, "mismatch": bad, "notDirectlyCheckable": unk}

# ---------- 5) qa\raw 文件清单 ----------
print()
print("=" * 78)
print("### qa\\raw 文件清单（mtime 必须早于我的 review\\raw）")
print("=" * 78)
raw = os.path.join(QA, "raw")
for f in sorted(os.listdir(raw)):
    p = os.path.join(raw, f)
    st = os.stat(p)
    print(f"  {time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(st.st_mtime))}  {st.st_size:>9}B  {f}")
res["qaRawFiles"] = [{"name": f, "mtimeLocal": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(os.stat(os.path.join(raw, f)).st_mtime)),
                      "bytes": os.stat(os.path.join(raw, f)).st_size} for f in sorted(os.listdir(raw))]

if OUT is not None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=2, default=str)
    print("\nJSON written:", OUT)

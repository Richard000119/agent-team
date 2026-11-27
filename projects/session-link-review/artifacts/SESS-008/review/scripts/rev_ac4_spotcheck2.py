#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
rev_ac4_spotcheck2.py -- SESS-008 独立复核方自写脚本（修正版）
按 call-scope.md 标签格式精确匹配：
  "转录工具调用 [A]: bash" -> tag=A, tool=bash
  "转录工具调用 [B]: pwsh"  -> tag=B, tool=pwsh
并独立核对非转录类行：
  - message_events=7 / delivery_attempts=2 / bindings=2 / slot_revisions=2 / operations=14
  - 宿主重启次数=16
  - DSH Desktop 进程数（取样时刻）=7  —— 注意我取样到 6 个，需重新取样核对
"""
import sys, os, json, re, time, pathlib, sqlite3, subprocess
from collections import Counter

sys.stdout.reconfigure(encoding="utf-8")
ROOT = r"D:\技术研发部\agent-team"
QA = os.path.join(ROOT, "projects", "session-link-review", "artifacts", "SESS-008", "qa")
WORK = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None

res = {"generatedAtLocal": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
       "script": "rev_ac4_spotcheck2.py (independent reviewer rewrite)"}

cs = open(os.path.join(QA, "call-scope.md"), "rb").read().decode("utf-8", "replace")
rows = []
for ln, line in enumerate(cs.splitlines(), 1):
    s = line.strip()
    if not s.startswith("|"):
        continue
    cells = [c.strip() for c in s.strip("|").split("|")]
    if len(cells) < 6:
        continue
    if set("".join(cells)) <= set("-: "):
        continue
    if cells[0].lower() in ("#", "序号"):
        continue
    rows.append({"line": ln, "id": cells[0], "label": cells[1], "count": cells[2],
                 "scope": cells[3], "time": cells[4], "source": cells[5], "note": cells[6] if len(cells) > 6 else ""})

# 我的独立重算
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

# SQLite 独立计数
MSGS = os.path.join(ROOT, ".agent-team-command-messages", "messages.sqlite3")
ROOTS = os.path.join(ROOT, ".agent-team-session-roots", "roots.sqlite3")
def q1(path, sql):
    con = sqlite3.connect("file:" + path.replace("\\", "/") + "?mode=ro", uri=True)
    v = con.execute(sql).fetchone()[0]
    con.close()
    return v
db_counts = {
    "message_events": q1(MSGS, "SELECT COUNT(*) FROM message_events"),
    "delivery_attempts": q1(MSGS, "SELECT COUNT(*) FROM delivery_attempts"),
    "messages": q1(MSGS, "SELECT COUNT(*) FROM messages"),
    "bindings": q1(ROOTS, "SELECT COUNT(*) FROM bindings"),
    "slot_revisions": q1(ROOTS, "SELECT COUNT(*) FROM slot_revisions"),
    "operations": q1(ROOTS, "SELECT COUNT(*) FROM operations"),
}

# 宿主重启次数（独立重扫）
LOG = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log"
starts = []
with open(LOG, "r", encoding="utf-8", errors="replace") as f:
    for ln in f:
        if "[desktop] Harness process started" in ln:
            m = re.search(r"(2026-11-27T\d{2}:\d{2}:\d{2}\.\d{3}Z)", ln)
            if m:
                starts.append(m.group(1))

# 进程数（当前取样）
ps = subprocess.run(["powershell", "-NoProfile", "-Command",
                     "Get-Process -Name 'DSH Desktop' -ErrorAction SilentlyContinue | Measure-Object | Select-Object -ExpandProperty Count"],
                    capture_output=True, text=True, timeout=120)
proc_count = ps.stdout.strip()

checks = []
print("=" * 78)
print("### AC4 逐行独立核对")
print("=" * 78)
for r in rows:
    label = r["label"]
    cw = r["count"]
    m = re.search(r"^\d+$", cw)
    num = int(cw) if m else None
    mine_val = None
    basis = ""
    mm = re.match(r"^转录工具调用\s*\[([AB])\]\s*:\s*(\S+)$", label)
    if mm:
        tag, tool = mm.group(1), mm.group(2)
        mine_val = mine[tag].get(tool)
        basis = f"我独立重算 {tag}.{tool}"
    elif "message_events" in label:
        mine_val, basis = db_counts["message_events"], "我独立查询 messages.message_events"
    elif "delivery_attempts" in label:
        mine_val, basis = db_counts["delivery_attempts"], "我独立查询 messages.delivery_attempts"
    elif "bindings" in label:
        mine_val, basis = db_counts["bindings"], "我独立查询 roots.bindings"
    elif "slot_revisions" in label:
        mine_val, basis = db_counts["slot_revisions"], "我独立查询 roots.slot_revisions"
    elif "绑定类操作" in label:
        mine_val, basis = db_counts["operations"], "我独立查询 roots.operations"
    elif "宿主重启" in label:
        mine_val, basis = len(starts), "我独立重扫 harness.log 的 'Harness process started'"
    elif "DSH Desktop 进程数" in label:
        mine_val, basis = int(proc_count) if proc_count.isdigit() else None, "我当前取样 Get-Process"
    ok = None
    if mine_val is not None and num is not None:
        ok = (mine_val == num)
    checks.append({**r, "myValue": mine_val, "basis": basis, "supported": ok})
    flag = ""
    if ok is True:
        flag = "  ✓一致"
    elif ok is False:
        flag = "  ✗不一致(Worker=%s 我=%s)" % (num, mine_val)
    elif num is None:
        flag = "  —Worker标为未核实"
    print(f"  #{r['id']:>2} L{r['line']:>3} {label[:44]:<44} Worker={cw:<10} 我={mine_val} {basis}{flag}")

ok = sum(1 for c in checks if c["supported"] is True)
bad = sum(1 for c in checks if c["supported"] is False)
unk = sum(1 for c in checks if c["supported"] is None)
print(f"\n  一致={ok}  不一致={bad}  未核实/不可直接核对={unk}   共 {len(checks)} 行")
print(f"  我独立重扫的宿主重启次数 = {len(starts)}")
print(f"  我当前 Get-Process 进程数 = {proc_count}")

res["checks"] = checks
res["summary"] = {"totalRows": len(checks), "consistent": ok, "mismatch": bad,
                   "unverifiable": unk, "myRestartCount": len(starts),
                   "myProcessCount": proc_count, "dbCounts": db_counts}

# --- call-scope.md 行数 vs ac4-call-counts.json rowCount ---
acc = json.load(open(os.path.join(QA, "ac4-call-counts.json"), encoding="utf-8"))
print()
print("=" * 78)
print("### call-scope.md ↔ ac4-call-counts.json 一致性")
print("=" * 78)
print(f"  call-scope.md 解析出数据行 = {len(rows)}")
print(f"  ac4-call-counts.json rowCount = {acc.get('rowCount')}, len(rows) = {len(acc.get('rows', []))}")
print(f"  call-scope.md mtime   = {time.strftime('%H:%M:%S', time.localtime(os.path.getmtime(os.path.join(QA,'call-scope.md'))))}")
print(f"  ac4-call-counts.json mtime = {time.strftime('%H:%M:%S', time.localtime(os.path.getmtime(os.path.join(QA,'ac4-call-counts.json'))))}")
# 逐行比较 id/count
json_rows = {str(r.get('id')): r for r in acc.get('rows', [])}
mism = []
for r in rows:
    jr = json_rows.get(r["id"])
    if jr is None:
        mism.append({"id": r["id"], "issue": "missing in json"})
        continue
    jc = jr.get("count")
    jc_s = ("未核实" if jc is None else str(jc))
    wc_s = ("未核实" if r["count"].strip() in ("**未核实**", "未核实") else r["count"])
    if jc_s != wc_s:
        mism.append({"id": r["id"], "md": wc_s, "json": jc_s})
print(f"  逐行 count 不一致条数 = {len(mism)}")
for m in mism[:20]:
    print("    ", m)
res["consistency"] = {"mdRows": len(rows), "jsonRowCount": acc.get("rowCount"),
                      "jsonRowsLen": len(acc.get("rows", [])), "mismatches": mism}

if OUT is not None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=2, default=str)
    print("\nJSON written:", OUT)

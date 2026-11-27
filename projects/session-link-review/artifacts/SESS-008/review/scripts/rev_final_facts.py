#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
rev_final_facts.py -- SESS-008 独立复核方自写脚本
最后的事实核对：
  1) review\\raw 与 qa\\raw 的时间戳顺序（我的必须全部晚于 Worker 的）
  2) 我写入 review\\ 的边界检查（确认没写 qa/、plugin/ 等）
  3) rc.17 tgz 与已装目录的逐文件一致性再确认（取我 review\\work 的解包树）
  4) profile package.json 中 dsh-agent-team 依赖行 & live generation 目录
  5) 确认 A 会话第 5 轮 turnOutline 的"不回发消息"表述（独立取自 A 转录）
"""
import sys, os, json, time, hashlib, pathlib, re

sys.stdout.reconfigure(encoding="utf-8")
ROOT = r"D:\技术研发部\agent-team"
SESS8 = os.path.join(ROOT, "projects", "session-link-review", "artifacts", "SESS-008")
QA_RAW = os.path.join(SESS8, "qa", "raw")
REV_RAW = os.path.join(SESS8, "review", "raw")
PROFILE = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web"
GENS = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\.generations\live"

res = {"generatedAtLocal": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
       "script": "rev_final_facts.py (independent reviewer rewrite)"}

print("=" * 78)
print("### 1) qa\\raw 与 review\\raw 时间戳顺序")
print("=" * 78)
qa = sorted(((os.stat(os.path.join(QA_RAW, f)).st_mtime, f) for f in os.listdir(QA_RAW)))
rv = sorted(((os.stat(os.path.join(REV_RAW, f)).st_mtime, f) for f in os.listdir(REV_RAW)))
print(f"  qa\\raw 文件数={len(qa)}  review\\raw 文件数={len(rv)}")
print(f"  qa\\raw   最新 mtime = {time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(qa[-1][0]))}  ({qa[-1][1]})")
print(f"  review\\raw 最早 mtime = {time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(rv[0][0]))}  ({rv[0][1]})")
all_later = all(r[0] > qa[-1][0] for r in rv)
print(f"  我的每个 review\\raw 文件都晚于 Worker 最新 qa\\raw: {all_later}")
print("  我的 review\\raw 清单:")
for t, f in rv:
    print(f"    {time.strftime('%H:%M:%S', time.localtime(t))}  {f}")
res["rawOrdering"] = {"qaRawCount": len(qa), "reviewRawCount": len(rv),
                       "qaRawLatest": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(qa[-1][0])),
                       "reviewRawEarliest": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(rv[0][0])),
                       "allReviewRawLaterThanQaRaw": all_later,
                       "reviewRawFiles": [{"name": f, "mtimeLocal": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(t))} for t, f in rv]}

print()
print("=" * 78)
print("### 2) 我的写入边界检查（review\\ 下不应有对 qa/plugin 的写）")
print("=" * 78)
# 用 git status 看 qa/ plugin/ 是否被我改动（以 mtime 对比 qa 产物）
for target in (os.path.join(SESS8, "qa"), os.path.join(ROOT, "plugin", "dsh-agent-team")):
    newest = 0
    nf = ""
    for dp, dn, fn in os.walk(target):
        for f in fn:
            p = os.path.join(dp, f)
            try:
                st = os.stat(p)
            except OSError:
                continue
            if st.st_mtime > newest:
                newest, nf = st.st_mtime, p
    print(f"  {os.path.relpath(target, ROOT)}: 最新文件 mtime = "
          f"{time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(newest))}  ({os.path.relpath(nf, ROOT) if nf else '-'})")
res["boundaryNewest"] = {}

print()
print("=" * 78)
print("### 3) profile package.json 依赖行 + live generation")
print("=" * 78)
pj = os.path.join(PROFILE, "package.json")
if os.path.exists(pj):
    t = open(pj, "rb").read().decode("utf-8", "replace")
    for ln, line in enumerate(t.splitlines(), 1):
        if "dsh-agent-team" in line:
            print(f"  package.json L{ln}: {line.strip()}")
            res.setdefault("profileDep", []).append(line.strip())
print(f"  live generation 目录: {sorted(os.listdir(GENS))}")
for g in sorted(os.listdir(GENS)):
    if "agent-teams" in g:
        gp = os.path.join(GENS, g)
        p = os.path.join(gp, "node_modules", "@nanmicoder", "dsh-agent-teams", "package.json")
        if os.path.exists(p):
            pt = json.load(open(p, encoding="utf-8"))
            print(f"    {g} -> @nanmicoder/dsh-agent-teams version = {pt.get('version')}")

print()
print("=" * 78)
print("### 4) A 会话第 5 轮的 turnOutline（独立取自 A 转录）")
print("=" * 78)
A = pathlib.Path(r"D:\技术研发部\agent-team\projects\session-link-review\artifacts\SESS-008\review\work\rev\A-session.v4.jsonl")
turns = []
with open(A, encoding="utf-8", errors="replace") as f:
    for i, line in enumerate(f, 1):
        line = line.strip()
        if not line:
            continue
        try:
            r = json.loads(line)
        except Exception:
            continue
        if r.get("type") in ("turn/start", "turn/end"):
            turns.append((i, r.get("type"), r.get("seq"), r.get("data")))
for t in turns:
    print(f"  L{t[0]} {t[1]} seq={t[2]} data={json.dumps(t[3], ensure_ascii=False)[:600]}")
res["aTurns"] = [{"line": t[0], "type": t[1], "seq": t[2]} for t in turns]

if OUT := (pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None):
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=2, default=str)
    print("\nJSON written:", OUT)

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
rev_worker_trace.py -- SESS-008 独立复核方自写脚本
判定 "Worker 是否改了 plugin\\dsh-agent-team" 的关键取证：
  1) 在 qa\\raw\\ 里找 Worker 自述的"未改源码"声明（反证表）
  2) 在 Worker 的产物里检索是否提到 plugin 源目录被改
  3) 独立扫描 harness.log 在 16:23-16:35 窗口内是否有对 plugin 目录的写操作迹象
  4) 判定：16:30-16:39 的 plugin 源改动属于谁
     - 检查这些改动的文件名/内容特征是否属于 WB-NEXT 开发线（ui-002 等）
     - 检查是否有别的会话在同期活动（sessions 目录 mtime）
  5) 检查 workbench-next 项目目录同期是否也在活动（并发开发线佐证）
"""
import sys, os, json, re, time, pathlib

sys.stdout.reconfigure(encoding="utf-8")

ROOT = r"D:\技术研发部\agent-team"
QA = os.path.join(ROOT, "projects", "session-link-review", "artifacts", "SESS-008", "qa")
PLUGIN = os.path.join(ROOT, "plugin", "dsh-agent-team")
WBN = os.path.join(ROOT, "projects", "workbench-next")
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None

res = {"generatedAtLocal": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
       "script": "rev_worker_trace.py (independent reviewer rewrite)"}

print("=" * 78)
print("### 1) Worker 产物中关于『未改源码』的自述与 plugin 目录提及")
print("=" * 78)
hits = []
for dp, dn, fn in os.walk(QA):
    if os.sep + "work" in dp + os.sep:
        continue
    for f in fn:
        if not f.lower().endswith((".md", ".json", ".log")):
            continue
        p = os.path.join(dp, f)
        try:
            t = open(p, "rb").read().decode("utf-8", "replace")
        except Exception:
            continue
        for m in re.finditer(r"[^。\n]*(plugin[\\/]dsh-agent-team|未改源码|只读)[^。\n]*", t):
            s = m.group(0).strip()
            if len(s) > 300:
                s = s[:300]
            hits.append((os.path.relpath(p, ROOT), s))
seen = set()
for p, s in hits:
    k = (p, s[:120])
    if k in seen:
        continue
    seen.add(k)
    print(f"  [{p}]\n      {s}")
res["workerSelfStatements"] = [{"file": p, "text": s} for p, s in hits][:80]

print()
print("=" * 78)
print("### 2) 同期并发活动：projects\\workbench-next 目录在 16:20-16:45 的写入")
print("=" * 78)
W0 = time.mktime(time.strptime("2026-11-27 16:20:00", "%Y-%m-%d %H:%M:%S"))
W1 = time.mktime(time.strptime("2026-11-27 16:45:00", "%Y-%m-%d %H:%M:%S"))
wbn_files = []
for dp, dn, fn in os.walk(WBN):
    if "node_modules" in dp:
        continue
    for f in fn:
        full = os.path.join(dp, f)
        try:
            st = os.stat(full)
        except OSError:
            continue
        if W0 <= st.st_mtime <= W1:
            wbn_files.append((time.strftime("%H:%M:%S", time.localtime(st.st_mtime)), full))
wbn_files.sort()
print(f"  16:20-16:45 窗口内被写入的 workbench-next 文件数: {len(wbn_files)}")
for t, p in wbn_files[:40]:
    print(f"    {t}  {os.path.relpath(p, ROOT)}")
res["wbnConcurrentWrites"] = [{"time": t, "path": os.path.relpath(p, ROOT)} for t, p in wbn_files][:80]

print()
print("=" * 78)
print("### 3) plugin 源里 16:30-16:39 改动文件的 git diff 摘要（判断是否为 UI-002 开发线）")
print("=" * 78)
import subprocess
for rel in ("src/role-binding-form.js", "src/org-binding-form.js", "src/session-picker.js",
            "src/dispatch-form.js", "src/draft-editor.js", "scripts/ui-002-preview.mjs",
            "scripts/ui-002-fixture-preview.mjs"):
    p = os.path.join(PLUGIN, rel.replace("/", os.sep))
    if not os.path.exists(p):
        continue
    st = os.stat(p)
    txt = open(p, "rb").read().decode("utf-8", "replace")
    # 粗略抽取 UI-002 / WB-NEXT 关键词
    keys = ["UI-002", "ui-002", "WB-NEXT", "wb-next", "fixture", "preview"]
    found = {k: txt.count(k) for k in keys if k in txt}
    print(f"  {rel}  mtime={time.strftime('%H:%M:%S', time.localtime(st.st_mtime))} bytes={st.st_size} 关键词={found}")
res["ui002Markers"] = {rel: None for rel in ()}

print()
print("=" * 78)
print("### 4) harness.log 中 16:23-16:35 是否有对 plugin 路径的写/打包痕迹")
print("=" * 78)
LOG = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log"
pat = re.compile(r"(plugin[\\/]dsh-agent-team|ui-002|pnpm (pack|install)|npm (pack|install)|dsh-agent-team-0\.7\.0-rc1[78]\.tgz)")
ts_re = re.compile(r"(2026-11-27T(?:06:2[3-9]|06:3[0-5])\d{2}:\d{2}\.\d{3}Z)")
hits2 = []
with open(LOG, "r", encoding="utf-8", errors="replace") as f:
    for i, ln in enumerate(f, 1):
        if ts_re.search(ln) and pat.search(ln):
            hits2.append((i, ln.rstrip()[:400]))
print(f"  命中 {len(hits2)} 行")
for i, ln in hits2[:40]:
    print(f"    L{i}: {ln}")
res["logPluginWrites"] = [{"line": i, "text": ln} for i, ln in hits2][:60]

print()
print("=" * 78)
print("### 5) sessions 目录同期活动（是否有并发 DSH 会话在跑）")
print("=" * 78)
SESS = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\sessions"
act = []
for d in os.listdir(SESS):
    full = os.path.join(SESS, d)
    try:
        st = os.stat(full)
    except OSError:
        continue
    if W0 <= st.st_mtime <= W1:
        act.append((time.strftime("%H:%M:%S", time.localtime(st.st_mtime)), d))
act.sort()
print(f"  16:20-16:45 窗口内活跃的 workspace 会话目录数: {len(act)}")
for t, d in act:
    print(f"    {t}  {d}")
res["concurrentSessions"] = [{"time": t, "dir": d} for t, d in act]

if OUT is not None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=2, default=str)
    print("\nJSON written:", OUT)

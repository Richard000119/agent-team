#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
rev_src_timeline.py -- SESS-008 独立复核方自写脚本
独立判定 "未改源码" 红线：
  对 plugin\dsh-agent-team 全部文件按 mtime 排序，做时间线；
  以 16:23（Worker 第一条命令）/ 16:33（Reviewer 开场）为分界，
  统计各时间窗内被修改的文件数与代表性文件；
  同时对比已装目录 mtime（已装应在 16:14 冻结）；
  判定：这些改动是 Worker 所为、Reviewer 所为，还是"他因"（并发开发者）。
额外：
  - 检查是否有人在 SESS-008 期间跑了构建/打包（package.json / dist 产物）
  - 检查 git 状态（若为 git 仓库）以判断归属
"""
import sys, os, json, time, hashlib, pathlib, subprocess, re
from collections import Counter

sys.stdout.reconfigure(encoding="utf-8")

ROOT = r"D:\技术研发部\agent-team"
PLUGIN = os.path.join(ROOT, "plugin", "dsh-agent-team")
INSTALLED = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team"
OUT = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None

# 分界时刻（本地时间）
WORKER_START = time.mktime(time.strptime("2026-11-27 16:23:00", "%Y-%m-%d %H:%M:%S"))
WORKER_END = time.mktime(time.strptime("2026-11-27 16:35:30", "%Y-%m-%d %H:%M:%S"))
REVIEW_START = time.mktime(time.strptime("2026-11-27 16:33:00", "%Y-%m-%d %H:%M:%S"))

res = {"generatedAtLocal": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
       "script": "rev_src_timeline.py (independent reviewer rewrite)",
       "boundaries": {"workerWindowLocal": "16:23:00 - 16:35:30", "reviewStartLocal": "16:33:00"}}


def collect(root):
    rows = []
    for dp, dn, fn in os.walk(root):
        for f in fn:
            full = os.path.join(dp, f)
            try:
                st = os.stat(full)
            except OSError:
                continue
            rows.append({
                "rel": os.path.relpath(full, root).replace(os.sep, "/"),
                "bytes": st.st_size, "mtime": st.st_mtime,
                "mtimeLocal": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(st.st_mtime)),
            })
    return rows


def bucket(ts):
    if ts < WORKER_START:
        return "A_before_worker"
    if ts <= WORKER_END:
        return "B_during_worker"
    if ts < REVIEW_START:
        return "C_after_worker_before_review"
    return "D_during_or_after_review"


print("=" * 78)
print("### plugin\\dsh-agent-team 修改时间线（按 mtime 升序，取最后 40 个）")
print("=" * 78)
rows = collect(PLUGIN)
rows.sort(key=lambda r: r["mtime"])
print(f"  总文件数: {len(rows)}")
buckets = Counter(bucket(r["mtime"]) for r in rows)
print(f"  分桶统计: {dict(buckets)}")
print("\n  --- 最后 40 个被修改的文件 ---")
for r in rows[-40:]:
    print(f"    {r['mtimeLocal']}  {r['bytes']:>8}B  [{bucket(r['mtime'])}]  {r['rel']}")

print("\n  --- 仅在 Worker 窗口内(16:23-16:35:30)被修改的文件（全列）---")
inwin = [r for r in rows if bucket(r["mtime"]) == "B_during_worker"]
for r in inwin:
    print(f"    {r['mtimeLocal']}  {r['bytes']:>8}B  {r['rel']}")
print(f"  合计: {len(inwin)} 个")

print("\n  --- Reviewer 开场后(>=16:33)被修改的文件（全列）---")
after = [r for r in rows if r["mtime"] >= REVIEW_START]
for r in after:
    print(f"    {r['mtimeLocal']}  {r['bytes']:>8}B  {r['rel']}")
print(f"  合计: {len(after)} 个")
res["pluginTimeline"] = {
    "totalFiles": len(rows),
    "bucketCounts": dict(buckets),
    "duringWorker": [{"rel": r["rel"], "mtimeLocal": r["mtimeLocal"], "bytes": r["bytes"]} for r in inwin],
    "duringOrAfterReview": [{"rel": r["rel"], "mtimeLocal": r["mtimeLocal"], "bytes": r["bytes"]} for r in after],
    "newest20": [{"rel": r["rel"], "mtimeLocal": r["mtimeLocal"], "bytes": r["bytes"]} for r in rows[-20:]],
}

print()
print("=" * 78)
print("### 已装目录 mtime（应冻结在 16:14）")
print("=" * 78)
irows = collect(INSTALLED)
irows.sort(key=lambda r: r["mtime"])
ib = Counter(bucket(r["mtime"]) for r in irows)
print(f"  总文件数: {len(irows)}  分桶: {dict(ib)}")
for r in irows[-6:]:
    print(f"    {r['mtimeLocal']}  {r['bytes']:>8}B  {r['rel']}")
res["installedTimeline"] = {"totalFiles": len(irows), "bucketCounts": dict(ib),
                            "newest": [{"rel": r["rel"], "mtimeLocal": r["mtimeLocal"], "bytes": r["bytes"]} for r in irows[-8:]]}

print()
print("=" * 78)
print("### plugin 源目录是否出现打包产物（dist/ *.tgz）")
print("=" * 78)
pkg = []
for dp, dn, fn in os.walk(PLUGIN):
    for f in fn:
        if f.endswith((".tgz", ".tar.gz")) or "dist" in dp.split(os.sep):
            pkg.append(os.path.join(dp, f))
print(f"  打包产物命中 {len(pkg)} 个")
for p in pkg[:20]:
    st = os.stat(p)
    print(f"    {time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(st.st_mtime))}  {st.st_size}B  {p}")
res["packArtifacts"] = pkg[:50]

print()
print("=" * 78)
print("### git 状态（若为仓库）")
print("=" * 78)
try:
    out = subprocess.run(["git", "-C", ROOT, "status", "--porcelain", "--", "plugin/dsh-agent-team"],
                         capture_output=True, text=True, timeout=120)
    print("  git status (plugin/dsh-agent-team):")
    print("  " + (out.stdout[:4000] or "(clean)"))
    print("  stderr:", out.stderr[:500])
    res["gitStatus"] = {"stdout": out.stdout[:8000], "stderr": out.stderr[:1000], "returncode": out.returncode}
except Exception as e:
    print("  git 不可用或非仓库:", repr(e))
    res["gitStatus"] = {"error": repr(e)}

if OUT is not None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=2, default=str)
    print("\nJSON written:", OUT)

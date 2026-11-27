#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
rev_ac3_ac4.py -- SESS-008 独立复核方自写脚本
AC3: 跨工作区 + 重启恢复
  - A/B 会话目录的磁盘归属（不同 workspace 目录）
  - messages 表两次读取的 sha256 + 字段级比对（写在前 06:04:46-51Z，读在后）
  - 关键：选取哪一次重启作证据 —— 列出当日 16 次启动，并按"写时间 < 读时间"约束过滤
AC4: 调用次数抽查
  - 从独立解码出的转录里重算 tool/call 名直方图，与 Worker 表里的数字逐项对照
"""
import sys, os, json, time, sqlite3, hashlib, pathlib, re
from collections import Counter

sys.stdout.reconfigure(encoding="utf-8")

ROOT = r"D:\技术研发部\agent-team"
MSGS = os.path.join(ROOT, ".agent-team-command-messages", "messages.sqlite3")
ROOTS = os.path.join(ROOT, ".agent-team-session-roots", "roots.sqlite3")
SESS_BASE = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\sessions"
WORK = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(".")
OUT = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None

A_DIR = "--D-~6280~672F~7814~53D1~90E8-agent-team-uat--"
B_DIR = "--D-~6280~672F~7814~53D1~90E8-agent-team--"
A_SID = "session-11f22f91-9eac-4d9b-8f9b-075834db1250"
B_SID = "session-c44cb228-abd0-4532-be41-91786174037c"

result = {"generatedAtLocal": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
          "script": "rev_ac3_ac4.py (independent reviewer rewrite)"}


def sha256_file(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for c in iter(lambda: f.read(1 << 20), b""):
            h.update(c)
    return h.hexdigest()


def read_messages():
    uri = "file:" + MSGS.replace("\\", "/") + "?mode=ro"
    con = sqlite3.connect(uri, uri=True)
    con.row_factory = sqlite3.Row
    rows = [dict(r) for r in con.execute("SELECT * FROM messages ORDER BY created_at").fetchall()]
    con.close()
    return rows


print("=" * 78)
print("### AC3-1 跨工作区：磁盘会话目录归属")
print("=" * 78)
ws_rows = []
for tag, d, sid in (("A", A_DIR, A_SID), ("B", B_DIR, B_SID)):
    p = os.path.join(SESS_BASE, d, sid, "session.v4.jsonl.zstd")
    e = {"tag": tag, "workspaceDir": d, "sessionId": sid, "path": p,
         "exists": os.path.exists(p)}
    if e["exists"]:
        st = os.stat(p)
        e["bytes"] = st.st_size
        e["sha256"] = sha256_file(p)
        e["mtimeLocal"] = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(st.st_mtime))
    # 该 workspace 名 -> 真实磁盘目录
    cand = [x for x in os.listdir(SESS_BASE) if x == d]
    e["sessionRootExists"] = bool(cand)
    ws_rows.append(e)
    print(f"  {tag}: workspaceDir={d}")
    print(f"      sessionPath exists={e['exists']} bytes={e.get('bytes')} sha256={(e.get('sha256') or '')[:16]}")
    print(f"      mtime={e.get('mtimeLocal')}")
print(f"  两个 workspace 目录名不同: {A_DIR != B_DIR}")
result["crossWorkspace"] = {"rows": ws_rows, "workspaceDirsDiffer": A_DIR != B_DIR}

print()
print("=" * 78)
print("### AC3-2 重启恢复：两次只读读取 messages 表")
print("=" * 78)
read1 = read_messages()
h1 = hashlib.sha256(json.dumps(read1, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()
print(f"  read#1 rows={len(read1)} canonical-sha256={h1}")
for r in read1:
    print(f"    {r['message_id']} kind={r['kind']} hop={r['hop']} delivery={r['delivery_status']} "
          f"response_state={r['response_state']} execution_state={r['execution_state']} "
          f"created_at={r['created_at']}")
    print(f"        sender_ws={r['sender_workspace_id']}  recipient_ws={r['recipient_workspace_id']}")
    print(f"        reply_to={r['reply_to']}")
time.sleep(2)
read2 = read_messages()
h2 = hashlib.sha256(json.dumps(read2, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()
print(f"  read#2 rows={len(read2)} canonical-sha256={h2}")
print(f"  两次 sha256 相同: {h1 == h2}")

# 字段级差异
diffs = []
if len(read1) == len(read2):
    for a, b in zip(read1, read2):
        keys = set(a) | set(b)
        for k in sorted(keys):
            if a.get(k) != b.get(k):
                diffs.append({"message_id": a.get("message_id"), "field": k,
                              "read1": str(a.get(k))[:200], "read2": str(b.get(k))[:200]})
print(f"  字段级差异数: {len(diffs)}")
for d in diffs:
    print("    DIFF", d)

# 写时间 vs 读时间
write_times = sorted(r["created_at"] for r in read2)
print(f"  写入时间窗口(UTC): {write_times[0]} .. {write_times[-1]}")
print(f"  读取时刻(本地)  : {time.strftime('%Y-%m-%dT%H:%M:%S%z')}")
result["restartRecovery"] = {
    "read1RowCount": len(read1), "read2RowCount": len(read2),
    "read1CanonicalSha256": h1, "read2CanonicalSha256": h2,
    "sha256Equal": h1 == h2, "fieldLevelDiffCount": len(diffs), "fieldDiffs": diffs,
    "writeWindowUtc": [write_times[0], write_times[-1]],
    "readAtLocal": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
    "dbFileSha256": sha256_file(MSGS),
    "dbFileBytes": os.path.getsize(MSGS),
    "dbFileMtimeLocal": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(os.path.getmtime(MSGS))),
}

print()
print("=" * 78)
print("### AC3-3 哪一次重启可作证据？（写在前、读在后）")
print("=" * 78)
LOG = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log"
starts = []
ts_re = re.compile(r"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)")
with open(LOG, "r", encoding="utf-8", errors="replace") as f:
    for ln in f:
        if "[desktop] Harness process started" in ln:
            m = ts_re.search(ln)
            if m and m.group(1)[:10] == "2026-11-27":
                starts.append(m.group(1))
print(f"  2026-11-27 宿主启动次数: {len(starts)}")
for i, s in enumerate(starts, 1):
    after_write = s > write_times[-1]
    print(f"    #{i:2d} {s}   在最后写入({write_times[-1]})之后: {after_write}")
candidates = [s for s in starts if s > write_times[-1]]
print(f"  满足『写在前、读在后』的重启候选数: {len(candidates)}")
print(f"    最早满足者: {candidates[0] if candidates else None}  (本地 +8h = 2026-11-27T14:10:58Z? "
      f"{'是' if candidates and candidates[0].startswith('2026-11-27T06:10:58') else '否'})")
print(f"    当前宿主(最后启动): {starts[-1] if starts else None}")
result["restartCandidates"] = {"allStartsUtc": starts, "count": len(starts),
                              "candidatesAfterLastWrite": candidates,
                              "earliestCandidate": candidates[0] if candidates else None,
                              "currentHostGenerationStart": starts[-1] if starts else None}

print()
print("=" * 78)
print("### AC4 独立重算 tool/call 直方图（与 Worker 表对照）")
print("=" * 78)
tool_hist = {}
for tag in ("A", "B"):
    hist = Counter()
    lines = defaultdict_list = {}
    with open(WORK / f"{tag}-session.v4.jsonl", "r", encoding="utf-8", errors="replace") as f:
        for i, line in enumerate(f, 1):
            line = line.strip()
            if not line:
                continue
            try:
                r = json.loads(line)
            except Exception:
                continue
            if r.get("type") != "tool/call":
                continue
            d = r.get("data") or {}
            name = d.get("name")
            if isinstance(name, str):
                hist[name] += 1
    tool_hist[tag] = dict(hist)
    print(f"  {tag}: {json.dumps(dict(hist), ensure_ascii=False)}")
result["ac4ToolHistogram"] = tool_hist

if OUT is not None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)
    print("\nJSON written:", OUT)

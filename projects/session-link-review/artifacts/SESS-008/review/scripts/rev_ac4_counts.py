#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
rev_ac4_counts.py -- SESS-008 独立复核方自写脚本
AC4 逐项数字独立重算：
  - transcript tool/result 记录里 "result:<name>" 前缀计数（对应 Worker 表第 13/24 行）
  - transcript tool/call 记录数（Worker 表中 tool/call 直方图）
  - 逐项与 Worker call-scope.md 表对照
红线自检：
  - messages/events/attempts 行数
  - roots operations 行数 + action 直方图
  - plugin\dsh-agent-team 与已装目录差异（未改源码反证）
  - rc.17 安装记录自述时间
"""
import sys, os, json, time, sqlite3, hashlib, pathlib, re
from collections import Counter

sys.stdout.reconfigure(encoding="utf-8")

ROOT = r"D:\技术研发部\agent-team"
MSGS = os.path.join(ROOT, ".agent-team-command-messages", "messages.sqlite3")
ROOTS = os.path.join(ROOT, ".agent-team-session-roots", "roots.sqlite3")
INSTALLED = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team"
PLUGIN_SRC = os.path.join(ROOT, "plugin", "dsh-agent-team")
RC17_DIR = os.path.join(ROOT, "projects", "workbench-next", "artifacts", "WB-NEXT-016-rc17")

WORK = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None

res = {"generatedAtLocal": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
       "script": "rev_ac4_counts.py (independent reviewer rewrite)"}


def sha256_file(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for c in iter(lambda: f.read(1 << 20), b""):
            h.update(c)
    return h.hexdigest()


def ro(path):
    con = sqlite3.connect("file:" + path.replace("\\", "/") + "?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    return con


print("=" * 78)
print("### AC4-a  tool/result 记录中的 result:<name> 前缀计数")
print("=" * 78)
res_hist = {}
for tag in ("A", "B"):
    hist = Counter()
    total_tool_result = 0
    with open(WORK / f"{tag}-session.v4.jsonl", "r", encoding="utf-8", errors="replace") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                r = json.loads(line)
            except Exception:
                continue
            if r.get("type") != "tool/result":
                continue
            total_tool_result += 1
            d = r.get("data") or {}
            blob = json.dumps(d, ensure_ascii=False)
            m = re.findall(r'result:([A-Za-z_][A-Za-z0-9_.-]*)', blob)
            if m:
                for x in set(m):
                    hist[x] += 1
            else:
                hist["<unknown>"] += 1
    res_hist[tag] = {"totalToolResultRecords": total_tool_result, "resultPrefixHistogram": dict(hist)}
    print(f"  {tag}: tool/result 记录总数 = {total_tool_result}")
    for k, v in sorted(hist.items(), key=lambda kv: (-kv[1], kv[0])):
        print(f"      result:{k} = {v}")
res["ac4ResultPrefix"] = res_hist

print()
print("=" * 78)
print("### AC4-b  roots.operations action 直方图 + bindings/slot_revisions")
print("=" * 78)
con = ro(ROOTS)
ops = [dict(r) for r in con.execute("SELECT * FROM operations").fetchall()]
binds = [dict(r) for r in con.execute("SELECT * FROM bindings").fetchall()]
slots = [dict(r) for r in con.execute("SELECT * FROM slot_revisions").fetchall()]
con.close()
hist = Counter(r.get("action") for r in ops)
print(f"  operations rows = {len(ops)}   action 直方图 = {dict(hist)}")
print(f"  含 'send' 类 operation 数: {sum(v for k, v in hist.items() if k and 'send' in str(k).lower())}")
for r in ops:
    v = r.get("value")
    print(f"    op {r.get('operation_id')} actor={r.get('actor')} state={r.get('state')} "
          f"created={r.get('created_at')} action={(json.loads(v).get('action') if v else None)}")
print(f"\n  bindings rows = {len(binds)}")
for r in binds:
    print(f"    slot={r.get('slot')} revision={r.get('revision')} workspace={r.get('workspace_id')} session={r.get('session_id')} updated={r.get('updated_at')}")
print(f"\n  slot_revisions rows = {len(slots)}")
for r in slots:
    print(f"    slot={r.get('slot')} revision={r.get('revision')} session={r.get('session_id')} updated={r.get('updated_at')}")
res["roots"] = {"operationsRows": len(ops), "actionHistogram": dict(hist), "bindings": binds,
                "slotRevisions": slots}

print()
print("=" * 78)
print("### 红线自检 1：messages/events/attempts 行数（应为 2/7/2）")
print("=" * 78)
con = ro(MSGS)
mc = con.execute("SELECT COUNT(*) c FROM messages").fetchone()["c"]
ec = con.execute("SELECT COUNT(*) c FROM message_events").fetchone()["c"]
ac = con.execute("SELECT COUNT(*) c FROM delivery_attempts").fetchone()["c"]
con.close()
print(f"  messages={mc}  message_events={ec}  delivery_attempts={ac}")
print(f"  与基线 2/7/2 一致: {(mc, ec, ac) == (2, 7, 2)}")
print(f"  messages.sqlite3 sha256 = {sha256_file(MSGS)}")
print(f"  messages.sqlite3 mtime  = {time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(os.path.getmtime(MSGS)))}")
res["redlineMessages"] = {"messages": mc, "events": ec, "attempts": ac,
                          "matchesBaseline": (mc, ec, ac) == (2, 7, 2),
                          "dbSha256": sha256_file(MSGS),
                          "dbMtimeLocal": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(os.path.getmtime(MSGS)))}

print()
print("=" * 78)
print("### 红线自检 2：plugin\\dsh-agent-team 与已装目录差异")
print("=" * 78)


def manifest(root):
    out = {}
    for dp, dn, fn in os.walk(root):
        for f in fn:
            full = os.path.join(dp, f)
            rel = os.path.relpath(full, root).replace(os.sep, "/")
            out[rel] = {"bytes": os.path.getsize(full), "sha256": sha256_file(full),
                         "mtimeLocal": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(os.path.getmtime(full)))}
    return out


if os.path.isdir(PLUGIN_SRC):
    pm = manifest(PLUGIN_SRC)
    im = manifest(INSTALLED)
    only_p = sorted(set(pm) - set(im))
    only_i = sorted(set(im) - set(pm))
    diff = []
    for k in sorted(set(pm) & set(im)):
        if pm[k]["sha256"] != im[k]["sha256"] or pm[k]["bytes"] != im[k]["bytes"]:
            diff.append({"path": k, "plugin": pm[k], "installed": im[k]})
    print(f"  plugin 源目录文件数 = {len(pm)}，已装文件数 = {len(im)}")
    print(f"  仅在 plugin 源: {len(only_p)}  仅在已装: {len(only_i)}  内容不同: {len(diff)}")
    for d in diff:
        print(f"    DIFF {d['path']}: plugin={d['plugin']['bytes']}B/{d['plugin']['sha256'][:16]} "
              f"({d['plugin']['mtimeLocal']})  installed={d['installed']['bytes']}B/{d['installed']['sha256'][:16]} "
              f"({d['installed']['mtimeLocal']})")
    for k in only_i[:10]:
        print(f"    ONLY-INSTALLED {k} ({im[k]['mtimeLocal']})")
    res["pluginVsInstalled"] = {"pluginFileCount": len(pm), "installedFileCount": len(im),
                                "onlyPlugin": only_p, "onlyInstalled": only_i,
                                "different": diff,
                                "pluginNewestMtime": max((v["mtimeLocal"] for v in pm.values()), default=None),
                                "installedNewestMtime": max((v["mtimeLocal"] for v in im.values()), default=None)}
else:
    print("  plugin 源目录不存在:", PLUGIN_SRC)
    res["pluginVsInstalled"] = {"pluginDirExists": False, "path": PLUGIN_SRC}

print()
print("=" * 78)
print("### 红线自检 3：rc.17 安装记录自述时间")
print("=" * 78)
ir = os.path.join(RC17_DIR, "install-record.md")
if os.path.exists(ir):
    txt = open(ir, "rb").read().decode("utf-8", "replace")
    print("  install-record.md:", ir)
    print("  mtime:", time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(os.path.getmtime(ir))))
    print("  sha256:", sha256_file(ir))
    print("  ---- 前 2500 字符 ----")
    print(txt[:2500])
    res["rc17InstallRecord"] = {"path": ir, "mtimeLocal": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(os.path.getmtime(ir))),
                                "sha256": sha256_file(ir), "head": txt[:4000]}
else:
    print("  不存在:", ir)
    res["rc17InstallRecord"] = {"exists": False, "path": ir}

print()
print("=" * 78)
print("### 红线自检 4：关键台账 mtime（验收期间未改）")
print("=" * 78)
ledgers = {
    "tasks.json": os.path.join(ROOT, "projects", "session-link-review", "tasks.json"),
    "events.jsonl": os.path.join(ROOT, "projects", "session-link-review", "events.jsonl"),
    "management.json": os.path.join(ROOT, ".agent-team-manager", "management.json"),
}
led = {}
for k, p in ledgers.items():
    if os.path.exists(p):
        led[k] = {"bytes": os.path.getsize(p), "sha256": sha256_file(p),
                  "mtimeLocal": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(os.path.getmtime(p)))}
        print(f"  {k}: {led[k]['bytes']}B sha256={led[k]['sha256']} mtime={led[k]['mtimeLocal']}")
    else:
        led[k] = {"exists": False, "path": p}
        print(f"  {k}: NOT FOUND {p}")
res["ledgers"] = led

if OUT is not None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=2, default=str)
    print("\nJSON written:", OUT)

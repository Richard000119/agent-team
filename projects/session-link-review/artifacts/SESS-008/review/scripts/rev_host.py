#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
rev_host.py -- SESS-008 独立复核方自写脚本
只读采集宿主事实：
  1) 端口 43129 的监听 PID
  2) 所有 'DSH Desktop' 进程（PID / StartTime / 路径）
  3) GET http://127.0.0.1:43129/api/agent-team  与 /api/agent-team/session-link 的 HTTP 状态码 + 响应体前 200 字节
  4) 关键文件 mtime（tasks.json / messages.sqlite3 / roots.sqlite3 / 已装目录）
不执行任何写操作、不 kill、不启停。
"""
import sys, os, json, time, socket, urllib.request, urllib.error, subprocess, pathlib, datetime

sys.stdout.reconfigure(encoding="utf-8")

PORT = 43129
BASE = "http://127.0.0.1:%d" % PORT
TASKS = r"D:\技术研发部\agent-team\projects\session-link-review\tasks.json"
EVENTS = r"D:\技术研发部\agent-team\projects\session-link-review\events.jsonl"
MGMT = r"D:\技术研发部\agent-team\.agent-team-manager\management.json"
WS = r"D:\技术研发部\agent-team\projects\session-link-review\workspace.json"
INSTALLED = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team"
PROFILE_PKG = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web\package.json"
PATCH_YML = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web\cordis.patch.yml"

OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
res = {"generatedAtLocal": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
       "script": "rev_host.py (independent reviewer rewrite)"}

# ---- 1) 端口监听 PID ----
try:
    ps = r"Get-NetTCPConnection -LocalPort %d -State Listen | Select-Object LocalAddress,LocalPort,OwningProcess,State | Format-List | Out-String" % PORT
    out = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True, timeout=60)
    res["netTcpConnection"] = {"stdout": out.stdout, "stderr": out.stderr, "returncode": out.returncode}
    pids = []
    for line in out.stdout.splitlines():
        line = line.strip()
        if line.startswith("OwningProcess"):
            try:
                pids.append(int(line.split(":", 1)[1].strip()))
            except ValueError:
                pass
    res["listenPids"] = pids
except Exception as e:
    res["netTcpConnection"] = {"error": repr(e)}
    pids = []

# ---- 2) 所有 DSH Desktop 进程 ----
try:
    ps = r"Get-Process -Name 'DSH Desktop' -ErrorAction SilentlyContinue | Select-Object Id,ProcessName,StartTime,Path | Sort-Object StartTime | Format-Table -AutoSize | Out-String -Width 300"
    out = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True, timeout=60)
    res["dshProcesses"] = out.stdout
    # 解析
    procs = []
    for line in out.stdout.splitlines():
        parts = [p.strip() for p in line.split()]
        if len(parts) >= 4 and parts[0].isdigit():
            pid_ = int(parts[0])
            # StartTime 在倒数第二列（路径含空格）
            try:
                st = parts[-2] if parts[-2].startswith("20") else None
            except Exception:
                st = None
            procs.append({"pid": pid_, "line": line})
    res["dshProcessParsed"] = procs
    res["dshProcessCount"] = len(procs)
except Exception as e:
    res["dshProcesses"] = "error: " + repr(e)

# ---- 3) 401 端点复测 ----
res["http"] = {}
for path in ("/api/agent-team", "/api/agent-team/session-link"):
    entry = {}
    url = BASE + path
    entry["url"] = url
    try:
        req = urllib.request.Request(url, method="GET", headers={"Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=20) as r:
            entry["status"] = r.status
            entry["reason"] = getattr(r, "reason", None)
            body = r.read()
            entry["bodyLen"] = len(body)
            entry["bodyFirst200"] = body[:200].decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        entry["status"] = e.code
        entry["reason"] = getattr(e, "reason", None)
        body = e.read()
        entry["bodyLen"] = len(body)
        entry["bodyFirst200"] = body[:200].decode("utf-8", "replace")
    except Exception as e:
        entry["error"] = repr(e)
    res["http"][path] = entry

# ---- 4) 关键文件 mtime ----
res["files"] = {}
for label, p in (("tasks.json", TASKS), ("events.jsonl", EVENTS), ("management.json", MGMT),
                 ("workspace.json", WS), ("messages.sqlite3", r"D:\技术研发部\agent-team\.agent-team-command-messages\messages.sqlite3"),
                 ("roots.sqlite3", r"D:\技术研发部\agent-team\.agent-team-session-roots\roots.sqlite3"),
                 ("profile package.json", PROFILE_PKG), ("cordis.patch.yml", PATCH_YML)):
    e = {"path": p}
    if os.path.exists(p):
        st = os.stat(p)
        e["exists"] = True
        e["bytes"] = st.st_size
        e["mtimeLocal"] = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(st.st_mtime))
        import hashlib
        h = hashlib.sha256()
        with open(p, "rb") as f:
            for c in iter(lambda: f.read(1 << 20), b""):
                h.update(c)
        e["sha256"] = h.hexdigest()
    else:
        e["exists"] = False
    res["files"][label] = e

# profile 依赖行原文
if os.path.exists(PROFILE_PKG):
    with open(PROFILE_PKG, "rb") as f:
        txt = f.read().decode("utf-8", "replace")
    deps = [ln for ln in txt.splitlines() if "dsh-agent-team" in ln]
    res["profileDependencyLines"] = deps
if os.path.exists(PATCH_YML):
    with open(PATCH_YML, "rb") as f:
        res["cordisPatchYml"] = f.read().decode("utf-8", "replace")

print("=== 独立采集宿主事实 ===")
print("generatedAt:", res["generatedAtLocal"])
print("listenPids(43129):", res.get("listenPids"))
print("--- DSH Desktop processes ---")
print(res.get("dshProcesses"))
print("--- HTTP ---")
for k, v in res["http"].items():
    print(f"  {k}: status={v.get('status')} reason={v.get('reason')} bodyLen={v.get('bodyLen')} body[:200]={v.get('bodyFirst200')!r} err={v.get('error')}")
print("--- files ---")
for k, v in res["files"].items():
    print(f"  {k}: exists={v.get('exists')} bytes={v.get('bytes')} mtime={v.get('mtimeLocal')} sha256={(v.get('sha256') or '')[:16]}")
print("profile dependency lines:", res.get("profileDependencyLines"))
print("cordis.patch.yml:\n", res.get("cordisPatchYml"))

if OUT is not None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=2, default=str)
    print("JSON written:", OUT)

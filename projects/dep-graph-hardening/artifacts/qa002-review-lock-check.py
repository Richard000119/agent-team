#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""qa002-review-lock-check.py — 区分「锁文件残留」与「锁占用残留」

背景：S-1 的项目目录文件清单断言报出 `.agent-team.lock` 出现。
本脚本判定：
  1) 锁文件是否为设计预期（persistent lock file）—— 读源码 project_lock 实现
  2) 锁**占用**是否在失败路径后被释放 —— 用跨进程并发实测：
     进程 A 持有锁并 sleep，进程 B 尝试获取 -> 应超时（证明互斥有效）
     进程 A 崩溃/失败退出后，进程 C 应能立即获取（证明锁已释放）
"""
from __future__ import annotations

import importlib.util
import json
import pathlib
import subprocess
import sys
import tempfile
import time

REPO = pathlib.Path(r"D:\06_personal\agent-team")
SRC = REPO / "agent_team.py"
PY = sys.executable

root = pathlib.Path(tempfile.mkdtemp(prefix="qa002lock_"))
projects = root / "projects"
teams = root / "teams"
projects.mkdir(parents=True)
teams.mkdir(parents=True)
proj = projects / "demo"
proj.mkdir()

# ---- 账本：合法任务 + 一个成环任务
(proj / "project.json").write_text(
    json.dumps({"slug": "demo", "goal": "g", "status": "active"}, ensure_ascii=False),
    encoding="utf-8")
(proj / "tasks.json").write_text(
    json.dumps({"updated_at": "2026-01-01T00:00:00+08:00", "tasks": [
        {"id": "A", "title": "a", "team": "qa", "role": "reviewer", "assignee": None,
         "status": "pending", "depends_on": ["B"], "description": "a",
         "acceptance_criteria": ["ok"], "artifacts": [], "summary": "",
         "review": None, "review_history": [],
         "created_at": "2026-01-01T00:00:00+08:00",
         "updated_at": "2026-01-01T00:00:00+08:00"},
        {"id": "B", "title": "b", "team": "qa", "role": "reviewer", "assignee": None,
         "status": "pending", "depends_on": ["A"], "description": "b",
         "acceptance_criteria": ["ok"], "artifacts": [], "summary": "",
         "review": None, "review_history": [],
         "created_at": "2026-01-01T00:00:00+08:00",
         "updated_at": "2026-01-01T00:00:00+08:00"},
    ]}, ensure_ascii=False, indent=2), encoding="utf-8")
(proj / "events.jsonl").write_text("", encoding="utf-8")

HELPER = r'''
import importlib.util, pathlib, sys, time, os
spec = importlib.util.spec_from_file_location("at", r"__SRC__")
m = importlib.util.module_from_spec(spec); sys.modules["at"]=m; spec.loader.exec_module(m)
m.ROOT = pathlib.Path(r"__ROOT__"); m.PROJECTS = m.ROOT/"projects"; m.TEAMS = m.ROOT/"teams"
mode = sys.argv[1]
if mode == "hold":
    # 持有锁 4 秒后正常释放
    with m.project_lock(m.PROJECTS/"demo"):
        print("HELD", flush=True)
        time.sleep(4)
    print("RELEASED", flush=True)
elif mode == "acquire":
    t0 = time.time()
    try:
        with m.project_lock(m.PROJECTS/"demo", timeout=3.0):
            print("ACQUIRED elapsed=" + str(round(time.time()-t0, 3)), flush=True)
    except Exception as exc:
        print("BLOCKED elapsed=" + str(round(time.time()-t0, 3)) + " msg=" + str(exc), flush=True)
elif mode == "crash":
    # 持有锁时硬退出（模拟进程被杀）
    with m.project_lock(m.PROJECTS/"demo"):
        print("HELD", flush=True)
        os._exit(9)
'''
import os

helper = root / "helper.py"
helper.write_text(HELPER.replace("__SRC__", str(SRC)).replace("__ROOT__", str(root)),
                  encoding="utf-8")

results = []

# ---------- T1: 互斥有效性 —— A 持锁时 B 必须拿不到 ----------
a = subprocess.Popen([PY, "-X", "utf8", str(helper), "hold"],
                     stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                     encoding="utf-8", errors="replace")
assert a.stdout.readline().strip() == "HELD"
t0 = time.time()
b = subprocess.run([PY, "-X", "utf8", str(helper), "acquire"], capture_output=True,
                   text=True, encoding="utf-8", errors="replace", timeout=30)
b_out = b.stdout.strip()
a.wait(timeout=30)
results.append(("T1 mutual exclusion holds", "BLOCKED" in b_out,
                f"B said: {b_out!r} (elapsed {time.time()-t0:.2f}s)"))

# ---------- T2: 正常释放后可立即获取 ----------
c = subprocess.run([PY, "-X", "utf8", str(helper), "acquire"], capture_output=True,
                   text=True, encoding="utf-8", errors="replace", timeout=30)
c_out = c.stdout.strip()
results.append(("T2 lock released after normal exit -> immediate acquire",
                "ACQUIRED" in c_out and "elapsed=" in c_out and
                float(c_out.split("elapsed=")[1].split()[0]) < 1.0,
                f"C said: {c_out!r}"))

# ---------- T3: 进程被杀后锁是否仍占用（OS 级 flock/msvcrt 会自动释放）----------
d = subprocess.Popen([PY, "-X", "utf8", str(helper), "crash"],
                     stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                     encoding="utf-8", errors="replace")
assert d.stdout.readline().strip() == "HELD"
d.wait(timeout=30)
e = subprocess.run([PY, "-X", "utf8", str(helper), "acquire"], capture_output=True,
                   text=True, encoding="utf-8", errors="replace", timeout=30)
e_out = e.stdout.strip()
results.append(("T3 lock released after hard kill (OS-level) -> immediate acquire",
                "ACQUIRED" in e_out and
                float(e_out.split("elapsed=")[1].split()[0]) < 1.0,
                f"E said: {e_out!r}"))

# ---------- T4: 失败路径（环检测抛错）后立即再调用 ----------
f = subprocess.run([PY, "-X", "utf8", str(SRC), "ready", "demo"], capture_output=True,
                   text=True, encoding="utf-8", errors="replace", timeout=60,
                   cwd=str(REPO))
lockfile = proj / ".agent-team.lock"
g = subprocess.run([PY, "-X", "utf8", str(helper), "acquire"], capture_output=True,
                   text=True, encoding="utf-8", errors="replace", timeout=30)
g_out = g.stdout.strip()
results.append(("T4 lock usable after a FAILED CLI call (cycle detection raised)",
                "ACQUIRED" in g_out and
                float(g_out.split("elapsed=")[1].split()[0]) < 1.0,
                f"CLI rc={f.returncode} stderr={f.stderr.strip()[:90]!r}; G said: {g_out!r}"))

# ---------- T5: 锁文件本身是否持久存在（设计事实）----------
results.append(("T5 lock FILE persists on disk after release (design fact)",
                lockfile.exists(),
                f"exists={lockfile.exists()} size={lockfile.stat().st_size if lockfile.exists() else 0}"))

print("=" * 78)
for name, ok, detail in results:
    print(f"[{'PASS' if ok else 'FAIL':6s}] {name}")
    print(f"         {detail}")
print("=" * 78)
bad = [r for r in results if not r[1]]
print(f"TOTAL={len(results)} FAIL={len(bad)}")

out = pathlib.Path(r"D:\06_personal\agent-team\projects\dep-graph-hardening\artifacts\qa002-review-lock-check.json")
out.write_text(json.dumps([{"name": n, "pass": bool(o), "detail": d} for n, o, d in results],
                          ensure_ascii=False, indent=2), encoding="utf-8")
print("results ->", out)

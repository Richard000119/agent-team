#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""qa002-review-m4.py — 必查 3：M-4 变异独立复核

qa-lead 报 M-4：在 compute_depths 注入环检测 → 变异体 rc=0（变异存活）⇒ 测试套件存在覆盖盲区。

本脚本按「变异判读规范」（TIMEOUT 挂在被测行为作用域内 = KILLED；挂在测试框架自身 = 变异构造缺陷）
以 **逐方法隔离** 方式重跑，并额外做「变异体 vs 基线」双向对照以排除构造缺陷。

M-4 的构造（qa-lead 口径）：把 compute_depths 改造成自带环检测，
使「成环输入」不再触发无限循环 —— 即「移除被测的缺陷后，测试是否还能发现变化」。
预期结论：若 rc=0，则说明 ENG-002 的测试没有一条覆盖「compute_depths 对成环输入的行为」。
"""
from __future__ import annotations

import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import types

REPO = pathlib.Path(r"D:\06_personal\agent-team")
SRC = REPO / "agent_team.py"
TEST_SRC = REPO / "tests" / "test_dep_graph.py"
PY = sys.executable

WORK = pathlib.Path(tempfile.mkdtemp(prefix="qa002m4_"))
BASE = WORK / "base"
MUT = WORK / "mut"
for d in (BASE, MUT):
    d.mkdir(parents=True)
    (d / "tests").mkdir()
    shutil.copy2(SRC, d / "agent_team.py")
    shutil.copy2(TEST_SRC, d / "tests" / "test_dep_graph.py")
    shutil.copy2(REPO / "plugin" / "dsh-agent-team" / "src" / "plugin_bridge.py",
                 d / "plugin_bridge.py") if (REPO / "plugin" / "dsh-agent-team" / "src" / "plugin_bridge.py").exists() else None

ORIG = SRC.read_text(encoding="utf-8")

# ---------------------------------------------------------------------------
# M-4 变异构造：在 compute_depths 入口加环检测（把「缺陷」移除）
# ---------------------------------------------------------------------------
OLD = """def compute_depths(tasks: list[dict[str, Any]]) -> dict[str, int]:"""
NEW = """def compute_depths(tasks: list[dict[str, Any]]) -> dict[str, int]:
    _cycle = find_cycle(tasks)
    if _cycle:
        raise ValueError(f"任务账本格式错误：检测到任务依赖环: {' -> '.join(_cycle)}")
"""

assert OLD in ORIG, "anchor not found"
MUTANT = ORIG.replace(OLD, NEW, 1)
(BASE / "agent_team.py").write_text(ORIG, encoding="utf-8")
(MUT / "agent_team.py").write_text(MUTANT, encoding="utf-8")

# ---------------------------------------------------------------------------
# 测试运行器：按模块全名逐方法隔离运行
# ---------------------------------------------------------------------------
RUNNER = r'''
import importlib.util, pathlib, sys, unittest
root = pathlib.Path(sys.argv[1])
sys.path.insert(0, str(root))
spec = importlib.util.spec_from_file_location("dep_graph_tests", root / "tests" / "test_dep_graph.py")
t = importlib.util.module_from_spec(spec)
sys.modules["dep_graph_tests"] = t
spec.loader.exec_module(t)
name = sys.argv[2]
if name == "__ALL__":
    suite = unittest.defaultTestLoader.loadTestsFromModule(t)
else:
    suite = unittest.defaultTestLoader.loadTestsFromName(name, t)
res = unittest.TextTestRunner(verbosity=0, stream=sys.stdout).run(suite)
print("RESULT broken=%d errors=%d" % (len(res.failures) + len(res.errors), len(res.errors)))
sys.exit(0 if res.wasSuccessful() else 1)
'''
runner_path = WORK / "runner.py"
runner_path.write_text(RUNNER, encoding="utf-8")


def run_case(root: pathlib.Path, target: str, timeout: int = 60):
    p = subprocess.run([PY, "-X", "utf8", str(runner_path), str(root), target],
                       capture_output=True, text=True, encoding="utf-8",
                       errors="replace", timeout=timeout)
    return p.returncode, p.stdout, p.stderr


def collect_methods(root: pathlib.Path):
    """列出测试模块里的全部测试方法名（模块全名.类名.方法名）"""
    code = (
        "import importlib.util,pathlib,sys,unittest\n"
        "root=pathlib.Path(sys.argv[1]); sys.path.insert(0,str(root))\n"
        "spec=importlib.util.spec_from_file_location('dep_graph_tests', root/'tests'/'test_dep_graph.py')\n"
        "t=importlib.util.module_from_spec(spec); sys.modules['dep_graph_tests']=t; spec.loader.exec_module(t)\n"
        "s=unittest.defaultTestLoader.loadTestsFromModule(t)\n"
        "def walk(su):\n"
        "    for x in su:\n"
        "        if isinstance(x, unittest.TestSuite): yield from walk(x)\n"
        "        else: yield x.id()\n"
        "print('\\n'.join(walk(s)))\n"
    )
    tmp = WORK / "list_methods.py"
    tmp.write_text(code, encoding="utf-8")
    p = subprocess.run([PY, "-X", "utf8", str(tmp), str(root)], capture_output=True,
                       text=True, encoding="utf-8", errors="replace", timeout=60)
    return [ln.strip() for ln in p.stdout.splitlines() if ln.strip()]


results = []


def record(name, verdict, detail):
    results.append({"name": name, "verdict": verdict, "detail": detail})
    print(f"[{verdict}] {name}")
    print(f"        {detail}")


methods = collect_methods(BASE)
print(f"discovered {len(methods)} test methods")

# --- 1) 基线：全模块必须全绿 -----------------------------------------------
rc, out, err = run_case(BASE, "__ALL", timeout=300)
base_ok = (rc == 0)
record("M4.1 基线全模块", "PASS" if base_ok else "FAIL",
       f"rc={rc} stdout_tail={out.strip().splitlines()[-1] if out.strip() else ''!r}")

# --- 2) 变异体：全模块（qa-lead 报 rc=0）---------------------------------
mut_rc = None
mut_detail = ""
try:
    rc, out, err = run_case(MUT, "__ALL", timeout=300)
    mut_rc = rc
    mut_detail = f"rc={rc} stdout_tail={out.strip().splitlines()[-1] if out.strip() else ''!r}"
except subprocess.TimeoutExpired:
    mut_detail = "TIMEOUT 300s"
record("M4.2 变异体全模块", "INFO", mut_detail)

# --- 3) 逐方法隔离：找出「哪个方法能杀死 M4」 ---------------------------
killed_by = []
survivors = []
timeout_methods = []
for mid in methods:
    try:
        rc_b, out_b, _ = run_case(BASE, mid, timeout=60)
    except subprocess.TimeoutExpired:
        timeout_methods.append((mid, "baseline-timeout"))
        continue
    try:
        rc_m, out_m, _ = run_case(MUT, mid, timeout=60)
    except subprocess.TimeoutExpired:
        timeout_methods.append((mid, "mutant-timeout"))
        continue
    if rc_b == 0 and rc_m != 0:
        killed_by.append(mid)
    elif rc_b == 0 and rc_m == 0:
        survivors.append(mid)
    else:
        timeout_methods.append((mid, f"baseline-rc={rc_b} mutant-rc={rc_m}"))

record("M4.3 逐方法隔离结果", "INFO",
       f"methods={len(methods)} killed={len(killed_by)} survived={len(survivors)} "
       f"other={len(timeout_methods)}")
if killed_by:
    record("M4.4 M4 是否被杀死", "PASS",
           f"KILLED_BY {killed_by}")
else:
    record("M4.4 M4 是否被杀死", "FAIL",
           "无任何方法杀死 M4 → 覆盖盲区成立")

# --- 4) 关键复核：变异体在「成环输入」上的行为 --------------------------
#     直接测 compute_depths 在成环输入下的行为（基线应挂死，变异应抛错）
PROBE = r'''
import importlib.util, pathlib, sys
root = pathlib.Path(sys.argv[1])
spec = importlib.util.spec_from_file_location("at", root / "agent_team.py")
m = importlib.util.module_from_spec(spec); sys.modules["at"] = m; spec.loader.exec_module(m)
tasks = [
    {"id": "X0", "depends_on": ["X1"]},
    {"id": "X1", "depends_on": ["X0"]},
]
try:
    d = m.compute_depths(tasks)
    print("COMPUTED", sorted(d.items()))
except Exception as exc:
    print("RAISED", type(exc).__name__, str(exc)[:160])
'''
probe_path = WORK / "probe_cd.py"
probe_path.write_text(PROBE, encoding="utf-8")
for label, root in (("baseline", BASE), ("mutant", MUT)):
    try:
        p = subprocess.run([PY, "-X", "utf8", str(probe_path), str(root)],
                           capture_output=True, text=True, encoding="utf-8",
                           errors="replace", timeout=25)
        record(f"M4.5 compute_depths 成环输入 [{label}]", "INFO",
               f"rc={p.returncode} stdout={p.stdout.strip()[:200]!r}")
    except subprocess.TimeoutExpired:
        record(f"M4.5 compute_depths 成环输入 [{label}]", "INFO", "TIMEOUT 25s")

print("=" * 78)
for r in results:
    print(f"  {r['verdict']:6s} {r['name']}")
out = pathlib.Path(r"D:\06_personal\agent-team\projects\dep-graph-hardening\artifacts\qa002-review-m4.json")
out.write_text(json.dumps({
    "methods": methods, "results": results,
    "killed_by": killed_by, "survivors": survivors, "timeout_methods": timeout_methods,
}, ensure_ascii=False, indent=2), encoding="utf-8")
print("results ->", out)

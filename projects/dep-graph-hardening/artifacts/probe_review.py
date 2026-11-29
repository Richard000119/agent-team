"""只读探针 #3 —— 针对审核意见的验证（跑在 pristine HEAD 基线上）。

审查员指出 E-6 是空断言，且给出了 HEAD 基线的具体输出。
本探针显式从 `git show HEAD:agent_team.py` 导出 pristine 基线，
在基线上复现审核员的场景，确保 PRD 修订引用的是 HEAD 行为而非工作树行为。

运行：python -X utf8 projects/dep-graph-hardening/artifacts/probe_review.py
"""
import contextlib
import importlib.util
import io
import os
import pathlib
import re
import subprocess
import sys
import tempfile
from unittest.mock import patch

REPO = pathlib.Path(__file__).resolve().parents[3]


def pristine_source():
    """从 git HEAD 导出基线 agent_team.py，不受工作树修改影响。"""
    out = subprocess.run(["git", "show", "HEAD:agent_team.py"], cwd=REPO,
                         capture_output=True, text=True, encoding="utf-8", check=True)
    p = pathlib.Path(tempfile.mkdtemp()) / "head_agent_team.py"
    p.write_text(out.stdout, encoding="utf-8")
    return p


HEAD = pristine_source()
print(f"pristine HEAD 源文件: {HEAD}")
print(f"行数: {len(HEAD.read_text(encoding='utf-8').splitlines())}")


def load(path):
    spec = importlib.util.spec_from_file_location("agent_team_x", path)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def fresh(module, root):
    for name, value in (("ROOT", root), ("PROJECTS", root / "projects"), ("TEAMS", root / "teams")):
        patch.object(module, name, value).start()


def cli(module, *args):
    out, err = io.StringIO(), io.StringIO()
    with patch.object(sys, "argv", [str(HEAD), *args]), contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = module.main()
    return code, out.getvalue(), err.getvalue()


print()
print("=== P-A. HEAD 基线：R1->R2->R3, M1->M2（R1/R2/M1 已完成）===")
team = load(HEAD)
tmp = tempfile.TemporaryDirectory()
root = pathlib.Path(tmp.name)
fresh(team, root)
cli(team, "create-project", "probe goal", "--slug", "probe")
proj = root / "projects" / "probe"


def add(ident, deps="", team_name="engineering", title="Build"):
    return cli(team, "add-task", "probe", ident, title, "--team", team_name, "--role", "worker",
               "--acceptance", "ok", "--depends-on", deps)


# 插入顺序：R 链先，M 链后 —— 于是 R3 的插入序在 M2 之前
add("R1"); add("R2", "R1"); add("R3", "R2")
add("M1"); add("M2", "M1")

tasks = team.load_json(proj / "tasks.json")["tasks"]
for t in tasks:
    if t["id"] in ("R1", "R2", "M1"):
        t["status"] = "completed"
team.save_tasks(proj, tasks)

code, out, err = cli(team, "ready", "probe")
ids = [l.split()[0] for l in out.splitlines() if l]
print(f"--- HEAD ready 输出 | exit={code} | ids={ids}")

by_id = {t["id"]: t for t in team.load_json(proj / "tasks.json")["tasks"]}


def depth(tid, seen=None):
    seen = seen or set()
    if tid in seen:
        return 0
    seen = seen | {tid}
    deps = by_id[tid]["depends_on"]
    return 0 if not deps else 1 + max(depth(d, seen) for d in deps)


d = [depth(i) for i in ids]
nondec = all(d[i] <= d[i + 1] for i in range(len(d) - 1))
print(f"    深度: {dict(zip(ids, d))}")
print(f"    深度非降序? {nondec}")
print(f"    插入序期望: ['R3', 'M2']  (R3 先插入)")
print(f"    深度序期望: ['M2', 'R3']")
print()
if ids == ["R3", "M2"]:
    print("    => 复现审核员结论：HEAD 输出违反深度非降序（深度2 在深度1 前）。")
    print("    => 证实 E-6 旧措辞（拓扑约束谓词）对 ready 集合恒真，无法拦截此缺陷。")
elif not nondec:
    print("    => HEAD 违反深度非降序（顺序与审核员描述略有差异）。")
else:
    print(f"    => 注意：HEAD 在此构造下输出 {ids}，非降序成立。")

print()
print("=== P-B. HEAD 基线：标题含换行时的 ready 输出 ===")
team2 = load(HEAD)
tmp2 = tempfile.TemporaryDirectory()
root2 = pathlib.Path(tmp2.name)
fresh(team2, root2)
cli(team2, "create-project", "g", "--slug", "p3")
code, out, err = cli(team2, "add-task", "p3", "T1", "line1\nline2", "--team", "engineering", "--role", "worker", "--acceptance", "ok")
print(f"--- add-task 标题含换行 | exit={code} | stdout={out.strip()!r} | stderr={err.strip()!r}")
code, out, err = cli(team2, "ready", "p3")
print(f"--- ready stdout repr: {out!r}")
pat = re.compile(r"^[\w-]+ \[[\w-]+\] .+$")
for l in out.splitlines():
    print(f"    行 {l!r} 匹配逐行正则? {bool(pat.match(l))}")
print(f"    整段 stdout.strip() 匹配一次? {bool(pat.match(out.strip()))}")
print(f"    行数: {len(out.splitlines())} (标题 1 行 => 应为 1)")

print()
print("=== P-C. HEAD 基线测试计数 ===")
head_tests = subprocess.run(["git", "show", "HEAD:tests/test_agent_team.py"], cwd=REPO,
                             capture_output=True, text=True, encoding="utf-8", check=True).stdout
print("    HEAD def test_ 计数:", len(re.findall(r"def test_", head_tests)))
wt_tests = (REPO / "tests" / "test_agent_team.py").read_text(encoding="utf-8")
print("    工作树 def test_ 计数:", len(re.findall(r"def test_", wt_tests)))

tmp.cleanup(); tmp2.cleanup()

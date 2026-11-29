"""QA-001 错误优先级断言台 —— PRD §4.3 错误优先级矩阵 / Q-7 / Q-8。

PRD §4.3 决策：**环检测优先于依赖存在性检查**（优先级 5 在 6 之前）。

Commander 指示必须显式覆盖两种场景：
  Q-7  仅依赖缺失、不成环  → 仍报 "依赖任务不存在"（K-2 不回归）
  Q-8  依赖缺失 + 成环      → 只报环错误，不报 "依赖任务不存在"

Q-8 的构造手法（CLI 层无法造环，只能改写 tasks.json）：
  在账本中注入一个已存在的环（C1 <-> C2），
  然后 add-task 一个新任务，depends_on 同时包含
    (a) 环上的节点 C1        → 真实成环边
    (b) 一个不存在的 ID      → 同时触发缺失
  期望：只报环错误（含完整环路径），exit 2

用法：
    python -X utf8 qa-001-error-priority-probe.py
"""
from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

SRC = Path(r"D:\06_personal\agent-team")

BASE_TASKS = [
    {"id": "C1", "title": "cycle node 1", "team": "engineering", "role": "dev", "assignee": None,
     "status": "pending", "depends_on": ["C2"], "description": "c1", "acceptance_criteria": ["ok"],
     "artifacts": [], "summary": "", "review": None, "review_history": [],
     "created_at": "2026-01-01T00:00:00+08:00", "updated_at": "2026-01-01T00:00:00+08:00"},
    {"id": "C2", "title": "cycle node 2", "team": "engineering", "role": "dev", "assignee": None,
     "status": "pending", "depends_on": ["C1"], "description": "c2", "acceptance_criteria": ["ok"],
     "artifacts": [], "summary": "", "review": None, "review_history": [],
     "created_at": "2026-01-01T00:00:00+08:00", "updated_at": "2026-01-01T00:00:00+08:00"},
]


def build_sandbox(root: Path) -> Path:
    root.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(SRC / "agent_team.py", root / "agent_team.py")
    shutil.copyfile(SRC / "team.cmd", root / "team.cmd")
    return root


def write_ledger(root: Path, project: str, tasks: list[dict]) -> Path:
    proj = root / "projects" / project
    proj.mkdir(parents=True, exist_ok=True)
    (proj / "tasks.json").write_text(
        json.dumps({"updated_at": "2026-01-01T00:00:00+08:00", "tasks": tasks},
                   ensure_ascii=False, indent=2), encoding="utf-8", newline="\n")
    (proj / "project.json").write_text(
        json.dumps({"slug": project, "goal": "error priority probe", "status": "active",
                    "created_at": "2026-01-01T00:00:00+08:00"}, ensure_ascii=False),
        encoding="utf-8", newline="\n")
    (proj / "goal.md").write_text("# error priority probe\n", encoding="utf-8")
    (proj / "decisions.json").write_text("{}\n", encoding="utf-8")
    (proj / "events.jsonl").write_text("", encoding="utf-8")
    (proj / "artifacts").mkdir(exist_ok=True)
    (proj / "reports").mkdir(exist_ok=True)
    return proj / "tasks.json"


def run(root: Path, *args: str) -> tuple[int, str, str]:
    proc = subprocess.run(["cmd", "/c", "team.cmd", *args], cwd=str(root),
                          capture_output=True, encoding="utf-8", errors="replace", timeout=60)
    return proc.returncode, proc.stdout, proc.stderr


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest().upper()


def scenario_q7(root: Path) -> list[str]:
    """Q-7：仅依赖缺失、不成环 → 必须报 "依赖任务不存在: {ids}"，exit 2。

    注意：账本本身必须合法（不能有自身依赖缺失的任务），
    否则会先命中 get_tasks() 的账本校验路径（agent_team.py:136），
    报 '任务账本格式错误：依赖任务不存在' 而非 add-task 的 ':199' 措辞。
    两者措辞本就不同，不是回归。
    """
    project = "q7"
    legal = [dict(t) for t in BASE_TASKS]
    legal[0]["depends_on"] = []   # C1 自身无依赖
    legal[1]["depends_on"] = ["C1"]  # C2 -> C1，合法无环
    tpath = write_ledger(root, project, legal)
    before = sha(tpath)
    code, out, err = run(root, "add-task", project, "N1", "new task",
                          "--team", "qa", "--role", "dev", "--acceptance", "ok",
                          "--depends-on", "MISSING-1,MISSING-2")
    after = sha(tpath)
    print(f"\n=== Q-7：仅依赖缺失（不成环） ===")
    print(f"    命令: add-task {project} N1 --depends-on MISSING-1,MISSING-2")
    print(f"    exit={code}")
    print(f"    stdout: {out.strip()!r}")
    print(f"    stderr: {err.strip()!r}")
    print(f"    tasks.json sha256 前: {before}")
    print(f"    tasks.json sha256 后: {after}")
    problems = []
    if code != 2:
        problems.append(f"Q-7: exit={code}，期望 2")
    if "依赖任务不存在" not in err:
        problems.append(f"Q-7: stderr 缺 '依赖任务不存在'（K-2 不回归）")
    for missing in ("MISSING-1", "MISSING-2"):
        if missing not in err:
            problems.append(f"Q-7: stderr 未列出缺失 ID {missing}（K-2 要求列出 ids）")
    if "任务账本格式错误" in err:
        problems.append("Q-7: 命中了 get_tasks 账本校验路径而非 add-task 路径（沙箱账本不合法？）")
    if "环" in err:
        problems.append("Q-7: 不成环场景不应提及环")
    if before != after:
        problems.append("Q-7: tasks.json 字节被修改")
    return problems


def scenario_q8(root: Path) -> list[str]:
    """Q-8：依赖缺失 + 成环 → 只报环错误，exit 2。"""
    project = "q8"
    tpath = write_ledger(root, project, [dict(t) for t in BASE_TASKS])  # C1 <-> C2 已成环
    before = sha(tpath)
    code, out, err = run(root, "add-task", project, "N1", "new task",
                          "--team", "qa", "--role", "dev", "--acceptance", "ok",
                          "--depends-on", "C1,MISSING-1")
    after = sha(tpath)
    print(f"\n=== Q-8：依赖缺失 + 成环（环检测优先） ===")
    print(f"    命令: add-task {project} N1 --depends-on C1,MISSING-1")
    print(f"    exit={code}")
    print(f"    stdout: {out.strip()!r}")
    print(f"    stderr: {err.strip()!r}")
    print(f"    tasks.json sha256 前: {before}")
    print(f"    tasks.json sha256 后: {after}")
    problems = []
    if code != 2:
        problems.append(f"Q-8: exit={code}，期望 2")
    if "环" not in err:
        problems.append("Q-8: stderr 未含 '环'（PRD §5.3 Q-8 要求只报环错误）")
    if "->" not in err:
        problems.append("Q-8: stderr 未含完整环路径（'->' 分隔）")
    if "依赖任务不存在" in err:
        problems.append("Q-8: stderr 含 '依赖任务不存在' —— 环检测未优先于存在性检查")
    if before != after:
        problems.append("Q-8: tasks.json 字节被修改")
    return problems


def scenario_read_path(root: Path) -> list[str]:
    """U-1 决策：get_tasks 遇环抛错 —— 任一读命令即报环并 exit 2。"""
    project = "q9"
    tpath = write_ledger(root, project, [dict(t) for t in BASE_TASKS])
    before = sha(tpath)
    problems = []
    print(f"\n=== U-1：读路径遇环抛错（get_tasks 读检测） ===")
    for cmd in (["ready", project], ["list-tasks", project], ["status", project]):
        code, out, err = run(root, *cmd)
        print(f"    {cmd[0]:11} exit={code}  stdout={out.strip()[:70]!r}  stderr={err.strip()[:120]!r}")
        if code != 2:
            problems.append(f"U-1: {cmd[0]} exit={code}，期望 2（成环账本应不可用）")
        if "环" not in err:
            problems.append(f"U-1: {cmd[0]} stderr 未含 '环'")
        if "->" not in err:
            problems.append(f"U-1: {cmd[0]} stderr 未含完整环路径")
        if "Traceback" in err or "Traceback" in out:
            problems.append(f"U-1: {cmd[0]} 输出含 Python traceback（未走优雅通路）")
    after = sha(tpath)
    if before != after:
        problems.append("U-1: 读路径失败后 tasks.json 被修改（应字节不变）")
    print(f"    tasks.json sha256 前: {before}")
    print(f"    tasks.json sha256 后: {after}")
    return problems


def scenario_lock_release(root: Path) -> list[str]:
    """S-2：失败后立即再调 CLI 能拿锁，无残留锁占用。"""
    project = "qlock"
    write_ledger(root, project, [dict(t) for t in BASE_TASKS])
    problems = []
    print(f"\n=== S-2：失败路径无残留锁占用 ===")
    code1, _, _ = run(root, "ready", project)
    code2, _, _ = run(root, "ready", project)
    lock = root / "projects" / project / ".agent-team.lock"
    size = lock.stat().st_size if lock.exists() else None
    print(f"    连续两次 ready（均应 exit 2）: {code1}, {code2}")
    print(f"    锁文件存在={lock.exists()} size={size}")
    if code1 != 2 or code2 != 2:
        problems.append(f"S-2: 连续调用 exit=({code1},{code2})，期望 (2,2)")
    if lock.exists() and size != 1:
        problems.append(f"S-2: 锁文件 size={size}，期望 1")
    # 成功后应能正常取得锁
    code3, out3, _ = run(root, "list-tasks", project)
    print(f"    再次 list-tasks exit={code3}（证明可再入）")
    return problems


def main() -> int:
    base = Path(tempfile.gettempdir()) / "qa001-error-priority-probe"
    if base.exists():
        shutil.rmtree(base)
    root = build_sandbox(base)
    problems: list[str] = []
    for fn in (scenario_q7, scenario_q8, scenario_read_path, scenario_lock_release):
        problems += fn(root)
    shutil.rmtree(base, ignore_errors=True)

    print(f"\n{'=' * 70}")
    print("=== 错误优先级断言台结论 ===")
    print(f"{'=' * 70}")
    if problems:
        print("判定失败（PRD §4.3 / Q-7 / Q-8 / U-1 / S-2）：")
        for p in problems:
            print(f"    FAIL: {p}")
        return 1
    print("    PASS: Q-7 / Q-8 / U-1 读路径 / S-2 全部满足")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

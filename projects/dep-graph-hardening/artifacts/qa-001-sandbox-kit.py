"""QA-001 沙箱工具原型 — 造环 + 未污染证明。

本脚本只操作自己的临时副本工作区，不触碰真实项目账本。

设计要点（全部来自 Commander 决策 + qa-lead 实测）：
  * 环检测入口 = get_tasks() 读取路径 + cmd_add_task 写路径（纵深防御）
  * 造环只能靠改写 tasks.json（CLI 纯增量，无法造环）
  * 写文件必须用 UTF8Encoding($false)，否则 CLI 报 "Unexpected UTF-8 BOM"
  * 退出码约定：0 成功，2 优雅错误（stderr "错误: <msg>"），1 未捕获异常（traceback）

用法：
    python -X utf8 qa-001-sandbox-kit.py build      # 建沙箱 + 合法菱形图
    python -X utf8 qa-001-sandbox-kit.py cycle      # 造环（D2 真环 / D3 自环）
    python -X utf8 qa-001-sandbox-kit.py snapshot   # 快照比对（未污染证明）
    python -X utf8 qa-001-sandbox-kit.py clean      # 清理沙箱

Windows PowerShell 等价命令见 qa-briefs.md §1.4。
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

SB_ROOT = Path(tempfile.gettempdir()) / "qa001-sandbox"
PROJECT = "e2e"
SRC = Path(r"D:\06_personal\agent-team")

# 菱形依赖图：T-A -> T-B -> T-C -> {T-D, T-E} -> T-F
LEGAL_GRAPH = [
    ("T-A", [], "engineering"),
    ("T-B", ["T-A"], "engineering"),
    ("T-C", ["T-B"], "engineering"),
    ("T-D", ["T-C"], "qa"),
    ("T-E", ["T-C"], "qa"),
    ("T-F", ["T-D", "T-E"], "qa"),
]


def team_cmd(*args: str, cwd: Path | None = None) -> tuple[int, str, str]:
    """调用 team.cmd，返回 (exit_code, stdout, stderr)。"""
    proc = subprocess.run(
        ["cmd", "/c", "team.cmd", *args],
        cwd=str(cwd or SB_ROOT),
        capture_output=True, encoding="utf-8", errors="replace", timeout=60,
    )
    return proc.returncode, proc.stdout, proc.stderr


def show(label: str, code: int, out: str, err: str) -> None:
    """打印一条命令的真实结果 —— 证据原文，不做摘要。"""
    print(f"--- {label} | exit={code}")
    if out.strip():
        print(f"    stdout: {out.strip()!r}")
    if err.strip():
        print(f"    stderr: {err.strip()!r}")


def read_tasks() -> dict:
    path = SB_ROOT / "projects" / PROJECT / "tasks.json"
    return json.loads(path.read_text(encoding="utf-8"))


def write_tasks(data: dict) -> None:
    """无 BOM 写回 —— BOM 会让 CLI 报 'Unexpected UTF-8 BOM'。"""
    path = SB_ROOT / "projects" / PROJECT / "tasks.json"
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8", newline="\n")


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest().upper()


def snapshot(label: str) -> dict:
    """采集项目目录全量指纹 —— 证明'磁盘未被污染'。"""
    proj = SB_ROOT / "projects" / PROJECT
    files = {}
    for p in sorted(proj.rglob("*")):
        if p.is_file():
            rel = p.relative_to(proj).as_posix()
            files[rel] = {"sha256": sha256_file(p), "size": p.stat().st_size}
    events = proj / "events.jsonl"
    snap = {
        "label": label,
        "files": files,
        "tasks_sha256": sha256_file(proj / "tasks.json"),
        "events_lines": len(events.read_text(encoding="utf-8").splitlines()) if events.exists() else 0,
        "events_sha256": sha256_file(events) if events.exists() else None,
    }
    print(f"=== SNAPSHOT {label} ===")
    print(f"    tasks.json sha256 : {snap['tasks_sha256']}")
    print(f"    events.jsonl lines : {snap['events_lines']}")
    print(f"    events.jsonl sha256: {snap['events_sha256']}")
    for rel, meta in snap["files"].items():
        print(f"    {meta['sha256']}  {meta['size']:>6}  {rel}")
    return snap


def diff_snapshots(before: dict, after: dict) -> list[str]:
    """比对两个快照，返回差异描述；空列表 = 完全一致。"""
    problems = []
    if before["tasks_sha256"] != after["tasks_sha256"]:
        problems.append(f"tasks.json 已改变: {before['tasks_sha256']} -> {after['tasks_sha256']}")
    if before["events_lines"] != after["events_lines"]:
        problems.append(f"events.jsonl 行数已改变: {before['events_lines']} -> {after['events_lines']}")
    if before["events_sha256"] != after["events_sha256"]:
        problems.append(f"events.jsonl 内容已改变: {before['events_sha256']} -> {after['events_sha256']}")
    if set(before["files"]) != set(after["files"]):
        added = set(after["files"]) - set(before["files"])
        removed = set(before["files"]) - set(after["files"])
        if added:
            problems.append(f"新增文件: {sorted(added)}")
        if removed:
            problems.append(f"删除文件: {sorted(removed)}")
    for rel in set(before["files"]) & set(after["files"]):
        if before["files"][rel]["sha256"] != after["files"][rel]["sha256"]:
            problems.append(f"文件内容已改变: {rel}")
    return problems


def build() -> None:
    """阶段 A + B：建沙箱与合法菱形依赖图。"""
    if SB_ROOT.exists():
        shutil.rmtree(SB_ROOT)
    SB_ROOT.mkdir(parents=True)
    shutil.copyfile(SRC / "agent_team.py", SB_ROOT / "agent_team.py")
    shutil.copyfile(SRC / "team.cmd", SB_ROOT / "team.cmd")

    show("create-project", *team_cmd("create-project", "QA-001 e2e sandbox", "--slug", PROJECT))
    for ident, deps, team_name in LEGAL_GRAPH:
        args = ["add-task", PROJECT, ident, ident.lower(), "--team", team_name,
                "--role", "dev", "--acceptance", "ok"]
        if deps:
            args += ["--depends-on", ",".join(deps)]
        show(f"add-task {ident}", *team_cmd(*args))

    print("\n=== 依赖图核对 ===")
    for t in read_tasks()["tasks"]:
        print(f"    {t['id']}: depends_on={t['depends_on']}")
    show("ready（此刻应仅含 T-A）", *team_cmd("ready", PROJECT))
    show("list-tasks", *team_cmd("list-tasks", PROJECT))


def cycle(kind: str = "real") -> None:
    """阶段 D：造环。

    kind="real" -> D2 真环：T-A -> T-F -> T-D/T-E -> T-C -> T-B -> T-A
    kind="self" -> D3 自环：T-B -> T-B
    """
    data = read_tasks()
    tasks = data["tasks"]
    by_id = {t["id"]: t for t in tasks}

    if kind == "real":
        # T-A 依赖 T-F，形成 T-A -> T-F -> T-D -> T-C -> T-B -> T-A 长环
        by_id["T-A"]["depends_on"] = ["T-F"]
        expected = "T-A -> T-F -> T-D -> T-C -> T-B -> T-A"
    elif kind == "self":
        by_id["T-B"]["depends_on"] = ["T-B"]
        expected = "T-B -> T-B"
    else:
        raise SystemExit(f"未知 kind: {kind}")

    write_tasks(data)
    print(f"=== 已注入环，预期环路径: {expected} ===")

    print("\n=== 阶段 E：失败路径的磁盘未污染证明 ===")
    before = snapshot("before-cycle-detect")

    print()
    show("ready（读路径应报环）", *team_cmd("ready", PROJECT))
    show("list-tasks（读路径应报环）", *team_cmd("list-tasks", PROJECT))
    show("status（读路径应报环）", *team_cmd("status", PROJECT))

    after = snapshot("after-cycle-detect")

    print()
    print("=== 未污染判定 ===")
    problems = diff_snapshots(before, after)
    if problems:
        for p in problems:
            print(f"    FAIL: {p}")
    else:
        print("    PASS: tasks.json / events.jsonl / 文件清单 三重比对完全一致")

    print()
    print("=== 残留临时文件检查 ===")
    proj = SB_ROOT / "projects" / PROJECT
    leftovers = [p.relative_to(proj).as_posix() for p in proj.rglob("*")
                 if p.is_file() and (p.name.endswith(".tmp") or p.name.startswith("tmp"))]
    print(f"    残留: {leftovers if leftovers else '无'}")

    print()
    print("=== 锁文件检查（应存在、1 字节） ===")
    lock = proj / ".agent-team.lock"
    print(f"    exists={lock.exists()} size={lock.stat().st_size if lock.exists() else 'N/A'}")


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    action = sys.argv[1]
    if action == "build":
        build()
    elif action == "cycle":
        cycle(sys.argv[2] if len(sys.argv) > 2 else "real")
    elif action == "snapshot":
        snapshot(sys.argv[2] if len(sys.argv) > 2 else "adhoc")
    elif action == "clean":
        if SB_ROOT.exists():
            shutil.rmtree(SB_ROOT)
        print(f"已清理 {SB_ROOT}")
    else:
        print(f"未知命令: {action}")
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

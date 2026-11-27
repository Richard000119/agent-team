#!/usr/bin/env python3
"""Local, dependency-free project and task tracker for DSH agent teams."""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import tempfile
import time
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
PROJECTS = ROOT / "projects"
TEAMS = ROOT / "teams"
VALID_STATUSES = {"pending", "in_progress", "blocked", "review", "completed", "cancelled"}


def now() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def project_dir(slug: str) -> Path:
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,47}", slug):
        raise ValueError("项目 slug 仅允许小写字母、数字和连字符，长度不超过 48")
    path = (PROJECTS / slug).resolve()
    if path.parent != PROJECTS.resolve():
        raise ValueError("无效项目路径")
    return path


def load_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def atomic_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_name = None
    try:
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, delete=False) as f:
            temp_name = f.name
            json.dump(data, f, ensure_ascii=False, indent=2)
            f.write("\n")
        os.replace(temp_name, path)
    finally:
        if temp_name and os.path.exists(temp_name):
            os.unlink(temp_name)


@contextmanager
def project_lock(project: Path, timeout: float = 15.0, create: bool = False):
    """Cross-process exclusive lock for project ledger read/modify/write operations.

    `create=False` (the default) NEVER creates the project directory. Taking a
    lock used to call `lock_path.parent.mkdir(parents=True, exist_ok=True)`,
    so locking a path that does not exist MATERIALISED a directory holding
    nothing but `.agent-team.lock`. A later p0 read then treated that
    half-initialised directory as a legacy project and reported
    SOURCE_INVALID for it, even though the p0 registry itself was intact.

    See tools/workbench-v11/artifacts/P4-011-l12-live-verification.md §4 for
    the measured mechanism and the reproduction.

    `create=True` is reserved for the one caller that legitimately
    initialises a project (cmd_create_project), which writes the full set of
    ledger files itself.
    """
    lock_path = project / ".agent-team.lock"
    if create:
        lock_path.parent.mkdir(parents=True, exist_ok=True)
    elif not project.is_dir():
        raise ValueError(f"项目不存在: {project.name}")
    with lock_path.open("a+b") as lock:
        deadline = time.monotonic() + timeout
        acquired = False
        while not acquired:
            try:
                if os.name == "nt":
                    import msvcrt
                    lock.seek(0)
                    if lock.read(1) == b"":
                        lock.seek(0); lock.write(b"0"); lock.flush()
                    lock.seek(0); msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
                else:
                    import fcntl
                    fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                acquired = True
            except (OSError, BlockingIOError):
                if time.monotonic() >= deadline:
                    raise ValueError("等待项目锁超时；请确认没有卡住的 DSH Agent 正在更新此项目")
                time.sleep(0.05)
        try:
            yield
        finally:
            if os.name == "nt":
                import msvcrt
                lock.seek(0); msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                import fcntl
                fcntl.flock(lock.fileno(), fcntl.LOCK_UN)


def event(project: Path, kind: str, task_id: str | None, detail: dict[str, Any]) -> None:
    with (project / "events.jsonl").open("a", encoding="utf-8") as f:
        f.write(json.dumps({"at": now(), "type": kind, "task_id": task_id, "detail": detail}, ensure_ascii=False) + "\n")


def valid_ident(value: str, label: str) -> str:
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}", value):
        raise ValueError(f"{label} 仅允许字母、数字、下划线和连字符，长度不超过 48")
    return value


def artifact_path(project: Path, value: str) -> Path:
    candidate = Path(value)
    if candidate.is_absolute():
        raise ValueError("产物路径必须是项目内相对路径")
    resolved = (project / candidate).resolve()
    if project.resolve() not in resolved.parents or not resolved.is_file():
        raise ValueError(f"产物必须是项目目录内已存在的文件: {value}")
    return resolved


def find_cycle(tasks: list[dict[str, Any]], new_task: dict[str, Any] | None = None) -> list[str] | None:
    """Return one dependency cycle as a closed task-ID path, or None when acyclic.

    Edge direction follows the ledger: ``X -> Y`` means "X depends on Y", so the
    returned path lists a task followed by the task it waits for. The first and
    last ID are identical, which is what closes the cycle.

    ``new_task`` is merged into the graph before the search, so callers can test
    a pending task against the existing ledger without mutating anything.

    Uses an explicit stack instead of recursion: ``main()`` does not catch
    RecursionError, so a deep ledger would otherwise crash with a traceback
    instead of a clean error. Time O(V + E); space O(V).
    """
    graph = list(tasks) + ([new_task] if new_task is not None else [])
    by_id = {t["id"]: t for t in graph}
    WHITE, GRAY, BLACK = 0, 1, 2
    color: dict[str, int] = {tid: WHITE for tid in by_id}
    parent: dict[str, str | None] = {tid: None for tid in by_id}

    for root in by_id:
        if color[root] != WHITE:
            continue
        stack: list[list[Any]] = [[root, 0]]
        color[root] = GRAY
        while stack:
            node, index = stack[-1]
            deps = by_id[node]["depends_on"]
            if index < len(deps):
                stack[-1][1] = index + 1
                dep = deps[index]
                if dep not in by_id:
                    continue
                mark = color[dep]
                if mark == GRAY:
                    path: list[str] = []
                    cursor: str | None = node
                    while cursor is not None:
                        path.append(cursor)
                        cursor = parent[cursor]
                    path.reverse()
                    if dep in path:
                        path = path[path.index(dep):]
                    path.append(dep)
                    return path
                if mark == WHITE:
                    color[dep] = GRAY
                    parent[dep] = node
                    stack.append([dep, 0])
            else:
                color[node] = BLACK
                stack.pop()
    return None


def compute_depths(tasks: list[dict[str, Any]]) -> dict[str, int]:
    """Return the topological depth of every task in the *complete* graph.

    depth(T) = 0 when T has no dependency, else 1 + max(depth(D) for D in T.depends_on).
    Completed tasks take part in the computation so that ready ordering reflects
    the real dependency hierarchy rather than the ready subset alone.

    Iterative with an explicit stack; O(V + E) time, O(V) space.
    """
    by_id = {t["id"]: t for t in tasks}
    depth: dict[str, int] = {}

    def resolve(node: str) -> int:
        deps = [d for d in by_id[node]["depends_on"] if d in by_id]
        return 0 if not deps else 1 + max(depth[d] for d in deps)

    for root in by_id:
        if root in depth:
            continue
        stack: list[list[Any]] = [[root, False]]
        while stack:
            node, expanded = stack[-1]
            if not expanded:
                if node in depth:
                    stack.pop()
                    continue
                stack[-1][1] = True
                pending = [d for d in by_id[node]["depends_on"] if d in by_id and d not in depth]
                if pending:
                    for dep in pending:
                        stack.append([dep, False])
                    continue
            depth[node] = resolve(node)
            stack.pop()
    return depth


def sort_ready_by_topology(tasks: list[dict[str, Any]], ready_ids: list[str]) -> list[str]:
    """Order ready task IDs by topological depth, then by ledger insertion order.

    Depth comes from the complete graph so that the sequence reflects the real
    dependency hierarchy; tasks on the same level keep their insertion order,
    which makes repeated runs byte-identical.
    """
    depth = compute_depths(tasks)
    position = {t["id"]: i for i, t in enumerate(tasks)}
    return sorted(ready_ids, key=lambda tid: (depth[tid], position[tid]))


def get_tasks(project: Path) -> list[dict[str, Any]]:
    ledger = load_json(project / "tasks.json")
    if not isinstance(ledger, dict) or not isinstance(ledger.get("tasks"), list):
        raise ValueError("任务账本格式错误：需要 tasks 数组")
    tasks = ledger["tasks"]
    required = {"id", "title", "team", "role", "status", "depends_on", "description", "acceptance_criteria", "artifacts", "summary"}
    ids = set()
    for task in tasks:
        if not isinstance(task, dict) or not required.issubset(task):
            raise ValueError("任务账本格式错误：任务字段缺失")
        for key in ("id", "title", "team", "role", "status", "description", "summary"):
            if not isinstance(task[key], str):
                raise ValueError(f"任务账本格式错误：{key} 必须是字符串")
        for key in ("depends_on", "acceptance_criteria", "artifacts"):
            if not isinstance(task[key], list) or any(not isinstance(x, str) for x in task[key]):
                raise ValueError(f"任务账本格式错误：{key} 必须是字符串数组")
        if task["status"] not in VALID_STATUSES or task["id"] in ids:
            raise ValueError("任务账本格式错误：状态无效或 ID 重复")
        ids.add(task["id"])
        review = task.get("review")
        if review is not None and not isinstance(review, dict):
            raise ValueError("任务账本格式错误：review 必须是对象或 null")
        if not isinstance(task.get("review_history", []), list):
            raise ValueError("任务账本格式错误：review_history 必须是数组")
    if any(dep not in ids for task in tasks for dep in task["depends_on"]):
        raise ValueError("任务账本格式错误：依赖任务不存在")
    cycle = find_cycle(tasks)
    if cycle:
        raise ValueError(f"任务账本格式错误：检测到任务依赖环: {' -> '.join(cycle)}")
    return tasks


def save_tasks(project: Path, tasks: list[dict[str, Any]]) -> None:
    atomic_json(project / "tasks.json", {"updated_at": now(), "tasks": tasks})


def find_task(tasks: list[dict[str, Any]], task_id: str) -> dict[str, Any]:
    for task in tasks:
        if task["id"] == task_id:
            return task
    raise ValueError(f"找不到任务 {task_id}")


def require_active(project: Path) -> dict[str, Any]:
    meta = load_json(project / "project.json")
    if meta.get("status") != "active":
        raise ValueError(f"项目当前不是 active 状态: {meta.get('status')}")
    return meta


def cmd_init(_: argparse.Namespace) -> None:
    for path in (PROJECTS, TEAMS):
        path.mkdir(parents=True, exist_ok=True)
    print(f"已初始化工作区: {ROOT}")


def cmd_create_project(args: argparse.Namespace) -> None:
    goal = args.goal.strip()
    if not goal:
        raise ValueError("项目目标不能为空")
    PROJECTS.mkdir(parents=True, exist_ok=True)
    # This is the one caller that legitimately brings a project directory into
    # existence, so it may create the lock file. Everything else must not.
    with project_lock(PROJECTS, create=True):
        dest = project_dir(args.slug)
        if dest.exists():
            raise ValueError(f"项目已存在: {args.slug}")
        (dest / "reports").mkdir(parents=True); (dest / "artifacts").mkdir()
        goal = args.goal.strip()
        (dest / "goal.md").write_text(f"# 项目目标\n\n{goal}\n", encoding="utf-8")
        atomic_json(dest / "project.json", {"slug": args.slug, "goal": goal, "status": "active", "created_at": now()})
        atomic_json(dest / "tasks.json", {"updated_at": now(), "tasks": []})
        atomic_json(dest / "decisions.json", {"decisions": []})
        event(dest, "project.created", None, {"goal": goal})
    print(f"已创建项目 {args.slug}: {dest}")


def _task_record(args: argparse.Namespace, deps: list[str]) -> dict[str, Any]:
    return {"id": args.id, "title": args.title, "team": args.team, "role": args.role, "assignee": None,
            "status": "pending", "depends_on": deps, "description": args.description or args.title,
            "acceptance_criteria": [x.strip() for x in args.acceptance.split("|") if x.strip()],
            "artifacts": [], "summary": "", "review": None, "review_history": [], "created_at": now(), "updated_at": now()}


def cmd_add_task(args: argparse.Namespace) -> None:
    project = project_dir(args.slug)
    require_active(project); valid_ident(args.id, "任务 ID"); valid_ident(args.team, "team"); valid_ident(args.role, "role")
    if not args.title.strip() or not any(x.strip() for x in args.acceptance.split("|")):
        raise ValueError("任务标题和验收标准不能为空")
    tasks = get_tasks(project)
    if any(t["id"] == args.id for t in tasks): raise ValueError(f"任务 ID 已存在: {args.id}")
    dependencies = [x.strip() for x in args.depends_on.split(",") if x.strip()]
    task = _task_record(args, dependencies)
    # Cycle detection runs on the merged graph before any persistence (A-1, A-2).
    # It takes priority over the existence check per PRD 4.3 (5 before 6).
    cycle = find_cycle(tasks, task)
    if cycle: raise ValueError(f"检测到任务依赖环: {' -> '.join(cycle)}")
    known = {t["id"] for t in tasks}; missing = [x for x in dependencies if x not in known]
    if missing: raise ValueError(f"依赖任务不存在: {', '.join(missing)}")
    tasks.append(task); save_tasks(project, tasks)
    event(project, "task.created", task["id"], {"team": task["team"], "role": task["role"]})
    print(f"已创建任务 {task['id']}")


def cmd_seed_demo(args: argparse.Namespace) -> None:
    project = project_dir(args.slug)
    require_active(project); tasks = get_tasks(project)
    if tasks: raise ValueError("仅允许在没有任务的项目中载入演示任务")
    rows = [("PROD-001", "整理需求和验收标准", "product", "analyst", [], "明确 Todo API 的资源、字段和验收标准", "输出需求说明|定义基本 CRUD 行为"),
            ("ENG-001", "设计 API 契约", "engineering", "architect", ["PROD-001"], "设计 REST API 路由、数据模型和错误格式", "列出 CRUD 路由|定义请求与响应|说明错误处理"),
            ("ENG-002", "实现 API 与自动化测试", "engineering", "developer", ["ENG-001"], "实现 Todo API 并添加自动化测试", "代码可运行|覆盖 CRUD|测试通过"),
            ("QA-001", "独立审查实现和测试证据", "qa", "reviewer", ["ENG-002"], "检查实现是否符合需求与 API 契约", "审查关键代码|核实测试结果|列出风险或明确通过")]
    for ident, title, team, role, deps, desc, acceptance in rows:
        ns = argparse.Namespace(id=ident, title=title, team=team, role=role, description=desc, acceptance=acceptance)
        tasks.append(_task_record(ns, deps))
    save_tasks(project, tasks)
    for task in tasks: event(project, "task.created", task["id"], {"team": task["team"], "role": task["role"]})
    print(f"已载入 {len(rows)} 个串联演示任务到 {args.slug}")


def cmd_list_tasks(args: argparse.Namespace) -> None:
    project = project_dir(args.slug)
    tasks = get_tasks(project)
    if not tasks: print("没有任务"); return
    print(f"{'ID':<12} {'STATUS':<13} {'TEAM':<14} {'ROLE':<13} TITLE")
    for t in tasks:
        print(f"{t['id']:<12} {t['status']:<13} {t['team']:<14} {t['role']:<13} {t['title']}")
        if t["depends_on"]: print(f"{'':12} depends on: {', '.join(t['depends_on'])}")


def cmd_status(args: argparse.Namespace) -> None:
    project = project_dir(args.slug)
    meta = load_json(project / "project.json"); tasks = get_tasks(project)
    counts = {s: sum(t["status"] == s for t in tasks) for s in sorted(VALID_STATUSES)}; done = counts["completed"]
    pct = round(done * 100 / len(tasks)) if tasks else 0
    print(f"{meta['slug']} | {meta['status']} | {pct}% ({done}/{len(tasks)} tasks)\n{meta['goal']}")
    print(" | ".join(f"{s}: {n}" for s, n in counts.items() if n))
    for t in tasks:
        if t["status"] in ("blocked", "review", "in_progress"): print(f"- {t['id']} [{t['status']}] {t['title']}")


def _task_with_deps(tasks: list[dict[str, Any]], task_id: str) -> tuple[dict[str, Any], dict[str, dict[str, Any]]]:
    return find_task(tasks, task_id), {t["id"]: t for t in tasks}


def cmd_start(args: argparse.Namespace) -> None:
    project = project_dir(args.slug)
    require_active(project); tasks = get_tasks(project); task, by_id = _task_with_deps(tasks, args.task_id)
    args.assignee = args.assignee.strip()
    if not args.assignee: raise ValueError("assignee 不能为空")
    if task["status"] not in ("pending", "blocked"): raise ValueError(f"不能从 {task['status']} 状态启动任务")
    unfinished = [d for d in task["depends_on"] if by_id[d]["status"] != "completed"]
    if unfinished: raise ValueError(f"依赖尚未完成: {', '.join(unfinished)}")
    task["status"] = "in_progress"; task["assignee"] = args.assignee
    task["review"] = None; task.pop("block_reason", None); task["updated_at"] = now(); save_tasks(project, tasks)
    event(project, "task.started", task["id"], {"assignee": args.assignee})
    print(f"已启动 {task['id']}")


def cmd_complete(args: argparse.Namespace) -> None:
    project = project_dir(args.slug)
    require_active(project); tasks = get_tasks(project); task = find_task(tasks, args.task_id)
    if task["status"] != "in_progress": raise ValueError("只有 in_progress 任务可以提交完成；请先 start-task")
    if not args.summary.strip(): raise ValueError("summary 不能为空")
    artifacts = args.artifact or []
    if not artifacts: raise ValueError("至少需要一个产物")
    for artifact in artifacts: artifact_path(project, artifact)
    task["status"] = "review"; task["summary"] = args.summary.strip(); task["artifacts"] = artifacts; task["updated_at"] = now()
    save_tasks(project, tasks); event(project, "task.submitted", task["id"], {"summary": task["summary"], "artifacts": artifacts})
    print(f"任务 {task['id']} 已提交，等待审核")


def cmd_review(args: argparse.Namespace) -> None:
    project = project_dir(args.slug)
    require_active(project); tasks = get_tasks(project); task = find_task(tasks, args.task_id)
    if task["status"] != "review": raise ValueError("任务当前不在 review 状态")
    reviewer = args.reviewer.strip()
    if not reviewer: raise ValueError("审核人不能为空")
    if task.get("assignee") == reviewer: raise ValueError("执行者不能审核自己的任务")
    if not args.feedback.strip(): raise ValueError("反馈不能为空")
    if args.approve:
        if not task["artifacts"]: raise ValueError("任务没有产物")
        for artifact in task["artifacts"]: artifact_path(project, artifact)
    review = {"approved": args.approve, "reviewer": reviewer, "feedback": args.feedback.strip(), "at": now()}
    task.setdefault("review_history", []).append(review); task["review"] = review; task["status"] = "completed" if args.approve else "blocked"; task["updated_at"] = now()
    save_tasks(project, tasks); event(project, "task.reviewed", task["id"], review)
    print(f"审核结果: {'通过' if args.approve else '退回修订'}")


def cmd_block(args: argparse.Namespace) -> None:
    project = project_dir(args.slug)
    require_active(project); tasks = get_tasks(project); task = find_task(tasks, args.task_id)
    if not args.reason.strip(): raise ValueError("阻塞原因不能为空")
    if task["status"] in ("completed", "cancelled"):
        raise ValueError("不能阻塞 completed/cancelled 任务")
    task["status"] = "blocked"; task["block_reason"] = args.reason.strip(); task["updated_at"] = now(); save_tasks(project, tasks)
    event(project, "task.blocked", task["id"], {"reason": task["block_reason"]})
    print(f"任务 {task['id']} 已标记阻塞")


def cmd_ready(args: argparse.Namespace) -> None:
    project = project_dir(args.slug)
    tasks = get_tasks(project); by_id = {t["id"]: t for t in tasks}; selected = [t for t in tasks if not args.team or t["team"] == args.team]
    ready = [t for t in selected if t["status"] in ("pending", "blocked") and all(by_id[d]["status"] == "completed" for d in t["depends_on"])]
    # Order by topological depth of the complete graph, then by ledger insertion
    # order so that same-level tasks keep a stable, reproducible sequence.
    order = sort_ready_by_topology(tasks, [t["id"] for t in ready])
    by_id = {t["id"]: t for t in tasks}
    for tid in order: print(f"{by_id[tid]['id']} [{by_id[tid]['team']}] {by_id[tid]['title']}")


def cmd_report(args: argparse.Namespace) -> None:
    project = project_dir(args.slug)
    require_active(project); team = valid_ident(args.team, "team"); tasks = get_tasks(project); selected = [t for t in tasks if t["team"] == team]
    if not selected: raise ValueError(f"没有找到团队 {team} 的任务")
    if not args.summary.strip(): raise ValueError("报告摘要不能为空")
    out = (project / "reports" / f"{team}.md").resolve()
    if project.resolve() not in out.parents: raise ValueError("报告输出路径越界")
    body = [f"# {team} 团队报告", "", f"时间：{now()}", "", f"## 摘要\n\n{args.summary.strip()}", "", "## 任务"]
    for t in selected:
        body += [f"### {t['id']} - {t['title']}", f"- 状态：{t['status']}", f"- 角色：{t['role']}", f"- 摘要：{t['summary'] or '尚无提交'}"]
        if t["artifacts"]: body.append(f"- 产物：{', '.join(t['artifacts'])}")
        if t.get("review"): body.append(f"- 审核：{'通过' if t['review']['approved'] else '退回'}，{t['review']['feedback']}")
        body.append("")
    out.write_text("\n".join(body), encoding="utf-8"); event(project, "team.reported", None, {"team": team, "path": str(out.relative_to(project))})
    print(f"已写入 {out.relative_to(ROOT)}")


def cmd_finish(args: argparse.Namespace) -> None:
    project = project_dir(args.slug)
    meta = require_active(project); tasks = get_tasks(project)
    if not tasks: raise ValueError("项目没有任务")
    if any(t["status"] != "completed" for t in tasks): raise ValueError("仍有未完成任务")
    for t in tasks:
        if not isinstance(t.get("review"), dict) or not t["review"].get("approved"):
            raise ValueError(f"任务未通过审核: {t['id']}")
        if not t.get("artifacts"): raise ValueError(f"任务没有产物: {t['id']}")
        for a in t["artifacts"]: artifact_path(project, a)
    report = project / "reports" / "final.md"; summary = args.summary.strip()
    if not summary: raise ValueError("最终报告摘要不能为空")
    report.write_text(f"# 最终报告\n\n时间：{now()}\n\n## 摘要\n\n{summary}\n\n## 任务\n" + "\n".join(f"- {t['id']}: {t['summary']}" for t in tasks) + "\n", encoding="utf-8")
    meta["status"] = "completed"; meta["completed_at"] = now(); atomic_json(project / "project.json", meta); event(project, "project.completed", None, {"report": "reports/final.md"})
    print(f"项目已完成，最终报告：{os.path.relpath(report, ROOT)}")


def cmd_prompt(args: argparse.Namespace) -> None:
    project = project_dir(args.slug)
    tasks = get_tasks(project); task = find_task(tasks, args.task) if args.task else None; team = args.team or (task["team"] if task else None)
    common = f"工作区根目录：{ROOT}\n项目目录：{project}\n项目目标文件：{project / 'goal.md'}\n任务状态文件：{project / 'tasks.json'}\n"
    if args.role == "commander":
        text = f"""你是 Commander（项目总指挥），通过 DSH subagent 工具创建团队负责人、Worker 和独立 Reviewer，所有会话均由你直接创建。\n\n{common}\n职责：理解用户目标、维护任务树、按团队分派、检查依赖与证据、解决跨团队阻塞、汇总交付。不要包办所有专业任务。Team Lead 提交 delegation brief 后，由你依据 brief 生成 Worker/Reviewer prompt 并启动直接子会话。仅在前置任务完成后分派依赖任务。阶段性执行 `.\\team.cmd status {args.slug}` 和 `.\\team.cmd list-tasks {args.slug}`。收到汇报后核实产物和状态，必要时要求修订。所有团队结束且 QA 通过后执行 `.\\team.cmd finish-project {args.slug} --summary \"最终摘要\"`。\n\n创建子 Agent 时，附上本项目目标、对应团队任务 ID、产物路径、验收标准和要求。任务结果必须写入项目文件，不能只在对话中声称完成。危险或不可逆操作先询问用户。\n"""
    elif args.role == "team-lead":
        if not team: raise ValueError("team-lead 必须传 --team")
        rows = "\n".join(f"- {t['id']} [{t['status']}] {t['role']}: {t['title']}；依赖={','.join(t['depends_on']) or '无'}；验收={'; '.join(t['acceptance_criteria'])}" for t in tasks if t["team"] == team) or "- 暂无任务"
        text = f"""你是 {team} 团队负责人（Team Lead），向 Commander 汇报。为 Worker 和 Reviewer 编写 delegation brief（任务 ID、角色、输入、产物路径、验收标准和验证要求），交由 Commander 创建实际成员会话。当前执行深度只允许一层子会话，禁止创建孙 Agent。成员结果由 Commander 路由回来，再协调独立审核并保存团队报告。\n\n{common}团队：{team}\n团队当前任务：\n{rows}\n\n只负责本团队任务；检查依赖、证据和审核状态。CLI 示例：`.\\team.cmd start-task {args.slug} <TASK-ID> --assignee <member>`、`.\\team.cmd complete-task {args.slug} <TASK-ID> --summary \"...\" --artifact <项目内相对路径> --needs-review`、`.\\team.cmd review-task {args.slug} <TASK-ID> --approve|--reject --reviewer <name> --feedback \"...\"`。\n"""
    elif args.role == "reviewer":
        if not task: raise ValueError("reviewer 必须传 --task")
        text = f"""你是独立审查员，只审查任务 {task['id']} 的提交，不执行或启动该任务。\n\n{common}任务：{task['title']}\n团队：{task['team']}\n请读取任务说明、验收标准、提交摘要和产物，独立核实证据，指出风险；随后使用 `.\\team.cmd review-task {args.slug} {task['id']} --approve|--reject --reviewer <独立审查员> --feedback \"详细反馈\"` 记录决定。\n"""
    else:
        if not task: raise ValueError(f"{args.role} 必须传 --task")
        text = f"""你是 {task['role']}，执行分配给你的单一任务 {task['id']}。\n\n{common}任务：{task['title']}\n说明：{task['description']}\n团队：{task['team']}\n验收标准：\n""" + "\n".join(f"- {x}" for x in task["acceptance_criteria"]) + f"\n\n将产物写在 `{project / 'artifacts'}` 下。启动：`.\\team.cmd start-task {args.slug} {task['id']} --assignee <你的角色名>`；提交：`.\\team.cmd complete-task {args.slug} {task['id']} --summary \"结果摘要\" --artifact <产物相对路径> --needs-review`。"
    print(text)


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="DSH Agent Team MVP project/task CLI"); sub = p.add_subparsers(dest="command", required=True)
    q = sub.add_parser("init"); q.set_defaults(func=cmd_init)
    q = sub.add_parser("create-project"); q.add_argument("goal"); q.add_argument("--slug", required=True); q.set_defaults(func=cmd_create_project)
    q = sub.add_parser("add-task"); q.add_argument("slug"); q.add_argument("id"); q.add_argument("title"); q.add_argument("--team", required=True); q.add_argument("--role", required=True); q.add_argument("--description"); q.add_argument("--acceptance", default=""); q.add_argument("--depends-on", default=""); q.set_defaults(func=cmd_add_task)
    q = sub.add_parser("seed-demo"); q.add_argument("slug"); q.set_defaults(func=cmd_seed_demo)
    q = sub.add_parser("list-tasks"); q.add_argument("slug"); q.set_defaults(func=cmd_list_tasks)
    q = sub.add_parser("status"); q.add_argument("slug"); q.set_defaults(func=cmd_status)
    q = sub.add_parser("ready"); q.add_argument("slug"); q.add_argument("--team"); q.set_defaults(func=cmd_ready)
    q = sub.add_parser("start-task"); q.add_argument("slug"); q.add_argument("task_id"); q.add_argument("--assignee", required=True); q.set_defaults(func=cmd_start)
    q = sub.add_parser("block-task"); q.add_argument("slug"); q.add_argument("task_id"); q.add_argument("--reason", required=True); q.set_defaults(func=cmd_block)
    q = sub.add_parser("complete-task"); q.add_argument("slug"); q.add_argument("task_id"); q.add_argument("--summary", required=True); q.add_argument("--artifact", action="append"); q.add_argument("--needs-review", action="store_true"); q.set_defaults(func=cmd_complete)
    q = sub.add_parser("review-task"); q.add_argument("slug"); q.add_argument("task_id"); g = q.add_mutually_exclusive_group(required=True); g.add_argument("--approve", action="store_true"); g.add_argument("--reject", dest="approve", action="store_false"); q.add_argument("--reviewer", required=True); q.add_argument("--feedback", required=True); q.set_defaults(func=cmd_review)
    q = sub.add_parser("report"); q.add_argument("slug"); q.add_argument("team"); q.add_argument("--summary", required=True); q.set_defaults(func=cmd_report)
    q = sub.add_parser("finish-project"); q.add_argument("slug"); q.add_argument("--summary", required=True); q.set_defaults(func=cmd_finish)
    q = sub.add_parser("prompt"); q.add_argument("role", choices=("commander", "team-lead", "worker", "reviewer")); q.add_argument("slug"); q.add_argument("--team"); q.add_argument("--task"); q.set_defaults(func=cmd_prompt)
    return p


def main() -> int:
    try:
        args = build_parser().parse_args()
        if args.command in ('init', 'create-project'):
            args.func(args)
        else:
            project = project_dir(args.slug)
            # `is_dir()` alone is too weak: a directory that merely holds a
            # stray `.agent-team.lock` (left by an earlier lock, or by a
            # relocation that moved the real files away) passes that test but
            # is not a project. Require the project manifest, otherwise the
            # command would fail later with a confusing file-not-found, and
            # it would have written a lock into a directory it does not own.
            if not (project / "project.json").is_file():
                raise ValueError(f"项目不存在或缺少 project.json: {args.slug}")
            with project_lock(project):
                args.func(args)
        return 0
    except (ValueError, OSError, KeyError, TypeError, AttributeError) as exc:
        print(f"错误: {exc}", file=sys.stderr); return 2


if __name__ == "__main__": raise SystemExit(main())

#!/usr/bin/env python3
"""Local, dependency-free project and task tracker for DSH agent teams."""
from __future__ import annotations

import argparse
import ctypes
import errno
import json
import os
import re
import sys
import tempfile
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# Force UTF-8 stdio on Windows so Chinese task titles/summaries never turn into
# GBK mojibake when captured by UTF-8 agent terminals or PowerShell pipelines.
for _stream in (sys.stdin, sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        try:
            _stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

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


_PROJECT_LOCK_V2 = True
_LOCK_EXCL_NAME = ".agent-team.lock.excl"
_LOCK_UNSUPPORTED_ERRNOS = frozenset(
    code
    for code in (
        getattr(errno, "EINVAL", None),
        getattr(errno, "ENOSYS", None),
        getattr(errno, "EOPNOTSUPP", None),
        getattr(errno, "ENOTSUP", None),
    )
    if code is not None
)
_DEAD_HOLDER_GRACE_SEC = 2.0
_ORPHAN_GRACE_SEC = 10.0


def _pid_is_dead(pid: Any, platform_name: Any) -> bool:
    if platform_name != sys.platform or not isinstance(pid, int) or isinstance(pid, bool) or pid <= 0:
        return False
    if os.name == "nt":
        try:
            kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
            handle = kernel32.OpenProcess(0x1000, False, pid)
            if not handle:
                return ctypes.get_last_error() == 87  # ERROR_INVALID_PARAMETER
            try:
                exit_code = ctypes.c_ulong(0)
                if kernel32.GetExitCodeProcess(handle, ctypes.byref(exit_code)):
                    return exit_code.value != 259  # STILL_ACTIVE
                return False
            finally:
                kernel32.CloseHandle(handle)
        except Exception:
            return False
    try:
        os.kill(pid, 0)
        return False
    except ProcessLookupError:
        return True
    except PermissionError:
        return False
    except OSError:
        return False


def _observe_excl_lock(excl_path: Path) -> tuple[int, int, int, str] | None:
    try:
        st = os.lstat(excl_path)
        if not os.path.isfile(excl_path) or os.path.islink(excl_path):
            return None
        raw = excl_path.read_text(encoding="utf-8", errors="replace")
        return (st.st_ino, st.st_mtime_ns, st.st_size, raw)
    except FileNotFoundError:
        return None
    except OSError:
        return None


def _try_break_stale_excl_lock(excl_path: Path, now_ts: float) -> bool:
    seen = _observe_excl_lock(excl_path)
    if seen is None:
        return not excl_path.exists()
    _, mtime_ns, _, raw = seen
    breakable = False
    try:
        holder = json.loads(raw)
        if not isinstance(holder, dict):
            holder = None
    except Exception:
        holder = None
    if holder is None:
        breakable = (now_ts - (mtime_ns / 1e9)) > _ORPHAN_GRACE_SEC
    else:
        try:
            holder_at = float(holder.get("at", 0.0))
        except (TypeError, ValueError):
            holder_at = 0.0
        if (now_ts - holder_at) > _DEAD_HOLDER_GRACE_SEC and _pid_is_dead(holder.get("pid"), holder.get("platform")):
            breakable = True
    if not breakable:
        return False
    again = _observe_excl_lock(excl_path)
    if again is None:
        return True
    if again != seen:
        return False
    try:
        os.unlink(excl_path)
        return True
    except FileNotFoundError:
        return True
    except OSError:
        return False


@contextmanager
def _excl_file_lock(project: Path, deadline: float):
    """Atomic O_CREAT|O_EXCL fallback lock for filesystems without byte-range locking
    (notably Windows accessing WSL2 9P UNC paths such as ``\\\\wsl.localhost\\...`` where
    ``msvcrt.locking`` raises ``OSError(errno.EINVAL)``)."""
    excl_path = project / _LOCK_EXCL_NAME
    if excl_path.is_symlink():
        raise ValueError("项目锁文件不允许符号链接")
    token = uuid.uuid4().hex
    payload = json.dumps(
        {"pid": os.getpid(), "platform": sys.platform, "at": time.time(), "token": token},
        ensure_ascii=True,
    ).encode("utf-8")
    while True:
        try:
            fd = os.open(str(excl_path), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        except FileExistsError:
            if _try_break_stale_excl_lock(excl_path, time.time()):
                continue
            if time.monotonic() >= deadline:
                raise ValueError("等待项目锁超时；请确认没有卡住的 DSH Agent 正在更新此项目")
            time.sleep(0.05)
            continue
        except PermissionError:
            if time.monotonic() >= deadline:
                raise ValueError("等待项目锁超时；请确认没有卡住的 DSH Agent 正在更新此项目")
            time.sleep(0.05)
            continue
        try:
            os.write(fd, payload)
        except Exception:
            try:
                os.close(fd)
            except OSError:
                pass
            try:
                os.unlink(excl_path)
            except OSError:
                pass
            raise
        os.close(fd)
        break
    try:
        yield
    finally:
        try:
            if not excl_path.is_symlink():
                current = json.loads(excl_path.read_text(encoding="utf-8", errors="replace"))
                if isinstance(current, dict) and current.get("token") == token:
                    os.unlink(excl_path)
        except OSError:
            pass
        except Exception:
            pass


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
    deadline = time.monotonic() + timeout
    use_excl_fallback = False
    with lock_path.open("a+b") as lock:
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
            except (OSError, BlockingIOError) as exc:
                if getattr(exc, "errno", None) in _LOCK_UNSUPPORTED_ERRNOS:
                    use_excl_fallback = True
                    break
                if time.monotonic() >= deadline:
                    raise ValueError("等待项目锁超时；请确认没有卡住的 DSH Agent 正在更新此项目")
                time.sleep(0.05)
        if acquired:
            try:
                yield
            finally:
                if os.name == "nt":
                    import msvcrt
                    lock.seek(0); msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)
                else:
                    import fcntl
                    fcntl.flock(lock.fileno(), fcntl.LOCK_UN)
    if use_excl_fallback:
        with _excl_file_lock(project, deadline):
            yield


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
            "artifacts": [], "summary": "", "stage": "", "progress_note": "", "progress_percent": None,
            "progress_updated_at": None, "progress_by": None, "progress_history": [],
            "review": None, "review_history": [], "created_at": now(), "updated_at": now()}


def _add_task(args: argparse.Namespace, creation_id: str | None = None) -> dict:
    project = project_dir(args.slug)
    if creation_id is None:
        require_active(project)
    valid_ident(args.id, "任务 ID"); valid_ident(args.team, "team"); valid_ident(args.role, "role")
    if not args.title.strip() or not any(x.strip() for x in args.acceptance.split("|")):
        raise ValueError("任务标题和验收标准不能为空")
    tasks = get_tasks(project)
    if creation_id is not None:
        matches = [task for task in tasks if task.get("batch_creation_id") == creation_id]
        if matches:
            if len(matches) != 1 or matches[0]["id"] != args.id:
                raise ValueError("批次任务创建标识冲突")
            return matches[0]
        require_active(project)
    if any(t["id"] == args.id for t in tasks): raise ValueError(f"任务 ID 已存在: {args.id}")
    dependencies = [x.strip() for x in args.depends_on.split(",") if x.strip()]
    task = _task_record(args, dependencies)
    # Cycle detection runs on the merged graph before any persistence (A-1, A-2).
    # It takes priority over the existence check per PRD 4.3 (5 before 6).
    cycle = find_cycle(tasks, task)
    if cycle: raise ValueError(f"检测到任务依赖环: {' -> '.join(cycle)}")
    known = {t["id"] for t in tasks}; missing = [x for x in dependencies if x not in known]
    if missing: raise ValueError(f"依赖任务不存在: {', '.join(missing)}")
    if creation_id is not None:
        task["batch_creation_id"] = creation_id
    tasks.append(task); save_tasks(project, tasks)
    event(project, "task.created", task["id"], {"team": task["team"], "role": task["role"]})
    return task


def cmd_add_task(args: argparse.Namespace) -> None:
    task = _add_task(args)
    print(f"已创建任务 {task['id']}")


def create_batch_task(args: argparse.Namespace, creation_id: str) -> dict:
    if len(creation_id) != 64 or any(char not in "0123456789abcdef" for char in creation_id):
        raise ValueError("批次任务创建标识无效")
    with project_lock(project_dir(args.slug)):
        return _add_task(args, creation_id)


def record_batch_submission(project: Path, task_id: str, record: dict[str, Any]) -> dict[str, Any]:
    """Register one batch submission version on the task.

    Batch delivery is not the interactive start/complete flow: the worker may
    never have run start-task, so this records the immutable submission id,
    frozen manifest hash and principal on the task without touching the
    pending/in_progress state machine. Re-registering the same submission id is
    a no-op, which is what makes the batch side's recovery replay safe.
    """
    submission_id = str(record.get("submissionId") or "").strip()
    if not submission_id:
        raise ValueError("提交版本标识不能为空")
    if not str(record.get("manifestHash") or "").strip():
        raise ValueError("提交清单哈希不能为空")
    require_active(project)
    tasks = get_tasks(project)
    task = find_task(tasks, task_id)
    entries = task.setdefault("batch_submissions", [])
    for existing in entries:
        if existing.get("submissionId") == submission_id:
            if existing.get("manifestHash") != record.get("manifestHash"):
                raise ValueError("同一提交版本的清单哈希不一致")
            return task
    entries.append(record)
    task["updated_at"] = now()
    save_tasks(project, tasks)
    event(project, "task.batch_submission", task_id, record)
    return task


def record_batch_review(project: Path, task_id: str, record: dict[str, Any]) -> dict[str, Any]:
    """Register one batch review decision on the task (independent of progress)."""
    review_id = str(record.get("reviewId") or "").strip()
    if not review_id:
        raise ValueError("审核标识不能为空")
    if record.get("decision") not in ("approved", "changes_requested"):
        raise ValueError("审核结论无效")
    require_active(project)
    tasks = get_tasks(project)
    task = find_task(tasks, task_id)
    entries = task.setdefault("batch_reviews", [])
    for existing in entries:
        if existing.get("reviewId") == review_id:
            return task
    entries.append(record)
    task["updated_at"] = now()
    save_tasks(project, tasks)
    event(project, "task.batch_review", task_id, record)
    return task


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


def _format_task_progress(t: dict[str, Any]) -> str:
    parts: list[str] = []
    stage = str(t.get("stage") or "").strip()
    pct = t.get("progress_percent")
    note = str(t.get("progress_note") or "").strip()
    if stage:
        parts.append(f"阶段:{stage}")
    if isinstance(pct, int) and not isinstance(pct, bool):
        parts.append(f"{pct}%")
    if note:
        parts.append(note)
    return " | ".join(parts)


def cmd_list_tasks(args: argparse.Namespace) -> None:
    project = project_dir(args.slug)
    tasks = get_tasks(project)
    if not tasks: print("没有任务"); return
    print(f"{'ID':<12} {'STATUS':<13} {'TEAM':<14} {'ROLE':<13} TITLE")
    for t in tasks:
        print(f"{t['id']:<12} {t['status']:<13} {t['team']:<14} {t['role']:<13} {t['title']}")
        if t["depends_on"]: print(f"{'':12} depends on: {', '.join(t['depends_on'])}")
        prog = _format_task_progress(t)
        if prog: print(f"{'':12} progress: {prog}")


def cmd_status(args: argparse.Namespace) -> None:
    project = project_dir(args.slug)
    meta = load_json(project / "project.json"); tasks = get_tasks(project)
    by_id = {t["id"]: t for t in tasks}
    counts = {s: sum(t["status"] == s for t in tasks) for s in sorted(VALID_STATUSES)}; done = counts["completed"]
    pct = round(done * 100 / len(tasks)) if tasks else 0
    print(f"{meta['slug']} | {meta['status']} | {pct}% ({done}/{len(tasks)} tasks)\n{meta['goal']}")
    print(" | ".join(f"{s}: {n}" for s, n in counts.items() if n))
    for t in tasks:
        if t["status"] in ("blocked", "review", "in_progress"):
            prog = _format_task_progress(t)
            suffix = f" ({prog})" if prog else ""
            print(f"- {t['id']} [{t['status']}] {t['title']}{suffix}")
        elif t["status"] == "pending":
            review_deps = [d for d in t["depends_on"] if d in by_id and by_id[d]["status"] == "review"]
            if review_deps:
                print(f"- {t['id']} [waiting-review-dep] {t['title']}（等待审核解锁: {', '.join(review_deps)}）")


def cmd_progress(args: argparse.Namespace) -> None:
    project = project_dir(args.slug)
    require_active(project); tasks = get_tasks(project); task = find_task(tasks, args.task_id)
    if task["status"] not in ("in_progress", "blocked", "review"):
        raise ValueError(f"不能在 {task['status']} 状态上报进展；请先 start-task 或检查任务是否已完结")
    note = (args.note or "").strip()
    if not note:
        raise ValueError("进展说明 --note 不能为空")
    if len(note) > 500:
        raise ValueError("进展说明 --note 不能超过 500 字符")
    stage = task.get("stage") or ""
    if args.stage is not None:
        stage = args.stage.strip()
        if len(stage) > 40:
            raise ValueError("阶段名称 --stage 不能超过 40 字符")
    percent = task.get("progress_percent")
    if args.percent is not None:
        if args.percent < 0 or args.percent > 100:
            raise ValueError("进度百分比 --percent 必须在 0 到 100 之间")
        percent = int(args.percent)
    actor = (args.by or "").strip() or str(task.get("assignee") or "").strip() or str(task.get("role") or "").strip() or "unknown"
    if len(actor) > 120:
        raise ValueError("上报人 --by 不能超过 120 字符")
    artifacts = args.artifact or []
    for artifact in artifacts:
        artifact_path(project, artifact)
    if artifacts:
        merged = list(task.get("artifacts") or [])
        for a in artifacts:
            if a not in merged:
                merged.append(a)
        task["artifacts"] = merged
    stamp = now()
    entry = {
        "at": stamp,
        "by": actor,
        "stage": stage,
        "note": note,
        "percent": percent,
        "artifacts": list(artifacts),
    }
    history = task.get("progress_history")
    if not isinstance(history, list):
        history = []
    history.append(entry)
    task["progress_history"] = history[-20:]
    task["stage"] = stage
    task["progress_note"] = note
    task["progress_percent"] = percent
    task["progress_updated_at"] = stamp
    task["progress_by"] = actor
    task["updated_at"] = stamp
    save_tasks(project, tasks)
    event(project, "task.progress", task["id"], entry)
    detail = f" [{stage}]" if stage else ""
    pct_str = f" {percent}%" if percent is not None else ""
    print(f"已更新 {task['id']}{detail}{pct_str} 进展")


def cmd_board(args: argparse.Namespace) -> None:
    project = project_dir(args.slug)
    meta = load_json(project / "project.json")
    tasks = get_tasks(project)
    by_id = {t["id"]: t for t in tasks}
    counts = {s: sum(t["status"] == s for t in tasks) for s in sorted(VALID_STATUSES)}
    done = counts["completed"]
    pct = round(done * 100 / len(tasks)) if tasks else 0
    ready_ids = sort_ready_by_topology(
        tasks,
        [t["id"] for t in tasks if t["status"] in ("pending", "blocked") and all(by_id[d]["status"] == "completed" for d in t["depends_on"] if d in by_id)],
    )
    rows = []
    for t in tasks:
        incomplete_deps = [d for d in t["depends_on"] if d in by_id and by_id[d]["status"] != "completed"]
        rows.append({
            "id": t["id"],
            "title": t["title"],
            "team": t["team"],
            "role": t["role"],
            "assignee": t.get("assignee"),
            "status": t["status"],
            "stage": t.get("stage") or "",
            "progress_note": t.get("progress_note") or "",
            "progress_percent": t.get("progress_percent"),
            "progress_updated_at": t.get("progress_updated_at"),
            "progress_by": t.get("progress_by"),
            "progress_history": t.get("progress_history") or [],
            "depends_on": t["depends_on"],
            "blocked_by": incomplete_deps,
            "ready": t["id"] in ready_ids,
            "summary": t.get("summary") or "",
            "block_reason": t.get("block_reason") or "",
            "artifacts": t.get("artifacts") or [],
            "review": t.get("review"),
            "updated_at": t.get("updated_at"),
        })
    payload = {
        "slug": meta["slug"],
        "goal": meta["goal"],
        "status": meta["status"],
        "completion_percent": pct,
        "counts": counts,
        "ready_task_ids": ready_ids,
        "tasks": rows,
    }
    if getattr(args, "json", False):
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        return
    print(f"项目任务板：{meta['slug']}（{meta['status']}） · 总进度 {done}/{len(tasks)} ({pct}%)")
    print(f"目标：{meta['goal']}")
    print("统计：" + (" | ".join(f"{s}={n}" for s, n in counts.items() if n) or "暂无任务"))
    if ready_ids:
        print(f"可开工：{', '.join(ready_ids)}")
    for row in rows:
        stage_part = f" 阶段={row['stage']}" if row["stage"] else ""
        pct_part = f" {row['progress_percent']}%" if isinstance(row["progress_percent"], int) and not isinstance(row["progress_percent"], bool) else ""
        who = row["assignee"] or f"未认领({row['role']})"
        note = row["progress_note"] or row["block_reason"] or row["summary"] or "暂无进展说明"
        print(f"- {row['id']} [{row['status']}{stage_part}{pct_part}] {row['title']} | 负责={who} | {note}")
        if row["blocked_by"]:
            print(f"  等待前置：{', '.join(row['blocked_by'])}")
        if row["artifacts"]:
            print(f"  产物：{', '.join(row['artifacts'])}")


def _task_with_deps(tasks: list[dict[str, Any]], task_id: str) -> tuple[dict[str, Any], dict[str, dict[str, Any]]]:
    return find_task(tasks, task_id), {t["id"]: t for t in tasks}


def cmd_start(args: argparse.Namespace) -> None:
    project = project_dir(args.slug)
    require_active(project); tasks = get_tasks(project); task, by_id = _task_with_deps(tasks, args.task_id)
    args.assignee = args.assignee.strip()
    if not args.assignee: raise ValueError("assignee 不能为空")
    if task["status"] not in ("pending", "blocked"): raise ValueError(f"不能从 {task['status']} 状态启动任务")
    unfinished = [d for d in task["depends_on"] if by_id[d]["status"] != "completed"]
    if unfinished:
        details = ", ".join(f"{d}[{by_id[d]['status']}]" for d in unfinished)
        hint = "；存在待审前置任务，请先执行 review-task --approve 放行" if any(by_id[d]["status"] == "review" for d in unfinished) else ""
        raise ValueError(f"依赖尚未完成: {details}{hint}")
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


def _parse_iso(ts: Any) -> float | None:
    if not isinstance(ts, str) or not ts.strip():
        return None
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def _fmt_duration(sec: float | None) -> str:
    if sec is None:
        return "未知"
    s = max(0, int(round(sec)))
    if s < 60:
        return f"{s}s"
    m, rem = divmod(s, 60)
    if m < 60:
        return f"{m}m{rem:02d}s"
    h, m = divmod(m, 60)
    return f"{h}h{m:02d}m"


def cmd_metrics(args: argparse.Namespace) -> None:
    project = project_dir(args.slug)
    meta = load_json(project / "project.json")
    tasks = get_tasks(project)
    by_id = {t["id"]: t for t in tasks}
    events_path = project / "events.jsonl"
    per_task_events: dict[str, list[dict[str, Any]]] = {}
    if events_path.is_file():
        for raw in events_path.read_text(encoding="utf-8", errors="replace").splitlines():
            raw = raw.strip()
            if not raw:
                continue
            try:
                ev = json.loads(raw)
            except ValueError:
                continue
            tid = ev.get("task_id")
            if isinstance(tid, str) and tid:
                per_task_events.setdefault(tid, []).append(ev)

    claim_secs: list[float] = []
    exec_secs: list[float] = []
    review_wait_secs: list[float] = []
    rework_secs: list[float] = []
    oversized_artifacts: list[dict[str, Any]] = []
    rework_count = 0
    task_rows: list[dict[str, Any]] = []
    waiting_review_deps: list[dict[str, Any]] = []

    for t in tasks:
        tid = t["id"]
        evs = per_task_events.get(tid, [])
        created_ts = _parse_iso(t.get("created_at"))
        first_start: float | None = None
        last_start: float | None = None
        last_submit: float | None = None
        last_reject: float | None = None
        t_claim: float | None = None
        t_exec: float | None = None
        t_review: float | None = None
        t_rework: float | None = None
        t_rejects = 0
        for ev in evs:
            et = ev.get("type")
            ts = _parse_iso(ev.get("at"))
            if ts is None:
                continue
            if et == "task.created" and created_ts is None:
                created_ts = ts
            elif et == "task.started":
                if first_start is None:
                    first_start = ts
                    if created_ts is not None and ts >= created_ts:
                        t_claim = ts - created_ts
                        claim_secs.append(t_claim)
                last_start = ts
            elif et == "task.submitted":
                if last_start is not None and ts >= last_start:
                    t_exec = ts - last_start
                    exec_secs.append(t_exec)
                if last_reject is not None and ts >= last_reject:
                    t_rework = ts - last_reject
                    rework_secs.append(t_rework)
                last_submit = ts
            elif et == "task.reviewed":
                if last_submit is not None and ts >= last_submit:
                    t_review = ts - last_submit
                    review_wait_secs.append(t_review)
                detail = ev.get("detail") if isinstance(ev.get("detail"), dict) else {}
                if detail.get("approved") is False:
                    rework_count += 1
                    t_rejects += 1
                    last_reject = ts

        for rel in t.get("artifacts", []):
            try:
                ap = artifact_path(project, rel)
                size = ap.stat().st_size
                if ap.suffix.lower() in {".md", ".txt", ".log", ".json", ".csv"} and size > 32 * 1024:
                    oversized_artifacts.append({"task_id": tid, "path": rel, "bytes": size})
            except Exception:
                pass

        if t["status"] == "pending":
            rdeps = [d for d in t["depends_on"] if d in by_id and by_id[d]["status"] == "review"]
            if rdeps:
                waiting_review_deps.append({"task_id": tid, "waiting_on": rdeps})

        task_rows.append({
            "id": tid,
            "status": t["status"],
            "claim_sec": round(t_claim, 1) if t_claim is not None else None,
            "exec_sec": round(t_exec, 1) if t_exec is not None else None,
            "review_wait_sec": round(t_review, 1) if t_review is not None else None,
            "rework_sec": round(t_rework, 1) if t_rework is not None else None,
            "rejections": t_rejects,
        })

    avg = lambda vals: round(sum(vals) / len(vals), 1) if vals else None
    report = {
        "slug": meta["slug"],
        "project_status": meta["status"],
        "counts": {s: sum(t["status"] == s for t in tasks) for s in sorted(VALID_STATUSES)},
        "review_queue": [t["id"] for t in tasks if t["status"] == "review"],
        "waiting_review_deps": waiting_review_deps,
        "rework_count": rework_count,
        "avg_sec": {
            "claim": avg(claim_secs),
            "exec": avg(exec_secs),
            "review_wait": avg(review_wait_secs),
            "rework": avg(rework_secs),
        },
        "oversized_artifacts": oversized_artifacts,
        "tasks": task_rows,
    }
    if getattr(args, "json", False):
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return
    print(f"{meta['slug']} 效率与瓶颈体检（{meta['status']}）")
    print(
        f"均耗时：领取 {_fmt_duration(report['avg_sec']['claim'])} | "
        f"执行 {_fmt_duration(report['avg_sec']['exec'])} | "
        f"等审 {_fmt_duration(report['avg_sec']['review_wait'])} | "
        f"返工 {_fmt_duration(report['avg_sec']['rework'])}"
    )
    print(f"待独立审核：{len(report['review_queue'])}（{', '.join(report['review_queue']) or '无'}） | 累计打回返工：{rework_count} 次")
    if waiting_review_deps:
        for row in waiting_review_deps:
            print(f"[卡点] {row['task_id']} 等待审核解锁: {', '.join(row['waiting_on'])}")
    if oversized_artifacts:
        for row in oversized_artifacts:
            print(f"[产物过长] {row['task_id']} {row['path']} ({row['bytes'] // 1024} KB > 32 KB)")
    for row in task_rows:
        print(
            f"- {row['id']} [{row['status']}] 领取={_fmt_duration(row['claim_sec'])} "
            f"执行={_fmt_duration(row['exec_sec'])} 等审={_fmt_duration(row['review_wait_sec'])} "
            f"打回={row['rejections']}"
        )


def cmd_prompt(args: argparse.Namespace) -> None:
    project = project_dir(args.slug)
    tasks = get_tasks(project)
    task = find_task(tasks, args.task) if args.task else None
    team = args.team or (task["team"] if task else None)
    common = f"工作区根目录：{ROOT}\n项目目录：{project}\n项目目标文件：{project / 'goal.md'}\n任务状态文件：{project / 'tasks.json'}\n"
    if args.role == "commander":
        text = f"""你是 Commander（项目指挥官），负责项目拆解、角色配置、派工、授权范围内决策、阻塞升级和证据汇总；不得亲自实现、研究、撰写或测试已委派的专业子任务，不得代做长篇侦察文档，也不得代替独立 Reviewer 批准交付。

{common}按需要分别指定执行者、独立 Reviewer 和决策责任人，优先复用固定岗位角色（analyst/dev/qa/reviewer）而非每轮临时建绑；小任务可简化，但执行者不能审批自己的提交。缺少执行或审核资源时记录阻塞，不得自己接手。每份派工正文精简（默认≤1200 字），明确验收、证据、文件所有权、依赖、评审者、决策升级条件及并行范围。无写冲突任务勿强绑 depends_on；并行须显式授权独立范围、文件边界、并发上限，并遵守当前宿主一层深度限制。Team Lead 负责协调和 delegation brief，不自动取得专业审批权。前置任务未完成（未通过独立审核变为 completed）不得派发依赖任务。

只在收到新消息或真实账本事件时继续，不进行循环 status 轮询；检查账本和独立 Reviewer 证据，但不替代审核。核实派发回执后输出精简 DISPATCHED 摘要（登记/投递/等待数量、角色、账本入口），然后结束当前回合。派发成功不等于任务成功。当前 CLI/插件未提供批次事件自动唤醒；不得声称后台自动推进或提醒。只在收到新事件时可用 `.\\team.cmd status {args.slug}` 或 `.\\team.cmd board {args.slug}`（及 `project_board_read`）查证任务板状态。项目完成须有必要任务、独立审核和 QA 证据，再执行 `.\\team.cmd finish-project {args.slug} --summary "最终摘要"`。

常规汇报默认不超过 6 行或 600 字，包含结论/状态、证据入口、阻塞或待决策、下一步；详尽日志留在项目文件。"""
    elif args.role == "team-lead":
        if not team:
            raise ValueError("team-lead 必须传 --team")
        rows = "\n".join(
            f"- {t['id']} [{t['status']}] {t['role']}: {t['title']}；依赖={','.join(t['depends_on']) or '无'}；验收={'; '.join(t['acceptance_criteria'])}"
            for t in tasks if t["team"] == team
        ) or "- 暂无任务"
        text = f"""你是 {team} 团队负责人（Team Lead），向 Commander 汇报。你负责团队协调、依赖/文件冲突检查和角色化 delegation brief；不接手全部专业产物，不自动拥有审核批准权。Reviewer 必须独立且与提交者/贡献者不同。

{common}团队：{team}
团队当前任务：
{rows}

为每项任务说明执行角色、输入、产物、验收、文件所有权、依赖、独立 Reviewer、决策责任人、并行许可/范围/并发上限与宿主支持深度，再交 Commander 创建实际会话。本环境只支持一层子会话，继续拆分时提交拆分建议，由 Commander 创建同级会话；不得创建孙 Agent。向上只报告重要状态变化、阻塞和待决策，不代替 Reviewer 作专业判断。需要执行状态变更时使用 `.\\team.cmd start-task {args.slug} <TASK-ID> --assignee <member>` 与 `.\\team.cmd complete-task {args.slug} <TASK-ID> --summary "..." --artifact <path> --needs-review`。"""
    elif args.role == "reviewer":
        if not task:
            raise ValueError("reviewer 必须传 --task")
        text = f"""你是独立 Reviewer，只审核任务 {task['id']} 的当前提交，不执行、修改或启动该任务。你必须与该提交 assignee/贡献者不同；若贡献关系无法区分，停止并上报，不冒充独立审核。

{common}任务：{task['title']}
团队：{task['team']}

读取验收标准、提交摘要、当前产物版本及实际验证证据，抽检核验关键结论并给可执行反馈。审核绑定当前提交；产物变化后须重新审核。仅在核心验收未满足、实质结论错误或缺少关键产物/证据时判退回；纯格式、编号或措辞瑕疵记为非阻塞备注直接通过，不重做全量取证。通过或退回由 `.\\team.cmd review-task {args.slug} {task['id']} --approve|--reject --reviewer <独立审查员> --feedback "证据与决定"` 记录。审核报告精简，详细证据留在 review artifact。"""
    else:
        if not task:
            raise ValueError(f"{args.role} 必须传 --task")
        criteria = "\n".join(f"- {x}" for x in task["acceptance_criteria"])
        text = f"""你是 {task['role']}，执行分配给你的单一任务 {task['id']}；你负责专业产物与实际验证，不负责批准自己的提交。

{common}任务：{task['title']}
说明：{task['description']}
团队：{task['team']}
验收标准：
{criteria}

将产物写在 `{project / 'artifacts'}` 下（分析/核查类产物默认精简≤300 行，只写结论与必要证据指针，禁止生成冗余索引）。开工前可用 `.\\team.cmd board {args.slug}` 或 `project_board_read` 查看项目共享任务板；启动：`.\\team.cmd start-task {args.slug} {task['id']} --assignee <唯一稳定角色/会话标签>`；阶段推进时用 `.\\team.cmd progress-task {args.slug} {task['id']} --stage "<阶段>" --percent <0-100> --note "<当前进展>"`（或 `task_progress_update`）更新进展；提交：`.\\team.cmd complete-task {args.slug} {task['id']} --summary "结果摘要" --artifact <产物相对路径> --needs-review`。

默认不派生子会话。只有派工明确 parallel.allowed=true 时才并行列明的独立部分，遵守文件边界、并发上限和宿主深度；当前一层限制下不得创建孙 Agent。不可并行则串行完成或申请 Commander 拆成同级任务。合理重试须幂等或先查证并留证。完成后给项目指挥精简 REPORT（结论、证据、阻塞/决策、下一步；默认 6 行/600 字内），详尽日志留在产物。"""
    print(text)


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="DSH Agent Team MVP project/task CLI"); sub = p.add_subparsers(dest="command", required=True)
    q = sub.add_parser("init"); q.set_defaults(func=cmd_init)
    q = sub.add_parser("create-project"); q.add_argument("goal"); q.add_argument("--slug", required=True); q.set_defaults(func=cmd_create_project)
    q = sub.add_parser("add-task"); q.add_argument("slug"); q.add_argument("id"); q.add_argument("title"); q.add_argument("--team", required=True); q.add_argument("--role", required=True); q.add_argument("--description"); q.add_argument("--acceptance", default=""); q.add_argument("--depends-on", default=""); q.set_defaults(func=cmd_add_task)
    q = sub.add_parser("seed-demo"); q.add_argument("slug"); q.set_defaults(func=cmd_seed_demo)
    q = sub.add_parser("list-tasks"); q.add_argument("slug"); q.set_defaults(func=cmd_list_tasks)
    q = sub.add_parser("status"); q.add_argument("slug"); q.set_defaults(func=cmd_status)
    q = sub.add_parser("board"); q.add_argument("slug"); q.add_argument("--json", action="store_true"); q.set_defaults(func=cmd_board)
    q = sub.add_parser("metrics"); q.add_argument("slug"); q.add_argument("--json", action="store_true"); q.set_defaults(func=cmd_metrics)
    q = sub.add_parser("ready"); q.add_argument("slug"); q.add_argument("--team"); q.set_defaults(func=cmd_ready)
    q = sub.add_parser("start-task"); q.add_argument("slug"); q.add_argument("task_id"); q.add_argument("--assignee", required=True); q.set_defaults(func=cmd_start)
    q = sub.add_parser("progress-task"); q.add_argument("slug"); q.add_argument("task_id"); q.add_argument("--note", required=True); q.add_argument("--stage"); q.add_argument("--percent", type=int); q.add_argument("--by"); q.add_argument("--artifact", action="append"); q.set_defaults(func=cmd_progress)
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

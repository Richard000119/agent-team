#!/usr/bin/env python3
"""One-shot JSON bridge for a host-selected, trusted tracker workspace.

Invoke: bundled-python bridge.py --workspace WORKSPACE
stdin: one JSON object. stdout: one JSON object; exit 0 on ok, 2 on error.
Snapshot errors are per-project and do not make the overall snapshot fail.
No agent runtime state is maintained here. Importing the workspace tracker executes
trusted Python: --workspace must come from host configuration, never request data.
"""
from __future__ import annotations

import argparse
import ctypes
import errno
import hashlib
import os
import re
import sqlite3
import time
import uuid
from collections import deque
from contextlib import contextmanager, redirect_stderr, redirect_stdout
import importlib.util
import io
import json
from pathlib import Path, PureWindowsPath
import stat
import sys
from typing import Any
from urllib.parse import quote


def _is_wsl_unc(raw: str) -> bool:
    return bool(re.match(r"^(?:\\\\|//)(?:wsl\.localhost|wsl\$)[\\/]", raw, re.IGNORECASE))


def _sqlite_uri(database: Path, mode: str) -> str:
    raw = str(database)
    if raw.startswith(("\\\\", "//")):
        stripped = re.sub(r"^[\\/]{2}", "", raw)
        segments = [quote(seg, safe="") for seg in re.split(r"[\\/]+", stripped) if seg]
        extra = "&nolock=1" if _is_wsl_unc(raw) else ""
        return f"file://localhost//{'/'.join(segments)}?mode={mode}{extra}"
    return f"{database.as_uri()}?mode={mode}"

for _stream in (sys.stdin, sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        try:
            _stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

MAX_ARTIFACT_BYTES = 256 * 1024
COMMANDS = frozenset({"create-project", "add-task", "progress-task", "block-task", "review-task", "finish-project"})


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
_LOCK_EXCL_NAME = ".agent-team.lock.excl"


def _pid_is_dead(pid: Any, platform_name: Any) -> bool:
    if platform_name != sys.platform or not isinstance(pid, int) or isinstance(pid, bool) or pid <= 0:
        return False
    if os.name == "nt":
        try:
            kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
            handle = kernel32.OpenProcess(0x1000, False, pid)
            if not handle:
                return ctypes.get_last_error() == 87
            try:
                exit_code = ctypes.c_ulong(0)
                if kernel32.GetExitCodeProcess(handle, ctypes.byref(exit_code)):
                    return exit_code.value != 259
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


def _observe_excl_lock(excl_path: Path):
    try:
        st = os.lstat(excl_path)
        if not os.path.isfile(excl_path) or os.path.islink(excl_path):
            return None
        raw = excl_path.read_text(encoding="utf-8", errors="replace")
        return (st.st_ino, st.st_mtime_ns, st.st_size, raw)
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
        breakable = (now_ts - (mtime_ns / 1e9)) > 10.0
    else:
        try:
            holder_at = float(holder.get("at", 0.0))
        except (TypeError, ValueError):
            holder_at = 0.0
        if (now_ts - holder_at) > 2.0 and _pid_is_dead(holder.get("pid"), holder.get("platform")):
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
def _compat_project_lock(project: Path, timeout: float = 15.0, create: bool = False):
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
            except Exception:
                pass


def install_compat_project_lock(module) -> None:
    """Upgrade legacy workspace trackers lacking WSL/9P-safe project_lock fallback."""
    if not getattr(module, "_PROJECT_LOCK_V2", False) and hasattr(module, "project_lock"):
        module.project_lock = _compat_project_lock
        module._PROJECT_LOCK_V2 = True


def load_tracker(workspace: Path):
    root = workspace.resolve(strict=True)
    source = root / "agent_team.py"
    if not source.is_file():
        raise ValueError(f"Workspace tracker missing: {source}; initialize/copy the tracker into this workspace first")
    if source.resolve().parent != root:
        raise ValueError("Workspace tracker must be inside the configured workspace")
    spec = importlib.util.spec_from_file_location("_dsh_team_workspace_tracker", source)
    if spec is None or spec.loader is None:
        raise ValueError("Cannot load workspace tracker")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    install_compat_project_lock(module)
    return module


def projects_root(module) -> Path:
    root = module.ROOT.resolve()
    projects = root / "projects"
    if projects.resolve() != projects:
        raise ValueError("Projects directory must not be a symlink outside or alias of the workspace")
    return projects


def project_path(module, slug: str) -> Path:
    if not isinstance(slug, str):
        raise ValueError("slug must be a string")
    projects = projects_root(module)
    project = module.project_dir(slug)
    if project != projects / slug:
        raise ValueError("Project directory must not be a symlink or alias")
    if not project.is_dir():
        raise ValueError(f"Project does not exist: {slug}")
    return project


def is_project_directory(project: Path) -> bool:
    """True when the directory carries the project manifest.

    A directory that exists under projects/ but holds no `project.json` is
    not a project. It must not be locked, reported as a broken project, or
    treated as a mission — accepting it is how half-initialised project
    directories appeared (see
    tools/workbench-v11/artifacts/P4-011-l12-live-verification.md §4).
    """
    return (project / "project.json").is_file()


def contained_file(project: Path, value: str) -> Path:
    if not isinstance(value, str) or not value or "\x00" in value:
        raise ValueError("path must be a nonempty relative string")
    # Reject Windows absolute/drive paths even when testing on POSIX.
    if Path(value).is_absolute() or PureWindowsPath(value).drive or PureWindowsPath(value).root:
        raise ValueError("path must be project-relative")
    if ".." in value.replace("\\", "/").split("/"):
        raise ValueError("Parent traversal is not allowed")
    candidate = (project / value).resolve()
    if project not in candidate.parents:
        raise ValueError("File resolves outside the project")
    return candidate


def check_internal_paths(project: Path) -> None:
    # CLI opens these paths itself, including its lock. Check before acquiring it.
    for name in (".agent-team.lock", ".agent-team.lock.excl", "project.json", "tasks.json", "goal.md", "events.jsonl", "decisions.json", "reports/final.md"):
        contained_file(project, name)


def snapshot(module) -> dict[str, Any]:
    projects, errors = [], []
    root = projects_root(module)
    if not root.exists():
        return {"ok": True, "projects": [], "errors": []}
    for entry in sorted(root.iterdir(), key=lambda p: p.name):
        if not entry.is_dir():
            continue
        try:
            project = project_path(module, entry.name)
            check_internal_paths(project)
            # A directory is a project only if it carries the project
            # manifest. Anything else under projects/ (a stray directory
            # holding nothing but a `.agent-team.lock`) is not a project and
            # must not be reported as a broken one — it is outside what the
            # tracker owns.
            #
            # This check comes AFTER check_internal_paths on purpose: a
            # symlinked directory that escapes the workspace must still be
            # reported as an escape, even though it carries no manifest.
            if not is_project_directory(project):
                continue
            with module.project_lock(project):
                metadata = module.load_json(contained_file(project, "project.json"))
                if not isinstance(metadata, dict) or metadata.get("slug") != entry.name:
                    raise ValueError("Invalid project metadata or mismatched slug")
                tasks = module.get_tasks(project)
                goal = contained_file(project, "goal.md").read_text(encoding="utf-8")
                with contained_file(project, "events.jsonl").open(encoding="utf-8") as stream:
                    events = [json.loads(line) for line in deque((line for line in stream if line.strip()), maxlen=100)]
                if any(not isinstance(event, dict) for event in events):
                    raise ValueError("Invalid event record")
                projects.append({"slug": entry.name, "metadata": metadata, "tasks": tasks, "goal": goal, "events": events})
        except Exception as exc:
            errors.append({"slug": entry.name, "error": str(exc)})
    return {"ok": True, "projects": projects, "errors": errors}


def command(module, request: dict[str, Any]) -> dict[str, Any]:
    argv = request.get("argv")
    if not isinstance(argv, list) or not argv or any(not isinstance(arg, str) for arg in argv):
        raise ValueError("argv must be a nonempty string array")
    if argv[0] not in COMMANDS:
        raise ValueError(f"Command not allowed: {argv[0]}")
    # Parse using the tracker itself before inspecting project paths. Its main()
    # remains responsible for locks, validation, and review/finish gates.
    out, err = io.StringIO(), io.StringIO()
    previous_argv = sys.argv
    code = 2
    try:
        with redirect_stdout(out), redirect_stderr(err):
            try:
                parsed = module.build_parser().parse_args(argv)
                projects = projects_root(module)
                if argv[0] == "create-project":
                    dest = module.project_dir(parsed.slug)
                    if dest != projects / parsed.slug:
                        raise ValueError("Project directory must not be a symlink or alias")
                    contained_file(projects, ".agent-team.lock")
                else:
                    check_internal_paths(project_path(module, parsed.slug))
                sys.argv = [str(module.__file__), *argv]
                result = module.main()
                code = 0 if result is None else int(result)
            except SystemExit as exc:
                code = exc.code if isinstance(exc.code, int) else 2
            except Exception as exc:
                print(str(exc), file=sys.stderr)
                code = 2
    finally:
        sys.argv = previous_argv
    stdout, stderr = out.getvalue(), err.getvalue()
    response = {"ok": code == 0, "output": stdout + stderr, "stdout": stdout, "stderr": stderr, "exitCode": code}
    if code:
        response["error"] = stderr.strip() or stdout.strip() or f"Tracker exited with code {code}"
    return response


def artifact(module, request: dict[str, Any]) -> dict[str, Any]:
    slug, value = request.get("slug"), request.get("path")
    project = project_path(module, slug)
    check_internal_paths(project)
    # Refuse a directory that is not a project BEFORE taking the lock, so a
    # stray directory under projects/ can never gain a lock file.
    if not is_project_directory(project):
        raise ValueError(f"Project does not exist: {slug}")
    with module.project_lock(project):
        path = contained_file(project, value)
        if not stat.S_ISREG(path.stat().st_mode):
            raise ValueError("Artifact must be a regular file")
        with path.open("rb") as stream:
            data = stream.read(MAX_ARTIFACT_BYTES + 1)
        if len(data) > MAX_ARTIFACT_BYTES:
            raise ValueError(f"Artifact exceeds {MAX_ARTIFACT_BYTES} byte limit")
        if b"\x00" in data:
            raise ValueError("Artifact must be UTF-8 text, not binary")
        content = data.decode("utf-8")
    return {"ok": True, "slug": slug, "path": path.relative_to(project).as_posix(), "content": content, "size": len(data)}


def batch_resolve_task(module, request: dict[str, Any]) -> dict[str, Any]:
    selection = request["selection"]
    creating = request["mode"] == "created"
    recovering = request["mode"] == "recover"
    root = module.ROOT.resolve()
    database = root / ".agent-team-workbench-p0" / "p0.sqlite3"
    if database.resolve(strict=True) != database:
        raise ValueError("Task identity store resolves outside its registered path")
    records_identity = creating or recovering
    mode = "rw" if records_identity else "ro"
    connection = sqlite3.connect(_sqlite_uri(database, mode), uri=True)
    connection.row_factory = sqlite3.Row
    try:
        connection.execute("BEGIN IMMEDIATE" if records_identity else "BEGIN")
        binding_row = connection.execute("SELECT record_json FROM bindings ORDER BY rowid DESC LIMIT 1").fetchone()
        binding = json.loads(binding_row["record_json"]) if binding_row else {}
        workspace_id = request["workspaceId"]
        workspace_key = selection["workspaceKey"]
        if (binding.get("registryWorkspaceId"), binding.get("workspaceKey"), binding.get("canonicalPath")) != (
            workspace_id, workspace_key, str(root)
        ):
            raise ValueError("Workspace identity mismatch")
        mission_id = selection["missionId"]
        mission_generation = selection["missionGeneration"]
        mission = connection.execute(
            "SELECT * FROM identities WHERE workspace_key=? AND kind='mission' AND entity_id=? AND generation=? AND active=1",
            (workspace_key, mission_id, mission_generation),
        ).fetchone()
        if not mission or not mission["locator"].startswith("projects/"):
            raise ValueError("Mission identity unavailable")
        slug = mission["locator"].removeprefix("projects/")
        project = project_path(module, slug)
        check_internal_paths(project)
        with module.project_lock(project):
            metadata = module.load_json(project / "project.json")
            origin = json.loads(mission["source_origin_json"])
            if origin.get("currentStatus") != "active" or origin.get("originCreatedAt") != metadata.get("created_at"):
                raise ValueError("Mission generation mismatch")
            if selection.get("legacySlug", slug) != slug or selection.get("projectId", binding["projectId"]) != binding["projectId"]:
                raise ValueError("Task reference mismatch")
            task_id = selection["taskId"]
            locator = mission_id + "/" + task_id
            identity = connection.execute(
                "SELECT * FROM identities WHERE workspace_key=? AND kind='task' AND locator=? AND active=1",
                (workspace_key, locator),
            ).fetchone()
            if creating:
                creation_id = request["creationId"]
                if not hasattr(module, "create_batch_task") or not re.fullmatch("[0-9a-f]{64}", creation_id):
                    raise ValueError("Workspace tracker must support verified batch task creation")
                previous = next((task for task in module.get_tasks(project) if task.get("batch_creation_id") == creation_id), None)
                if identity and not previous:
                    raise ValueError("Task ID already has an identity")
                args = argparse.Namespace(
                    slug=slug, id=task_id, title=selection["title"], team=selection["team"],
                    role=selection["role"], acceptance=selection["acceptance"], description=selection.get("description"),
                    depends_on=selection.get("dependsOn", ""),
                )
                task = module._add_task(args, creation_id)
            elif recovering:
                matches = [task for task in module.get_tasks(project) if task.get("batch_creation_id") == request["creationId"]]
                if not matches:
                    return {"ok": True, "taskRef": None}
                if len(matches) != 1 or matches[0]["id"] != task_id:
                    raise ValueError("Recovered task does not match the creation key")
                task = matches[0]
            else:
                if selection["workspaceId"] != workspace_id or not identity:
                    raise ValueError("Task identity unavailable")
                if (identity["entity_id"], identity["generation"]) != (selection["taskEntityId"], selection["taskGeneration"]):
                    raise ValueError("Task generation mismatch")
                task = module.find_task(module.get_tasks(project), task_id)
            if identity:
                task_origin = json.loads(identity["source_origin_json"])
                if (identity["parent_mission_id"] != mission_id or task_origin.get("currentStatus") != "active"
                        or task_origin.get("originCreatedAt") != task.get("created_at")):
                    raise ValueError("Task identity no longer resolves")
                entity_id, generation = identity["entity_id"], identity["generation"]
            else:
                entity_id, generation = str(uuid.uuid4()), mission_generation
                task_origin = {"originCreatedAt": task["created_at"], "currentStatus": "active",
                               "originProjectHashAtBinding": hashlib.sha256((project / "tasks.json").read_bytes()).hexdigest(),
                               "bindingRevision": binding["revision"], "registeredAt": module.now(),
                               "attestation": binding["attestation"]}
                connection.execute("INSERT INTO identities VALUES(?,?,?,?,?,?,?,?)",
                                   (workspace_key, "task", locator, generation, entity_id, mission_id, 1, json.dumps(task_origin)))
            connection.commit()
    finally:
        connection.close()
    return {"ok": True, "taskRef": {"workspaceId": workspace_id, "workspaceKey": workspace_key,
            "missionId": mission_id, "missionGeneration": mission_generation, "taskEntityId": entity_id,
            "taskGeneration": generation, "taskId": task_id, "projectId": binding["projectId"], "legacySlug": slug}}


def _batch_task_target(module, task_ref: Any):
    """Resolve a batch taskRef to (project, task_id) through the p0 identity store.

    The same checks batch_resolve_task performs on creation are re-applied here:
    binding path/id/key, mission generation, task entity+generation, and the
    recorded project binding. A taskRef that no longer resolves is refused
    instead of writing into a stale project ledger.
    """
    if not isinstance(task_ref, dict):
        raise ValueError("Task reference must be a JSON object")
    root = module.ROOT.resolve()
    database = root / ".agent-team-workbench-p0" / "p0.sqlite3"
    if database.resolve(strict=True) != database:
        raise ValueError("Task identity store resolves outside its registered path")
    connection = sqlite3.connect(_sqlite_uri(database, "ro"), uri=True)
    connection.row_factory = sqlite3.Row
    try:
        connection.execute("BEGIN")
        binding_row = connection.execute("SELECT record_json FROM bindings ORDER BY rowid DESC LIMIT 1").fetchone()
        binding = json.loads(binding_row["record_json"]) if binding_row else {}
        workspace_key = task_ref["workspaceKey"]
        if (binding.get("registryWorkspaceId"), binding.get("workspaceKey"), binding.get("canonicalPath")) != (
            task_ref["workspaceId"], workspace_key, str(root)
        ):
            raise ValueError("Workspace identity mismatch")
        mission = connection.execute(
            "SELECT * FROM identities WHERE workspace_key=? AND kind='mission' AND entity_id=? AND generation=? AND active=1",
            (workspace_key, task_ref["missionId"], task_ref["missionGeneration"]),
        ).fetchone()
        if not mission or not mission["locator"].startswith("projects/"):
            raise ValueError("Mission identity unavailable")
        slug = mission["locator"].removeprefix("projects/")
        project = project_path(module, slug)
        check_internal_paths(project)
        identity = connection.execute(
            "SELECT * FROM identities WHERE workspace_key=? AND kind='task' AND locator=? AND active=1",
            (workspace_key, mission["entity_id"] + "/" + task_ref["taskId"]),
        ).fetchone()
        if not identity:
            raise ValueError("Task identity unavailable")
        if (identity["entity_id"], identity["generation"]) != (task_ref["taskEntityId"], task_ref["taskGeneration"]):
            raise ValueError("Task generation mismatch")
        metadata = module.load_json(project / "project.json")
        origin = json.loads(mission["source_origin_json"])
        if origin.get("currentStatus") != "active" or origin.get("originCreatedAt") != metadata.get("created_at"):
            raise ValueError("Mission generation mismatch")
        if task_ref.get("legacySlug", slug) != slug or task_ref.get("projectId", binding["projectId"]) != binding["projectId"]:
            raise ValueError("Task reference mismatch")
        return project, task_ref["taskId"]
    finally:
        connection.close()


def batch_task_submit(module, request: dict[str, Any]) -> dict[str, Any]:
    entry = request["entry"]
    if not hasattr(module, "record_batch_submission"):
        raise ValueError("Workspace tracker must support batch submission records")
    project, task_id = _batch_task_target(module, request["taskRef"])
    record = {
        "submissionId": entry["submissionId"], "summary": entry.get("summary", ""),
        "manifest": entry.get("manifest") or [], "manifestHash": entry.get("manifestHash"),
        "principal": entry.get("principal") or {}, "recordedAt": module.now(),
    }
    with module.project_lock(project):
        task = module.record_batch_submission(project, task_id, record)
    return {"ok": True, "record": {**record, "taskStatus": task.get("status")}}


def batch_task_review(module, request: dict[str, Any]) -> dict[str, Any]:
    entry = request["entry"]
    if not hasattr(module, "record_batch_review"):
        raise ValueError("Workspace tracker must support batch review records")
    project, task_id = _batch_task_target(module, request["taskRef"])
    record = {
        "reviewId": entry["reviewId"], "submissionId": entry["submissionId"],
        "decision": entry["decision"], "feedback": entry.get("feedback", ""),
        "manifestHash": entry.get("manifestHash"), "principal": entry.get("principal") or {},
        "recordedAt": module.now(),
    }
    with module.project_lock(project):
        task = module.record_batch_review(project, task_id, record)
    return {"ok": True, "record": {**record, "taskStatus": task.get("status")}}


def dispatch(module, request: Any) -> dict[str, Any]:
    if not isinstance(request, dict):
        raise ValueError("Request must be a JSON object")
    action = request.get("action")
    if action == "batch-resolve-task":
        return batch_resolve_task(module, request)
    if action == "batch-task-submit":
        return batch_task_submit(module, request)
    if action == "batch-task-review":
        return batch_task_review(module, request)
    if action == "snapshot":
        return snapshot(module)
    if action == "command":
        return command(module, request)
    if action == "artifact":
        return artifact(module, request)
    raise ValueError("Unknown action; expected snapshot, command, artifact, or batch action")


def main(argv: list[str] | None = None) -> int:
    # Keep argparse errors in the same machine-readable protocol.
    captured = io.StringIO()
    try:
        parser = argparse.ArgumentParser(description=__doc__)
        parser.add_argument("--workspace", required=True, type=Path)
        with redirect_stdout(captured), redirect_stderr(captured):
            args = parser.parse_args(argv)
        request = json.load(sys.stdin)
        with redirect_stdout(captured), redirect_stderr(captured):
            module = load_tracker(args.workspace)
            response = dispatch(module, request)
    except (Exception, SystemExit) as exc:
        response = {"ok": False, "error": captured.getvalue().strip() or str(exc), "exitCode": 2}
    print(json.dumps(response, ensure_ascii=True))
    return 0 if response["ok"] else response.get("exitCode", 2) or 2


if __name__ == "__main__":
    raise SystemExit(main())

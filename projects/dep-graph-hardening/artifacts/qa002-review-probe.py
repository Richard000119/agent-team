#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""qa002-review-probe.py — QA-002 独立元审查探针（eng-reviewer-2）

设计原则：
  * 沙箱建在 %TEMP%，绝不写仓库 projects/
  * 所有功能断言跑**工作树**基线（512 行）
  * pristine HEAD 仅用于两项对照：合法账本输出一致 / --help 未扩张
  * 写文件无 BOM（encoding='utf-8'）

用法：
  python qa002-review-probe.py <section>
  section ∈ { s1_atomic, s2_lock, s3_leak, s4_depth, s5_determinism,
               s6_concurrent, s7_priority, k17_help, all }
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import time

REPO = pathlib.Path(r"D:\06_personal\agent-team")
PY = sys.executable
SRC = REPO / "agent_team.py"

RESULTS: list[dict] = []


def record(section: str, name: str, verdict: str, detail: str = "") -> None:
    RESULTS.append({"section": section, "name": name, "verdict": verdict, "detail": detail})
    print(f"[{verdict:8s}] {section} :: {name}" + (f"\n           {detail}" if detail else ""))


def sha256(path: pathlib.Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_json_no_bom(path: pathlib.Path, payload) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


# ---------------------------------------------------------------- 沙箱


class Sandbox:
    """一次性工作区：独立 agent_team.py + teams/ + projects/"""

    def __init__(self, worktree: bool = True):
        self.root = pathlib.Path(tempfile.mkdtemp(prefix="qa002r_"))
        self.projects = self.root / "projects"
        self.teams = self.root / "teams"
        self.projects.mkdir(parents=True)
        self.teams.mkdir(parents=True)
        if worktree:
            self.src = REPO / "agent_team.py"
        else:
            raw = subprocess.run(
                ["git", "show", "HEAD:agent_team.py"], cwd=REPO,
                capture_output=True, check=True).stdout
            self.src = self.root / "agent_team_pristine.py"
            self.src.write_bytes(raw)
        self.mod_root = self.root
        self.mod_projects = self.projects
        self.mod_teams = self.teams

    def run(self, *args: str, timeout: int = 60) -> tuple[int, str, str]:
        """在子进程里跑一次 CLI。返回 (rc, stdout, stderr)。"""
        code = f'''
import importlib.util, pathlib, sys, types
src = pathlib.Path(r"{self.src}")
spec = importlib.util.spec_from_file_location("at", str(src))
m = importlib.util.module_from_spec(spec); sys.modules["at"] = m; spec.loader.exec_module(m)
m.ROOT = pathlib.Path(r"{self.root}")
m.PROJECTS = m.ROOT / "projects"
m.TEAMS = m.ROOT / "teams"
sys.argv = ["agent_team.py"] + {list(args)!r}
rc = m.main()
sys.exit(rc)
'''
        script = self.root / "_cli.py"
        script.write_text(code, encoding="utf-8")
        try:
            p = subprocess.run([PY, "-X", "utf8", str(script)], capture_output=True,
                               text=True, encoding="utf-8", errors="replace", timeout=timeout)
            return p.returncode, p.stdout, p.stderr
        except subprocess.TimeoutExpired as e:
            so = e.stdout if isinstance(e.stdout, str) else ""
            se = e.stderr if isinstance(e.stderr, str) else ""
            return "TIMEOUT", so, se

    def project(self, slug: str) -> pathlib.Path:
        return self.projects / slug

    def write_ledger(self, slug: str, tasks: list[dict]) -> pathlib.Path:
        p = self.project(slug) / "tasks.json"
        write_json_no_bom(p, {"updated_at": "2026-01-01T00:00:00+08:00", "tasks": tasks})
        return p

    def make_task(self, tid: str, deps=None, team="qa", role="reviewer",
                  status="pending", title=None) -> dict:
        return {"id": tid, "title": title or f"task {tid}", "team": team, "role": role,
                "assignee": None, "status": status, "depends_on": list(deps or []),
                "description": title or f"task {tid}",
                "acceptance_criteria": ["ok"], "artifacts": [], "summary": "",
                "review": None, "review_history": [],
                "created_at": "2026-01-01T00:00:00+08:00",
                "updated_at": "2026-01-01T00:00:00+08:00"}

    def cleanup(self):
        shutil.rmtree(self.root, ignore_errors=True)


def make_sandbox_with_project(slug="demo", worktree=True) -> Sandbox:
    sb = Sandbox(worktree=worktree)
    sb.run("init")
    sb.run("create-project", "demo goal", "--slug", slug)
    return sb


# ---------------------------------------------------------------- 通用断言


def assert_eq(section, name, got, want, extra=""):
    ok = got == want
    record(section, name, "PASS" if ok else "FAIL",
           f"got={got!r} want={want!r}" + (f" | {extra}" if extra else ""))
    return ok


def assert_true(section, name, cond, detail=""):
    record(section, name, "PASS" if cond else "FAIL", detail)
    return bool(cond)


# ---------------------------------------------------------------- S-1 原子性


def section_s1() -> None:
    S = "S-1"
    sb = make_sandbox_with_project()
    try:
        # --- S-1.1 读路径：存量环账本上跑 ready
        sb.write_ledger("demo", [sb.make_task("CYCLE-A", ["CYCLE-B"]),
                                 sb.make_task("CYCLE-B", ["CYCLE-A"])])
        tasks_p = sb.project("demo") / "tasks.json"
        ev_p = sb.project("demo") / "events.jsonl"
        before_sha = sha256(tasks_p)
        before_files = sorted(p.name for p in sb.project("demo").iterdir()
                              if p.name != ".agent-team.lock")
        before_events = ev_p.read_text(encoding="utf-8").splitlines() if ev_p.exists() else []

        rc, out, err = sb.run("ready", "demo")
        assert_eq(S, "S-1.1 read-path exit=2", rc, 2, f"stderr={err.strip()[:160]}")
        assert_eq(S, "S-1.1 tasks.json SHA unchanged", sha256(tasks_p), before_sha)
        after_files = sorted(p.name for p in sb.project("demo").iterdir()
                             if p.name != ".agent-team.lock")
        assert_eq(S, "S-1.1 project dir file list unchanged", after_files, before_files,
                  f"before={before_files} after={after_files}")
        after_events = ev_p.read_text(encoding="utf-8").splitlines() if ev_p.exists() else []
        assert_eq(S, "S-1.1 events.jsonl line count unchanged", len(after_events), len(before_events))
        assert_true(S, "S-1.1 no 'task.created' appended",
                    not any('"task.created"' in l for l in after_events))

        # --- S-1.2 写路径：add-task 试图造环
        sb2 = make_sandbox_with_project()
        sb2.write_ledger("demo", [sb2.make_task("W1", ["W2"]), sb2.make_task("W2", ["W1"])])
        tp = sb2.project("demo") / "tasks.json"
        ev = sb2.project("demo") / "events.jsonl"
        b_sha = sha256(tp)
        b_files = sorted(p.name for p in sb2.project("demo").iterdir()
                         if p.name != ".agent-team.lock")
        b_ev = ev.read_text(encoding="utf-8").splitlines() if ev.exists() else []
        rc, out, err = sb2.run("add-task", "demo", "NEW1", "new one",
                               "--team", "qa", "--role", "reviewer", "--acceptance", "ok",
                               "--depends-on", "W1")
        assert_eq(S, "S-1.2 write-path exit=2", rc, 2, f"stderr={err.strip()[:160]}")
        assert_eq(S, "S-1.2 tasks.json SHA unchanged", sha256(tp), b_sha)
        assert_eq(S, "S-1.2 project dir file list unchanged",
                  sorted(p.name for p in sb2.project("demo").iterdir()
                         if p.name != ".agent-team.lock"), b_files)
        assert_eq(S, "S-1.2 events.jsonl line count unchanged",
                  len(ev.read_text(encoding="utf-8").splitlines() if ev.exists() else []), len(b_ev))

        # --- S-1.3 极端场景：账本同时有合法任务与成环任务
        sb3 = make_sandbox_with_project()
        sb3.write_ledger("demo", [sb3.make_task("GOOD"), sb3.make_task("X", ["Y"]),
                                  sb3.make_task("Y", ["X"])])
        tp3 = sb3.project("demo") / "tasks.json"
        b3 = sha256(tp3)
        rc, out, err = sb3.run("add-task", "demo", "LEGAL", "legal add",
                               "--team", "qa", "--role", "reviewer", "--acceptance", "ok")
        # 合法任务应当成功（账本本身成环 → 读路径先报环）
        detail = f"rc={rc} stdout={out.strip()[:120]} stderr={err.strip()[:160]}"
        assert_true(S, "S-1.3 cyclic ledger rejects add-task (read-path guard first)",
                    rc == 2, detail)
        assert_eq(S, "S-1.3 tasks.json SHA unchanged (no partial write)", sha256(tp3), b3)

        # --- S-1.4 临时文件残留
        leftovers = [p.name for p in sb3.project("demo").rglob("*")
                     if p.is_file() and (p.name.endswith(".tmp") or p.name.startswith("tmp"))]
        assert_eq(S, "S-1.4 no temp file leftovers", leftovers, [])
        sb2.cleanup(); sb3.cleanup()
    finally:
        sb.cleanup()


# ---------------------------------------------------------------- S-2 锁残留


def section_s2() -> None:
    S = "S-2"
    sb = make_sandbox_with_project()
    try:
        sb.write_ledger("demo", [sb.make_task("A", ["B"]), sb.make_task("B", ["A"])])
        lock = sb.project("demo") / ".agent-team.lock"
        # 连续 3 次失败调用
        rcs = []
        for i in range(3):
            rc, out, err = sb.run("ready", "demo")
            rcs.append(rc)
        assert_eq(S, "S-2.1 repeated failing calls exit=2", rcs, [2, 2, 2])
        assert_true(S, "S-2.2 no lock timeout message",
                    all("等待项目锁超时" not in e for e in [sb.run("ready", "demo")[2]]),
                    "stderr must not mention lock timeout")
        # 失败后立刻再调用，应能立即拿锁
        t0 = time.time()
        rc, out, err = sb.run("ready", "demo")
        dt = time.time() - t0
        assert_true(S, "S-2.3 immediate re-acquire (fast)", rc == 2 and dt < 10,
                    f"rc={rc} elapsed={dt:.3f}s (lock timeout is 15s)")
        # 锁文件内容/大小
        if lock.exists():
            sz = lock.stat().st_size
            content = lock.read_text(encoding="utf-8", errors="replace")
            record(S, "S-2.4 lock file size", "PASS" if sz <= 2 else "RISK",
                   f"size={sz} content={content!r}")
        else:
            record(S, "S-2.4 lock file", "PASS", "no lock file persisted after release")
    finally:
        sb.cleanup()


# ---------------------------------------------------------------- S-3 信息泄露

BANNED = [
    ("absolute win path", lambda s: ":" in s and "\\" in s and any(c.isalpha() for c in s) and
     any(f"{d}:\\" in s for d in "ABCDEFGHIJKLMNOPQRSTUVWXYZ")),
    ("posix absolute path", lambda s: "/home/" in s or "/root/" in s or "/tmp/" in s),
    ("%CD%", lambda s: "%CD%" in s.upper()),
    ("ANSI escape", lambda s: "\x1b" in s or "\x9b" in s),
    ("zero width", lambda s: any(c in s for c in "\u200b\u200c\u200d\u2060\ufeff")),
    ("newline injection", lambda s: ("\n" in s.rstrip("\r\n")) or ("\r" in s.rstrip("\r\n"))),
    ("traceback", lambda s: "Traceback" in s),
    ("home dir", lambda s: str(pathlib.Path.home()) in s),
    ("temp dir", lambda s: tempfile.gettempdir() in s),
    ("username", lambda s: os.environ.get("USERNAME", "\0") in s if os.environ.get("USERNAME") else False),
]


def scan_banned(stderr: str) -> list[str]:
    hits = []
    for label, fn in BANNED:
        try:
            if fn(stderr):
                hits.append(label)
        except Exception:
            pass
    return hits


ALL_COMMANDS = [
    ("init", ["init"]),
    ("create-project", ["create-project", "zz", "--slug", "zz"]),
    ("add-task", ["add-task", "demo", "NEWX", "t", "--team", "qa", "--role", "reviewer",
                  "--acceptance", "ok"]),
    ("seed-demo", ["seed-demo", "demo"]),
    ("list-tasks", ["list-tasks", "demo"]),
    ("status", ["status", "demo"]),
    ("ready", ["ready", "demo"]),
    ("start-task", ["start-task", "demo", "CYCLE-A", "--assignee", "x"]),
    ("block-task", ["block-task", "demo", "CYCLE-A", "--reason", "r"]),
    ("complete-task", ["complete-task", "demo", "CYCLE-A", "--summary", "s"]),
    ("review-task", ["review-task", "demo", "CYCLE-A", "--approve", "--reviewer", "x",
                     "--feedback", "f"]),
    ("report", ["report", "demo", "qa", "--summary", "s"]),
    ("finish-project", ["finish-project", "demo", "--summary", "s"]),
    ("prompt", ["prompt", "commander", "demo"]),
]


def section_s3() -> None:
    S = "S-3"
    sb = make_sandbox_with_project()
    try:
        sb.write_ledger("demo", [sb.make_task("CYCLE-A", ["CYCLE-B"]),
                                 sb.make_task("CYCLE-B", ["CYCLE-A"])])
        stderrs = {}
        exits = {}
        for label, argv in ALL_COMMANDS:
            rc, out, err = sb.run(*argv, timeout=40)
            exits[label] = rc
            stderrs[label] = err
        # 1) 每个命令的 stderr 都不得含禁用串
        bad = {}
        for label, e in stderrs.items():
            h = scan_banned(e)
            if h:
                bad[label] = h
        assert_eq(S, "S-3.1 no banned strings in any of 14 subcommand stderr", bad, {},
                  f"scanned={len(stderrs)} commands")
        # 2) 全部 14 个都应因环而 exit=2（init/create-project 除外：它们不读账本）
        non_cycle = {k: v for k, v in exits.items() if k not in ("init", "create-project")}
        assert_eq(S, "S-3.2 all ledger-reading commands exit=2 on cyclic ledger",
                  sorted(set(non_cycle.values())), [2],
                  f"exits={exits}")
        # 3) stderr 单一性
        distinct = sorted(set(stderrs[k] for k in non_cycle))
        assert_eq(S, "S-3.3 distinct stderr count across ledger commands", len(distinct), 1,
                  f"distinct={len(distinct)} sample={distinct[0][:120] if distinct else ''}")
        # 4) 环路径完整
        sample = distinct[0] if distinct else ""
        assert_true(S, "S-3.4 stderr names the cycle", "环" in sample, sample[:200])
        assert_true(S, "S-3.5 stderr contains closed cycle path",
                    "CYCLE-A -> CYCLE-B -> CYCLE-A" in sample, sample[:200])
        # 5) 畸形任务 ID（含中文/引号/空格）—— qa-lead 未覆盖的维度
        sb2 = make_sandbox_with_project()
        try:
            weird_ids = ['中"文\'引号', "空格 id", "tab\tid", "id\nnewline", "emoji😀id"]
            sb2.write_ledger("demo", [sb2.make_task(i, ["X2"], title=f"title {i}")
                                      for i in weird_ids] + [sb2.make_task("X2", ["中\"文'引号"])])
            rc, out, err = sb2.run("ready", "demo")
            hits = scan_banned(err)
            record(S, "S-3.6 malformed task IDs -> stderr banned-string scan",
                   "PASS" if not hits else "FAIL",
                   f"rc={rc} hits={hits} stderr={err.strip()[:220]!r}")
            record(S, "S-3.7 malformed IDs stdout leak scan", "PASS" if not scan_banned(out) else "FAIL",
                   f"stdout={out.strip()[:220]!r}")
        finally:
            sb2.cleanup()
    finally:
        sb.cleanup()


# ---------------------------------------------------------------- S-4 递归深度/宽度


def section_s4() -> None:
    S = "S-4"
    # 4.1 深链（无环）
    for n in (500, 2000, 5000):
        sb = make_sandbox_with_project()
        try:
            sb.write_ledger("demo", [sb.make_task(f"T{i}", [f"T{i-1}"] if i else [])
                                     for i in range(n)])
            t0 = time.time()
            rc, out, err = sb.run("ready", "demo", timeout=120)
            dt = time.time() - t0
            ok = rc == 0 and "Traceback" not in err
            record(S, f"S-4.1 deep chain n={n}", "PASS" if ok else "FAIL",
                   f"rc={rc} elapsed={dt:.3f}s traceback={'Traceback' in err}")
        finally:
            sb.cleanup()

    # 4.2 宽度：n=50000
    sb = make_sandbox_with_project()
    try:
        n = 50000
        sb.write_ledger("demo", [sb.make_task(f"W{i}") for i in range(n)])
        t0 = time.time()
        rc, out, err = sb.run("ready", "demo", timeout=300)
        dt = time.time() - t0
        ok = rc == 0 and "Traceback" not in err
        record(S, f"S-4.2 wide graph n={n}", "PASS" if ok else "FAIL",
               f"rc={rc} elapsed={dt:.3f}s stdout_lines={len(out.splitlines())}")
    finally:
        sb.cleanup()

    # 4.3 单节点 10000 依赖（宽度维度，最深也只有 1 层）
    sb = make_sandbox_with_project()
    try:
        deps = [f"D{i}" for i in range(10000)]
        tasks = [sb.make_task("HUB", deps)] + [sb.make_task(d) for d in deps]
        sb.write_ledger("demo", tasks)
        t0 = time.time()
        rc, out, err = sb.run("ready", "demo", timeout=300)
        dt = time.time() - t0
        ok = rc == 0 and "Traceback" not in err
        record(S, "S-4.3 single node with 10000 deps", "PASS" if ok else "FAIL",
               f"rc={rc} elapsed={dt:.3f}s")
    finally:
        sb.cleanup()

    # 4.4 compute_depths 纯函数对成环输入（独立子进程 + 超时 + 内存上限）
    for label, tasks in [
        ("2-node", [("X0", ["X1"]), ("X1", ["X0"])]),
        ("self-loop", [("A", ["A"])]),
        ("4-node", [("A", ["B"]), ("B", ["C"]), ("C", ["D"]), ("D", ["A"])]),
    ]:
        code = f'''
import importlib.util, pathlib, sys
spec = importlib.util.spec_from_file_location("at", r"{SRC}")
m = importlib.util.module_from_spec(spec); sys.modules["at"]=m; spec.loader.exec_module(m)
tasks = [{{"id": i, "depends_on": d}} for i, d in {tasks!r}]
print(m.compute_depths(tasks))
'''
        script = pathlib.Path(tempfile.mkdtemp(prefix="qa002d_")) / "d.py"
        script.write_text(code, encoding="utf-8")
        try:
            p = subprocess.run([PY, "-X", "utf8", str(script)], capture_output=True,
                               text=True, encoding="utf-8", errors="replace", timeout=20)
            record(S, f"S-4.4 compute_depths on cyclic graph ({label})", "PASS",
                   f"returned rc={p.returncode} out={p.stdout.strip()[:120]!r}")
        except subprocess.TimeoutExpired:
            record(S, f"S-4.4 compute_depths on cyclic graph ({label})", "FINDING",
                   "TIMEOUT 20s -> infinite loop (no cycle guard in compute_depths)")
        shutil.rmtree(script.parent, ignore_errors=True)


# ---------------------------------------------------------------- S-5 确定性


def section_s5() -> None:
    S = "S-5"
    sb = make_sandbox_with_project()
    try:
        # 5.1 ready 连跑 3 次逐字节相同
        sb.write_ledger("demo", [sb.make_task("S1", ["S2"], status="completed"),
                                 sb.make_task("S2", ["S3"], status="completed"),
                                 sb.make_task("S3", [], status="completed")])
        outs = [sb.run("ready", "demo")[1] for _ in range(3)]
        assert_eq(S, "S-5.1 ready output byte-identical across 3 runs",
                  len(set(outs)), 1, f"outs={outs}")
        # 5.2 深度非降序
        rc, out, err = sb.run("ready", "demo")
        ids = [l.split()[0] for l in out.splitlines() if l.strip()]
        depths = {}
        code = f'''
import importlib.util, pathlib, sys
spec = importlib.util.spec_from_file_location("at", r"{SRC}")
m = importlib.util.module_from_spec(spec); sys.modules["at"]=m; spec.loader.exec_module(m)
tasks = [{{"id": "S1", "depends_on": ["S2"]}}, {{"id": "S2", "depends_on": ["S3"]}}, {{"id": "S3", "depends_on": []}}]
print(m.compute_depths(tasks))
'''
        script = pathlib.Path(tempfile.mkdtemp(prefix="qa002d_")) / "d.py"
        script.write_text(code, encoding="utf-8")
        d = eval(subprocess.run([PY, "-X", "utf8", str(script)], capture_output=True,
                                text=True, encoding="utf-8").stdout.strip())
        shutil.rmtree(script.parent, ignore_errors=True)
        record(S, "S-5.2 depths", "INFO", f"ids={ids} depths={d}")
        # 反例检查：故意倒置插入序
        sb2 = make_sandbox_with_project()
        try:
            sb2.write_ledger("demo", [sb2.make_task("S3", [], status="completed"),
                                      sb2.make_task("S2", ["S3"], status="completed"),
                                      sb2.make_task("S1", ["S2"], status="completed")])
            rc, out, err = sb2.run("ready", "demo")
            ids2 = [l.split()[0] for l in out.splitlines() if l.strip()]
            assert_true(S, "S-5.3 non-empty candidate set (guards against empty assertion)",
                        len(ids2) > 0, f"ids={ids2}")
            assert_true(S, "S-5.4 depth non-decreasing on reversed-insertion graph",
                        ids2 == ["S1", "S2", "S3"], f"ids={ids2} (insertion order was S3,S2,S1)")
            # 空 ready 反例：用不存在的 team
            rc, out, err = sb2.run("ready", "demo", "--team", "no-such-team")
            assert_eq(S, "S-5.5 empty ready -> stdout empty, exit=0", (rc, out), (0, ""))
        finally:
            sb2.cleanup()
        # 5.6 环路径 3 次相同
        sb3 = make_sandbox_with_project()
        try:
            sb3.write_ledger("demo", [sb3.make_task("Z1", ["Z2"]), sb3.make_task("Z2", ["Z1"])])
            errs = [sb3.run("ready", "demo")[2] for _ in range(3)]
            assert_eq(S, "S-5.6 cycle path identical across 3 runs", len(set(errs)), 1,
                      f"err={errs[0].strip()[:160]!r}")
        finally:
            sb3.cleanup()
    finally:
        sb.cleanup()


# ---------------------------------------------------------------- S-6 并发


def section_s6() -> None:
    S = "S-6"
    # 6.1 混合并发：写路径 add-task 与读路径 ready 同时跑
    sb = make_sandbox_with_project()
    try:
        sb.write_ledger("demo", [sb.make_task("A", ["B"]), sb.make_task("B", ["A"])])
        script = sb.root / "_mixed.py"
        script.write_text(f'''
import importlib.util, pathlib, sys
src = pathlib.Path(r"{sb.src}")
spec = importlib.util.spec_from_file_location("at", str(src))
m = importlib.util.module_from_spec(spec); sys.modules["at"]=m; spec.loader.exec_module(m)
m.ROOT = pathlib.Path(r"{sb.root}"); m.PROJECTS = m.ROOT/"projects"; m.TEAMS = m.ROOT/"teams"
sys.argv = ["agent_team.py"] + {list(["ready", "demo"])!r}
sys.exit(m.main())
''', encoding="utf-8")
        procs = []
        for i in range(4):
            argv = ["add-task", "demo", f"W{i}", "t", "--team", "qa", "--role", "reviewer",
                    "--acceptance", "ok", "--depends-on", "A"]
            code = f'''
import importlib.util, pathlib, sys
src = pathlib.Path(r"{sb.src}")
spec = importlib.util.spec_from_file_location("at", str(src))
m = importlib.util.module_from_spec(spec); sys.modules["at"]=m; spec.loader.exec_module(m)
m.ROOT = pathlib.Path(r"{sb.root}"); m.PROJECTS = m.ROOT/"projects"; m.TEAMS = m.ROOT/"teams"
sys.argv = ["agent_team.py"] + {argv!r}
sys.exit(m.main())
'''
            s2 = sb.root / f"_w{i}.py"
            s2.write_text(code, encoding="utf-8")
            procs.append(("write", subprocess.Popen([PY, "-X", "utf8", str(s2)],
                                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                                   text=True, encoding="utf-8", errors="replace")))
        for i in range(4):
            procs.append(("read", subprocess.Popen([PY, "-X", "utf8", str(script)],
                                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                                  text=True, encoding="utf-8", errors="replace")))
        outs = []
        for kind, p in procs:
            o, e = p.communicate(timeout=180)
            outs.append((kind, p.returncode, o, e))
        for kind, rc, o, e in outs:
            print(f"       {kind} rc={rc} stderr={e.strip()[:110]!r}")
        assert_true(S, "S-6.1 mixed concurrency: all exit 0 or 2, no crash",
                    all(rc in (0, 2) for _, rc, _, _ in outs),
                    f"exits={[rc for _, rc, _, _ in outs]}")
        assert_true(S, "S-6.2 no traceback in any concurrent stderr",
                    all("Traceback" not in e for _, _, _, e in outs))
        # 账本仍可解析
        tp = sb.project("demo") / "tasks.json"
        try:
            json.loads(tp.read_text(encoding="utf-8"))
            record(S, "S-6.3 ledger still parses (no half-written JSON)", "PASS",
                   f"size={tp.stat().st_size}")
        except Exception as exc:
            record(S, "S-6.3 ledger still parses (no half-written JSON)", "FAIL", str(exc))
        # 临时文件残留
        leftovers = [p.name for p in sb.project("demo").rglob("*")
                     if p.is_file() and (p.name.endswith(".tmp") or p.name.startswith("tmp"))]
        assert_eq(S, "S-6.4 no temp file leftovers after concurrent writes", leftovers, [])
        # 锁文件
        lock = sb.project("demo") / ".agent-team.lock"
        record(S, "S-6.5 lock file state after concurrency", "PASS",
               f"exists={lock.exists()} size={lock.stat().st_size if lock.exists() else 0}")
    finally:
        sb.cleanup()


# ---------------------------------------------------------------- S-7 错误优先级


def section_s7() -> None:
    S = "S-7"
    sb = make_sandbox_with_project()
    try:
        # 7.1 仅缺失不成环
        rc, out, err = sb.run("add-task", "demo", "M1", "t", "--team", "qa", "--role", "reviewer",
                               "--acceptance", "ok", "--depends-on", "MISSING-1,MISSING-2")
        assert_eq(S, "S-7.1 missing-only exit=2", rc, 2)
        assert_true(S, "S-7.2 missing-only reports 依赖任务不存在 and no 环",
                    "依赖任务不存在" in err and "环" not in err, err.strip()[:180])
        # 7.3 缺失+成环 -> 只报环
        sb.write_ledger("demo", [sb.make_task("C1", ["C2"]), sb.make_task("C2", ["C1"])])
        rc, out, err = sb.run("add-task", "demo", "M2", "t", "--team", "qa", "--role", "reviewer",
                               "--acceptance", "ok", "--depends-on", "MISSING-9")
        assert_eq(S, "S-7.3 missing+cyclic exit=2", rc, 2)
        assert_true(S, "S-7.4 missing+cyclic reports ONLY the cycle",
                    "环" in err and "依赖任务不存在" not in err, err.strip()[:180])
        # 7.5 重复 ID
        rc, out, err = sb.run("add-task", "demo", "C1", "t", "--team", "qa", "--role", "reviewer",
                               "--acceptance", "ok")
        assert_true(S, "S-7.5 duplicate ID rejected", rc == 2 and "已存在" in err, err.strip()[:160])
        # 7.6 空标题
        rc, out, err = sb.run("add-task", "demo", "E1", "", "--team", "qa", "--role", "reviewer",
                               "--acceptance", "ok")
        assert_true(S, "S-7.6 empty title rejected", rc == 2, err.strip()[:160])
        # 7.7 自环识别为环（改写账本）
        sb.write_ledger("demo", [sb.make_task("SELF", ["SELF"])])
        rc, out, err = sb.run("ready", "demo")
        assert_true(S, "S-7.7 self-loop reported as cycle",
                    rc == 2 and "SELF -> SELF" in err, err.strip()[:180])
    finally:
        sb.cleanup()


# ---------------------------------------------------------------- K-17 --help


def section_k17() -> None:
    S = "K-17"
    raw = subprocess.run(["git", "show", "HEAD:agent_team.py"], cwd=REPO,
                         capture_output=True, check=True).stdout
    tmp = pathlib.Path(tempfile.mkdtemp(prefix="qa002help_"))
    try:
        pristine = tmp / "pristine.py"
        pristine.write_bytes(raw)
        work = tmp / "work.py"
        work.write_bytes(SRC.read_bytes())

        def help_of(p: pathlib.Path) -> str:
            r = subprocess.run([PY, "-X", "utf8", str(p), "--help"], capture_output=True,
                               text=True, encoding="utf-8", errors="replace", timeout=60)
            return r.stdout

        def sub_help_of(p: pathlib.Path, sub: str) -> str:
            r = subprocess.run([PY, "-X", "utf8", str(p), sub, "--help"], capture_output=True,
                               text=True, encoding="utf-8", errors="replace", timeout=60)
            return r.stdout

        h1, h2 = help_of(pristine), help_of(work)
        assert_eq(S, "K-17.1 top-level --help byte-identical", h1 == h2, True,
                  f"len pristine={len(h1)} work={len(h2)}")
        mismatched = []
        for label, argv in ALL_COMMANDS:
            a = sub_help_of(pristine, argv[0])
            b = sub_help_of(work, argv[0])
            if a != b:
                mismatched.append(label)
        assert_eq(S, "K-17.2 all 14 subcommand --help byte-identical", mismatched, [])
        # 也做合法账本输出一致性对照（pristine vs worktree）
        sb = make_sandbox_with_project()
        sbp = make_sandbox_with_project(worktree=False)
        try:
            tasks = [sb.make_task("P1"), sb.make_task("P2", ["P1"])]
            sb.write_ledger("demo", tasks)
            sbp.write_ledger("demo", tasks)
            a = sbp.run("ready", "demo")[1]
            b = sb.run("ready", "demo")[1]
            assert_eq(S, "K-17.3 legal-ledger ready output identical pristine vs worktree",
                      a == b, True, f"pristine={a!r} work={b!r}")
        finally:
            sb.cleanup(); sbp.cleanup()
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


SECTIONS = {
    "s1_atomic": section_s1,
    "s2_lock": section_s2,
    "s3_leak": section_s3,
    "s4_depth": section_s4,
    "s5_determinism": section_s5,
    "s6_concurrent": section_s6,
    "s7_priority": section_s7,
    "k17_help": section_k17,
}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("section", nargs="?", default="all")
    args = ap.parse_args()
    names = list(SECTIONS) if args.section == "all" else [args.section]
    out = pathlib.Path(__file__).with_name("qa002-review-results.json")
    # 累积：把既有结果读进来，替换同 section 的条目（支持分段跑）
    existing: list[dict] = []
    if out.exists():
        try:
            existing = json.loads(out.read_text(encoding="utf-8"))
        except Exception:
            existing = []
    for n in names:
        if n not in SECTIONS:
            print(f"unknown section {n}; known: {list(SECTIONS)}")
            return 2
        print(f"\n===== SECTION {n} =====")
        SECTIONS[n]()
    # 合并：本次新增在前，同 section 的旧条目被替换
    # section 名映射：CLI 参数名 -> 报告里的 section 标签
    SECTION_TAG = {
        "s1_atomic": "S-1", "s2_lock": "S-2", "s3_leak": "S-3", "s4_depth": "S-4",
        "s5_determinism": "S-5", "s6_concurrent": "S-6", "s7_priority": "S-7",
        "k17_help": "K-17",
    }
    covered_tags = {SECTION_TAG[n] for n in names if n in SECTION_TAG}
    merged = list(RESULTS) + [e for e in existing if e.get("section") not in covered_tags]
    merged.sort(key=lambda r: r["section"])
    print("\n===== SUMMARY =====")
    fails = [r for r in merged if r["verdict"] == "FAIL"]
    finds = [r for r in merged if r["verdict"] == "FINDING"]
    for r in merged:
        print(f"  {r['verdict']:9s} {r['section']} :: {r['name']}")
    print(f"TOTAL={len(merged)} FAIL={len(fails)} FINDING={len(finds)}")
    out.write_text(json.dumps(merged, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"results -> {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""Behavioral CLI tests; every test owns a disposable workspace."""
import contextlib
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parents[1] / "agent_team.py"
spec = importlib.util.spec_from_file_location("agent_team", SOURCE)
team = importlib.util.module_from_spec(spec)
spec.loader.exec_module(team)


class AgentTeamTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        for name, value in (("ROOT", self.root), ("PROJECTS", self.root / "projects"), ("TEAMS", self.root / "teams")):
            p = patch.object(team, name, value)
            p.start(); self.addCleanup(p.stop)
        self.cli("create-project", "test goal", "--slug", "demo")
        self.project = self.root / "projects" / "demo"
        (self.project / "artifacts" / "result.txt").write_text("tested evidence", encoding="utf-8")

    def cli(self, *args, code=0):
        out, err = io.StringIO(), io.StringIO()
        with patch.object(sys, "argv", [str(SOURCE), *args]), contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            result = team.main()
        self.assertEqual(result, code, err.getvalue())
        return out.getvalue() + err.getvalue()

    def add(self, ident="A", deps="", role="worker", team_name="engineering"):
        return self.cli("add-task", "demo", ident, "Build", "--team", team_name, "--role", role,
                        "--acceptance", "result verified", "--depends-on", deps)

    def start(self, ident="A", assignee="worker-1", code=0):
        return self.cli("start-task", "demo", ident, "--assignee", assignee, code=code)

    def submit(self, ident="A"):
        return self.cli("complete-task", "demo", ident, "--summary", "verified", "--artifact", "artifacts/result.txt", "--needs-review")

    def review(self, ident="A", approve=True, reviewer="reviewer-1", code=0):
        return self.cli("review-task", "demo", ident, "--approve" if approve else "--reject", "--reviewer", reviewer, "--feedback", "checked evidence", code=code)

    def tasks(self):
        return team.load_json(self.project / "tasks.json")["tasks"]

    def test_create_and_duplicate_do_not_precreate_target(self):
        self.assertEqual(team.load_json(self.project / "project.json")["status"], "active")
        self.cli("create-project", "duplicate", "--slug", "demo", code=2)
        self.assertEqual(team.load_json(self.project / "project.json")["goal"], "test goal")
        self.cli("create-project", " ", "--slug", "empty", code=2)
        self.assertFalse((self.root / "projects" / "empty").exists())

    def test_dependencies_and_ready_filter(self):
        self.add(); self.add("B", "A", team_name="qa")
        self.assertIn("依赖尚未完成", self.start("B", code=2))
        ready = self.cli("ready", "demo")
        self.assertIn("A [engineering]", ready); self.assertNotIn("B [qa]", ready)
        self.start(); self.submit(); self.review()
        self.assertIn("B [qa]", self.cli("ready", "demo", "--team", "qa"))
        self.assertNotIn("B [qa]", self.cli("ready", "demo", "--team", "engineering"))
        self.start("B")

    def test_rejection_resubmit_keeps_review_history(self):
        self.add(); self.start(); self.submit(); self.review(approve=False)
        self.assertEqual(self.tasks()[0]["status"], "blocked")
        self.start(); self.submit(); self.review()
        task = self.tasks()[0]
        self.assertEqual(task["status"], "completed")
        self.assertEqual([r["approved"] for r in task["review_history"]], [False, True])

    def test_self_review_and_blank_feedback_are_rejected(self):
        self.add(); self.start(); self.submit()
        self.review(reviewer="worker-1", code=2)
        self.cli("review-task", "demo", "A", "--approve", "--reviewer", "reviewer-1", "--feedback", " ", code=2)
        self.assertEqual(self.tasks()[0]["status"], "review")
        self.assertEqual(self.tasks()[0]["review_history"], [])

    def test_submission_requires_review_artifact_and_summary(self):
        self.add(); self.start()
        base = ("complete-task", "demo", "A")
        self.cli(*base, "--summary", "verified", "--needs-review", code=2)
        self.cli(*base, "--summary", " ", "--artifact", "artifacts/result.txt", code=2)
        self.assertEqual(self.tasks()[0]["status"], "in_progress")
        self.cli(*base, "--summary", "verified", "--artifact", "artifacts/result.txt")
        self.assertEqual(self.tasks()[0]["status"], "review")

    def test_artifact_and_report_traversal_rejected(self):
        self.add(); self.start()
        outside = self.root / "outside.txt"; outside.write_text("outside", encoding="utf-8")
        for value in ("../../outside.txt", str(outside), "artifacts/missing.txt", "artifacts"):
            with self.subTest(value=value):
                self.cli("complete-task", "demo", "A", "--summary", "done", "--artifact", value, "--needs-review", code=2)
        self.cli("report", "demo", "../../escape", "--summary", "report", code=2)
        self.assertFalse((self.root / "escape.md").exists())

    def test_report_rejects_symlink_escape(self):
        self.add()
        external = self.root / "external"; external.mkdir()
        reports = self.project / "reports"
        reports.rmdir()
        try:
            reports.symlink_to(external, target_is_directory=True)
        except OSError:
            reports.mkdir()
            self.skipTest("symlink creation unavailable on this Windows host")
        self.cli("report", "demo", "engineering", "--summary", "report", code=2)
        self.assertFalse((external / "engineering.md").exists())

    def test_identifier_acceptance_and_missing_dependency_validation(self):
        base = ("add-task", "demo", "A", "Build")
        for flags in (("--team", "../qa", "--role", "worker", "--acceptance", "ok"),
                      ("--team", "qa", "--role", "../worker", "--acceptance", "ok"),
                      ("--team", "qa", "--role", "worker", "--acceptance", " | ")):
            self.cli(*base, *flags, code=2)
        self.cli("add-task", "demo", "../A", "Build", "--team", "qa", "--role", "worker", "--acceptance", "ok", code=2)
        self.cli(*base, "--team", "qa", "--role", "worker", "--acceptance", "ok", "--depends-on", "missing", code=2)
        self.assertEqual(self.tasks(), [])

    def test_block_and_required_assignee(self):
        self.add()
        with self.assertRaises(SystemExit) as raised:
            self.cli("start-task", "demo", "A")
        self.assertEqual(raised.exception.code, 2)
        self.start(assignee=" ", code=2)
        self.cli("block-task", "demo", "A", "--reason", "waiting for input")
        self.assertEqual(self.tasks()[0]["block_reason"], "waiting for input")
        self.cli("block-task", "demo", "A", "--reason", " ", code=2)
        self.start()

    def test_finish_requires_nonempty_complete_review_and_existing_artifacts(self):
        self.cli("finish-project", "demo", "--summary", "final", code=2)
        self.add()
        self.cli("finish-project", "demo", "--summary", "final", code=2)
        self.start(); self.submit(); self.review()
        artifact = self.project / "artifacts" / "result.txt"
        artifact.unlink()
        self.cli("finish-project", "demo", "--summary", "final", code=2)
        artifact.write_text("restored", encoding="utf-8")
        tasks = self.tasks(); tasks[0]["review"] = None; team.save_tasks(self.project, tasks)
        self.cli("finish-project", "demo", "--summary", "final", code=2)
        tasks[0]["review"] = {"approved": True}; team.save_tasks(self.project, tasks)
        self.cli("finish-project", "demo", "--summary", "final")
        self.assertEqual(team.load_json(self.project / "project.json")["status"], "completed")
        self.assertIn("final", (self.project / "reports" / "final.md").read_text(encoding="utf-8"))
        for argv in (("add-task", "demo", "B", "Build", "--team", "qa", "--role", "worker", "--acceptance", "ok"),
                     ("start-task", "demo", "A", "--assignee", "worker"),
                     ("block-task", "demo", "A", "--reason", "reason"),
                     ("seed-demo", "demo"),
                     ("complete-task", "demo", "A", "--summary", "ok", "--needs-review"),
                     ("review-task", "demo", "A", "--approve", "--reviewer", "other", "--feedback", "ok")):
            self.assertIn("active", self.cli(*argv, code=2))
        self.cli("status", "demo")

    def test_prompts_use_launcher_and_reviewer_does_not_start(self):
        self.add()
        for role, extra in (("commander", ()), ("team-lead", ("--team", "engineering")), ("worker", ("--task", "A")), ("reviewer", ("--task", "A"))):
            text = self.cli("prompt", role, "demo", *extra)
            self.assertIn(".\\team.cmd", text); self.assertNotIn("python ", text)
            if role == "reviewer":
                self.assertNotIn("start-task", text); self.assertIn("review-task", text)

    def test_prompt_roles_enforce_boundaries_parallel_scope_and_concise_handoff(self):
        self.add()
        commander = self.cli("prompt", "commander", "demo")
        self.assertIn("不得亲自实现", commander)
        self.assertIn("独立 Reviewer", commander)
        self.assertIn("结束当前回合", commander)
        self.assertNotIn("阶段性执行", commander)
        self.assertIn("不得声称后台自动推进", commander)
        self.assertIn("6 行或 600 字", commander)

        lead = self.cli("prompt", "team-lead", "demo", "--team", "engineering")
        self.assertIn("不自动拥有审核批准权", lead)
        self.assertNotIn("review-task", lead)

        worker = self.cli("prompt", "worker", "demo", "--task", "A")
        self.assertIn("parallel.allowed=true", worker)
        self.assertIn("不得创建孙 Agent", worker)
        self.assertIn("不负责批准自己的提交", worker)

        reviewer = self.cli("prompt", "reviewer", "demo", "--task", "A")
        self.assertIn("必须与该提交 assignee/贡献者不同", reviewer)
        self.assertIn("产物变化后须重新审核", reviewer)

    def test_friendly_errors_for_oserror_and_corrupt_ledger(self):
        with patch.object(team, "load_json", side_effect=PermissionError("denied")):
            self.assertIn("错误", self.cli("status", "demo", code=2))
        for value in ("{", '{"tasks": null}', '{"wrong": []}', '{"tasks": [{}]}'):
            (self.project / "tasks.json").write_text(value, encoding="utf-8")
            self.assertIn("错误", self.cli("list-tasks", "demo", code=2))

    def test_main_locks_existing_project_reads_and_writes_but_not_init(self):
        original = team.project_lock
        with patch.object(team, "project_lock", wraps=original) as locked:
            self.cli("init")
            self.assertEqual(locked.call_count, 0)
            for argv in (("status", "demo"), ("list-tasks", "demo"), ("ready", "demo"), ("prompt", "commander", "demo")):
                self.cli(*argv)
            self.assertEqual(locked.call_count, 4)

    def test_same_task_cross_process_start_is_serialized(self):
        self.add()
        script = """import importlib.util, pathlib, sys
s = importlib.util.spec_from_file_location('agent_team', sys.argv[1]); m = importlib.util.module_from_spec(s); s.loader.exec_module(m)
m.ROOT = pathlib.Path(sys.argv[2]); m.PROJECTS = m.ROOT / 'projects'; m.TEAMS = m.ROOT / 'teams'
sys.argv = [sys.argv[1], 'start-task', 'demo', 'A', '--assignee', sys.argv[3]]
raise SystemExit(m.main())
"""
        with team.project_lock(self.project):
            processes = [subprocess.Popen([sys.executable, "-c", script, str(SOURCE), str(self.root), f"worker-{i}"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) for i in range(2)]
        try:
            results = [p.wait(timeout=20) for p in processes]
        finally:
            for p in processes:
                if p.poll() is None: p.kill(); p.wait()
        self.assertEqual(sorted(results), [0, 2])
        self.assertIn(self.tasks()[0]["assignee"], ["worker-0", "worker-1"])
        events = [json.loads(line) for line in (self.project / "events.jsonl").read_text(encoding="utf-8").splitlines()]
        self.assertEqual(sum(e["type"] == "task.started" for e in events), 1)

    def test_project_lock_falls_back_to_excl_file_on_einval_and_recovers_dead_holder(self):
        import errno as _errno
        import os as _os
        import time as _time

        def fail_einval(*_args, **_kwargs):
            raise OSError(_errno.EINVAL, "Invalid argument")

        patch_target = "msvcrt.locking" if _os.name == "nt" else "fcntl.flock"
        excl_path = self.project / ".agent-team.lock.excl"
        with patch(patch_target, side_effect=fail_einval):
            with team.project_lock(self.project, timeout=1.0):
                self.assertTrue(excl_path.is_file())
                with self.assertRaisesRegex(ValueError, "等待项目锁超时"):
                    with team.project_lock(self.project, timeout=0.15):
                        pass
            self.assertFalse(excl_path.exists())

            # Dead-PID stale lock should be safely broken and acquired.
            excl_path.write_text(
                json.dumps({"pid": 99999999, "platform": sys.platform, "at": _time.time() - 60, "token": "dead"}),
                encoding="utf-8",
            )
            with patch.object(team, "_pid_is_dead", return_value=True):
                with team.project_lock(self.project, timeout=1.0):
                    self.assertTrue(excl_path.is_file())
            self.assertFalse(excl_path.exists())

    def test_status_start_and_metrics_surface_review_dep_deadlock_and_bloat(self):
        self.add("A")
        self.add("B", deps="A", role="test_engineer", team_name="qa")
        self.start("A")
        (self.project / "artifacts" / "big.md").write_text("x" * (35 * 1024), encoding="utf-8")
        (self.project / "artifacts" / "report.docx").write_bytes(b"0" * (40 * 1024))
        self.cli("complete-task", "demo", "A", "--summary", "done", "--artifact", "artifacts/big.md", "--artifact", "artifacts/report.docx")

        err = self.start("B", code=2)
        self.assertIn("A[review]", err)
        self.assertIn("review-task --approve", err)

        st = self.cli("status", "demo")
        self.assertIn("[waiting-review-dep]", st)
        self.assertIn("等待审核解锁: A", st)

        metrics_json = json.loads(self.cli("metrics", "demo", "--json"))
        self.assertEqual(metrics_json["review_queue"], ["A"])
        self.assertEqual(metrics_json["waiting_review_deps"], [{"task_id": "B", "waiting_on": ["A"]}])
        self.assertEqual([row["path"] for row in metrics_json["oversized_artifacts"]], ["artifacts/big.md"])

    def test_progress_task_and_shared_board_command(self):
        self.add("A")
        self.add("B", deps="A", role="qa", team_name="qa")
        # Pending task cannot report progress before start-task.
        self.cli("progress-task", "demo", "A", "--note", "提前汇报", code=2)

        self.start("A", assignee="role:dev")
        (self.project / "artifacts" / "wip.md").write_text("draft design", encoding="utf-8")

        # Invalid percent & blank note rejected.
        self.cli("progress-task", "demo", "A", "--note", " ", code=2)
        self.cli("progress-task", "demo", "A", "--note", "越界", "--percent", "101", code=2)
        self.cli("progress-task", "demo", "A", "--note", "越界产物", "--artifact", "../../escape.txt", code=2)

        out = self.cli(
            "progress-task", "demo", "A",
            "--stage", "实现", "--percent", "45", "--by", "role:dev",
            "--note", "已完成核心接口路由，正在补单测", "--artifact", "artifacts/wip.md",
        )
        self.assertIn("已更新 A [实现] 45% 进展", out)

        # Follow-up update without --stage keeps previous stage and caps history at 20.
        for idx in range(22):
            self.cli("progress-task", "demo", "A", "--note", f"迭代更新 #{idx}", "--percent", str(min(99, 46 + idx)))
        task = self.tasks()[0]
        self.assertEqual(task["stage"], "实现")
        self.assertEqual(task["progress_note"], "迭代更新 #21")
        self.assertEqual(task["progress_by"], "role:dev")
        self.assertEqual(len(task["progress_history"]), 20)
        self.assertIn("artifacts/wip.md", task["artifacts"])

        # status / list-tasks / board surface stage and progress_note.
        self.assertIn("阶段:实现", self.cli("status", "demo"))
        self.assertIn("阶段:实现", self.cli("list-tasks", "demo"))
        board_text = self.cli("board", "demo")
        self.assertIn("项目任务板：demo", board_text)
        self.assertIn("阶段=实现", board_text)
        self.assertIn("等待前置：A", board_text)

        board_json = json.loads(self.cli("board", "demo", "--json"))
        self.assertEqual(board_json["slug"], "demo")
        self.assertEqual(board_json["ready_task_ids"], [])
        row_a = next(r for r in board_json["tasks"] if r["id"] == "A")
        row_b = next(r for r in board_json["tasks"] if r["id"] == "B")
        self.assertEqual(row_a["stage"], "实现")
        self.assertEqual(row_a["progress_note"], "迭代更新 #21")
        self.assertEqual(row_b["blocked_by"], ["A"])

        # Completed task cannot accept new progress updates.
        self.submit("A")
        self.review("A")
        self.cli("progress-task", "demo", "A", "--note", "已完结后更新", code=2)


if __name__ == "__main__":
    unittest.main()

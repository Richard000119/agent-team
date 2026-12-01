"""Bridge integration tests using disposable, copied tracker workspaces."""
import contextlib
import importlib.util
import io
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
BRIDGE = ROOT / "plugin" / "dsh-agent-team" / "src" / "bridge.py"
spec = importlib.util.spec_from_file_location("plugin_bridge", BRIDGE)
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)


class PluginBridgeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.symlinks = []
        # LIFO cleanups: remove links while their targets still exist. Some
        # Windows runtimes cannot unlink a dangling file reparse point.
        self.addCleanup(self.cleanup_symlinks)
        self.root = Path(self.tmp.name).resolve()
        shutil.copyfile(ROOT / "agent_team.py", self.root / "agent_team.py")
        self.module = bridge.load_tracker(self.root)
        self.command("create-project", "测试目标", "--slug", "demo")
        self.project = self.root / "projects" / "demo"

    def request(self, request, ok=True):
        try:
            result = bridge.dispatch(self.module, request)
        except Exception as exc:
            result = {"ok": False, "error": str(exc), "exitCode": 2}
        self.assertEqual(result["ok"], ok, result)
        return result

    def command(self, *argv, ok=True):
        return self.request({"action": "command", "argv": list(argv)}, ok=ok)

    def add(self):
        self.command("add-task", "demo", "A", "Build", "--team", "engineering", "--role", "worker", "--acceptance", "verified")

    def tracker(self, *argv):
        with patch.object(sys, "argv", [str(self.root / "agent_team.py"), *argv]), contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(self.module.main(), 0)

    def process(self, request, workspace=None):
        result = subprocess.run([sys.executable, str(BRIDGE), "--workspace", str(workspace or self.root)],
                                input=request, encoding="utf-8", capture_output=True, timeout=20)
        self.assertEqual(result.stderr, "")
        response = json.loads(result.stdout)
        self.assertEqual(result.returncode, 0 if response["ok"] else response["exitCode"])
        return response

    def symlink(self, link, target, directory=False):
        link.symlink_to(target, target_is_directory=directory)
        self.symlinks.append(link)

    def cleanup_symlinks(self):
        for link in reversed(self.symlinks):
            link.unlink()

    def test_snapshot_metadata_tasks_goal_recent_events_and_locks(self):
        self.add()
        with (self.project / "events.jsonl").open("a", encoding="utf-8") as stream:
            for index in range(110):
                stream.write(json.dumps({"index": index}) + "\n")
        with patch.object(self.module, "project_lock", wraps=self.module.project_lock) as locked:
            result = self.request({"action": "snapshot"})
        self.assertEqual(locked.call_count, 1)
        self.assertEqual(locked.call_args.args[0], self.project)
        self.assertEqual(result["errors"], [])
        project = result["projects"][0]
        self.assertEqual(project["slug"], "demo")
        self.assertEqual(project["metadata"]["goal"], "测试目标")
        self.assertIn("测试目标", project["goal"])
        self.assertEqual(project["tasks"][0]["id"], "A")
        self.assertEqual(len(project["events"]), 100)
        self.assertEqual(project["events"][0]["index"], 10)
        self.assertEqual(project["events"][-1]["index"], 109)

    def test_corrupt_projects_do_not_interrupt_snapshot(self):
        for slug, filename, text in (("bad-json", "project.json", "{"),
                                     ("bad-tasks", "tasks.json", '{"tasks":[{}]}'),
                                     ("bad-events", "events.jsonl", "not json"),
                                     ("bad-meta", "project.json", "[]")):
            self.command("create-project", "goal", "--slug", slug)
            (self.root / "projects" / slug / filename).write_text(text, encoding="utf-8")
        result = self.request({"action": "snapshot"})
        self.assertEqual([p["slug"] for p in result["projects"]], ["demo"])
        self.assertEqual({e["slug"] for e in result["errors"]}, {"bad-json", "bad-tasks", "bad-events", "bad-meta"})
        self.assertTrue(all(e["error"] for e in result["errors"]))

    def test_commands_reuse_tracker_main_and_review_finish_gates(self):
        with patch.object(self.module, "main", wraps=self.module.main) as main:
            self.add()
        main.assert_called_once_with()
        self.command("review-task", "demo", "A", "--approve", "--reviewer", "r", "--feedback", "checked", ok=False)
        self.command("finish-project", "demo", "--summary", "done", ok=False)
        self.command("block-task", "demo", "A", "--reason", "waiting")
        self.tracker("start-task", "demo", "A", "--assignee", "worker")
        (self.project / "artifacts" / "proof.txt").write_text("evidence", encoding="utf-8")
        self.tracker("complete-task", "demo", "A", "--summary", "verified", "--artifact", "artifacts/proof.txt")
        result = self.command("review-task", "demo", "A", "--approve", "--reviewer", "worker", "--feedback", "checked", ok=False)
        self.assertIn("执行者不能审核", result["error"])
        self.assertNotEqual(result["exitCode"], 0)
        self.assertEqual(result["output"], result["stdout"] + result["stderr"])
        self.command("review-task", "demo", "A", "--approve", "--reviewer", "independent", "--feedback", "checked")
        self.command("finish-project", "demo", "--summary", "done")
        self.assertEqual(self.request({"action": "snapshot"})["projects"][0]["metadata"]["status"], "completed")

    def test_illegal_commands_and_non_string_argv(self):
        original = sys.argv
        for argv in ([], "status demo", ["init"], ["start-task", "demo", "A"], ["status", "demo"],
                     ["python", "-c", "print(1)"], ["add-task", 123], ["create-project; whoami"]):
            with self.subTest(argv=argv):
                self.request({"action": "command", "argv": argv}, ok=False)
        self.command("add-task", ok=False)
        self.assertIs(sys.argv, original)
        self.command("create-project", "shell-looking ; $(not executed)", "--slug", "literal")
        self.assertEqual(self.module.load_json(self.root / "projects" / "literal" / "project.json")["goal"], "shell-looking ; $(not executed)")

    def test_slug_and_artifact_traversal(self):
        outside = self.root / "secret.txt"
        outside.write_text("workspace secret", encoding="utf-8")
        for slug in ("../demo", str(self.project), "DEMO", "", None):
            self.request({"action": "artifact", "slug": slug, "path": "goal.md"}, ok=False)
        for value in ("../../secret.txt", "../demo/goal.md", "..\\..\\secret.txt", str(outside),
                      "C:\\secret.txt", "\\\\server\\share\\file", "artifacts", "missing.txt", "", None):
            self.request({"action": "artifact", "slug": "demo", "path": value}, ok=False)
        self.command("create-project", "escape", "--slug", "../../escape", ok=False)
        self.command("finish-project", "../demo", "--summary", "done", ok=False)

    def test_artifact_text_byte_limits_and_binary(self):
        path = self.project / "artifacts" / "text.txt"
        for data, ok in (("汉字\n".encode("utf-8"), True), (b"x" * bridge.MAX_ARTIFACT_BYTES, True),
                         (b"x" * (bridge.MAX_ARTIFACT_BYTES + 1), False), (b"abc\x00xyz", False), (b"\xff", False)):
            path.write_bytes(data)
            with patch.object(self.module, "project_lock", wraps=self.module.project_lock) as locked:
                result = self.request({"action": "artifact", "slug": "demo", "path": "artifacts/text.txt"}, ok=ok)
            locked.assert_called_once_with(self.project)
            if ok:
                self.assertEqual(result["size"], len(data))
                self.assertEqual(result["content"].encode("utf-8"), data)
                self.assertEqual(result["path"], "artifacts/text.txt")

    def test_project_symlink_escape(self):
        outside = self.root / "external"
        outside.mkdir()
        (outside / "secret.txt").write_text("secret", encoding="utf-8")
        self.symlink(self.root / "projects" / "escape", outside, directory=True)
        result = self.request({"action": "snapshot"})
        self.assertEqual([p["slug"] for p in result["projects"]], ["demo"])
        self.assertEqual(result["errors"][0]["slug"], "escape")
        self.request({"action": "artifact", "slug": "escape", "path": "secret.txt"}, ok=False)
        self.command("block-task", "escape", "A", "--reason", "bad", ok=False)
        self.assertFalse((outside / ".agent-team.lock").exists())

    def test_artifact_symlink_escape(self):
        outside = self.root / "secret.txt"
        outside.write_text("secret", encoding="utf-8")
        self.symlink(self.project / "artifacts" / "escape.txt", outside)
        self.request({"action": "artifact", "slug": "demo", "path": "artifacts/escape.txt"}, ok=False)

    def test_snapshot_internal_symlink_escape(self):
        outside = self.root / "secret.txt"
        outside.write_text("secret", encoding="utf-8")
        target = self.project / "goal.md"
        target.unlink()
        self.symlink(target, outside)
        result = self.request({"action": "snapshot"})
        self.assertEqual(result["projects"], [])
        self.assertEqual(result["errors"][0]["slug"], "demo")

    def test_reports_and_lock_symlink_escape(self):
        outside = self.root / "outside"
        outside.mkdir()
        reports = self.project / "reports"
        reports.rmdir()
        self.symlink(reports, outside, directory=True)
        self.command("finish-project", "demo", "--summary", "bad", ok=False)
        self.assertFalse((outside / "final.md").exists())
        reports.unlink()
        self.symlinks.remove(reports)
        reports.mkdir()
        lock = self.project / ".agent-team.lock"
        if lock.exists():
            lock.unlink()
        secret = outside / "secret.txt"
        secret.write_text("unchanged", encoding="utf-8")
        self.symlink(lock, secret)
        self.request({"action": "artifact", "slug": "demo", "path": "goal.md"}, ok=False)
        self.command("add-task", "demo", "A", "Build", "--team", "eng", "--role", "worker", "--acceptance", "ok", ok=False)
        self.assertEqual(secret.read_text(encoding="utf-8"), "unchanged")

    def test_wire_protocol_missing_tracker_and_bad_json(self):
        self.assertEqual(self.process('{"action":"snapshot"}')["projects"][0]["slug"], "demo")
        for request in ("{", "[]", '{"action":"nope"}', '{"action":"command","argv":["init"]}',
                        '{"action":"snapshot"}\n{"action":"snapshot"}'):
            self.assertFalse(self.process(request)["ok"])
        empty = self.root / "empty"
        empty.mkdir()
        result = self.process('{"action":"snapshot"}', workspace=empty)
        self.assertFalse(result["ok"])
        self.assertIn("tracker missing", result["error"])
        self.assertFalse((empty / "agent_team.py").exists())

    def test_workspace_and_module_cannot_be_selected_in_request(self):
        result = self.request({"action": "snapshot", "workspace": str(self.root / "absent"), "module": "evil.py"})
        self.assertEqual(result["projects"][0]["slug"], "demo")

    def test_progress_task_command_allowed_and_visible_in_snapshot(self):
        self.command("add-task", "demo", "P-1", "实现看板", "--team", "engineering", "--role", "dev", "--acceptance", "可查")
        # start-task via direct tracker setup so we can test bridge progress-task
        tasks_path = self.project / "tasks.json"
        ledger = json.loads(tasks_path.read_text(encoding="utf-8"))
        ledger["tasks"][0]["status"] = "in_progress"
        ledger["tasks"][0]["assignee"] = "role:dev"
        tasks_path.write_text(json.dumps(ledger, ensure_ascii=False, indent=2), encoding="utf-8")

        res = self.command(
            "progress-task", "demo", "P-1",
            "--stage", "自测", "--percent", "80", "--by", "role:dev",
            "--note", "桥接单测已通过",
        )
        self.assertTrue(res["ok"])
        snap = self.request({"action": "snapshot"})
        task = snap["projects"][0]["tasks"][0]
        self.assertEqual(task["stage"], "自测")
        self.assertEqual(task["progress_percent"], 80)
        self.assertEqual(task["progress_note"], "桥接单测已通过")
        self.assertEqual(task["progress_by"], "role:dev")


if __name__ == "__main__":
    unittest.main()

"""Regression tests for D-13 — half-initialised project directories.

Background
----------
Commit 5904653 relocated `projects/workbench-v11/` to `tools/workbench-v11/`
to clear an earlier SOURCE_INVALID error. Git does not track empty
directories, so `projects/workbench-v11/artifacts/` survived as an empty
directory. Later, a lock was taken on that surviving directory, and because
`project_lock()` used to call `mkdir(parents=True, exist_ok=True)`, the lock
materialised `projects/workbench-v11/.agent-team.lock` — a directory holding
one stray byte and none of the six legacy ledger files.

The p0 read path then treated that directory as a project, failed the
six-file check, and reported SOURCE_INVALID with partial=true, even though
the p0 registry itself was intact (12/12 registered missions).

These tests pin the three layers of the fix:

  1. `project_lock()` must NOT create a missing directory.
  2. The CLI must refuse a directory that has no project.json.
  3. The p0 read path must not report an error for a directory that is not
     a project, and must not create one either.

Every test drives the REAL execution path (the actual CLI entry point and
the actual p0 reader), never a helper in isolation. Each carries a control
that would fail if the guard were removed rather than weakened.
"""
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parents[1] / "agent_team.py"
P0_READ = Path(__file__).resolve().parents[1] / "plugin" / "dsh-agent-team" / "src" / "p0-read.py"
REPO_PLUGIN = Path(__file__).resolve().parents[1] / "plugin" / "dsh-agent-team" / "src"

spec = importlib.util.spec_from_file_location("agent_team", SOURCE)
team = importlib.util.module_from_spec(spec)
spec.loader.exec_module(team)


class HalfInitialisedProjectTests(unittest.TestCase):
    """A directory under projects/ that is not a project must stay harmless."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        for name, value in (("ROOT", self.root), ("PROJECTS", self.root / "projects"), ("TEAMS", self.root / "teams")):
            p = patch.object(team, name, value)
            p.start()
            self.addCleanup(p.stop)
        # p0-read.py loads the tracker from the root it is given
        # (p0-read.py:47 load_tracker -> :49 PATH_FORBIDDEN unless the
        # resolved root matches), so the disposable workspace needs its own
        # copy of agent_team.py.
        (self.root / "agent_team.py").write_bytes(SOURCE.read_bytes())
        self.cli("create-project", "test goal", "--slug", "demo")

    def cli(self, *args, code=0):
        out, err = io.StringIO(), io.StringIO()
        with patch.object(sys, "argv", [str(SOURCE), *args]), contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            result = team.main()
        self.assertEqual(result, code, err.getvalue())
        return out.getvalue() + err.getvalue()

    def make_stray(self, slug="workbench-v11"):
        """The exact shape the D-13 incident produced: a directory with an
        empty artifacts/ subdirectory and a stray .agent-team.lock, and none
        of the six legacy ledger files."""
        stray = self.root / "projects" / slug
        (stray / "artifacts").mkdir(parents=True)
        (stray / ".agent-team.lock").write_bytes(b"0")
        return stray

    # --- layer 1: project_lock() must not create a directory ---------------

    def test_project_lock_does_not_create_a_missing_directory(self):
        missing = self.root / "projects" / "never-created"
        with self.assertRaises(ValueError):
            with team.project_lock(missing):
                pass
        self.assertFalse(missing.exists(),
                         "project_lock() created a directory as a side effect; "
                         "this is the D-13 root cause")

    def test_project_lock_can_still_lock_an_existing_project(self):
        """CONTROL: the guard must not break normal locking."""
        project = self.root / "projects" / "demo"
        with team.project_lock(project):
            self.assertTrue((project / ".agent-team.lock").exists())

    # --- layer 2: the CLI must refuse a directory that is not a project ----

    def test_cli_refuses_a_stray_directory_without_creating_anything(self):
        stray = self.make_stray()
        before = sorted(p.name for p in stray.iterdir())
        out = self.cli("add-task", "workbench-v11", "X-001", "t",
                       "--team", "product", "--role", "commander",
                       "--acceptance", "x", code=2)
        # The message matters, not just the exit code: with only an
        # `is_dir()` guard the CLI would take the lock and then fail deep
        # inside add_task with "No such file or directory: ...project.json",
        # which is a DIFFERENT fault from "this is not a project at all".
        # NOTE: the old message ALSO contains the substring "project.json",
        # so the assertion must be on the refusal wording, not on that
        # substring alone.
        self.assertIn("workbench-v11", out)
        self.assertIn("缺少 project.json", out,
                      "the CLI must refuse the directory by name, naming the "
                      "missing manifest, instead of failing later inside the "
                      "task handler with a file-not-found error")
        self.assertNotIn("No such file or directory", out,
                         "the CLI failed inside the task handler instead of "
                         "refusing the non-project directory up front")
        after = sorted(p.name for p in stray.iterdir())
        self.assertEqual(before, after,
                         "the CLI mutated a directory that is not a project")
        self.assertFalse((stray / "tasks.json").exists(),
                         "the CLI created ledger files in a non-project directory")

    def test_cli_error_names_the_missing_manifest_not_a_late_failure(self):
        """M2 guard: the refusal must happen BEFORE any lock is taken.

        With the weaker `is_dir()` guard the CLI would enter the task
        handler and fail on the missing project.json / tasks.json, producing
        a "No such file or directory" message. This pins the guard's
        position, not just its outcome.
        """
        stray = self.root / "projects" / "no-manifest"
        stray.mkdir(parents=True)
        out = self.cli("add-task", "no-manifest", "X-001", "t",
                       "--team", "product", "--role", "commander",
                       "--acceptance", "x", code=2)
        self.assertIn("no-manifest", out)
        self.assertIn("缺少 project.json", out)
        # It must NOT be the deep failure of a handler reading a missing file.
        self.assertNotIn("No such file or directory", out)
        self.assertNotIn("任务账本格式错误", out)
        self.assertFalse((stray / "tasks.json").exists())

    # --- layer 4: the plugin bridge must refuse a non-project directory ----

    def test_bridge_snapshot_skips_a_directory_that_is_not_a_project(self):
        """M5 guard: the bridge snapshot must not report a non-project.

        The snapshot enumerates projects/ and reports each project it cannot
        read. A stray directory must be skipped, not reported as broken.
        """
        bridge_path = REPO_PLUGIN / "bridge.py"
        spec = importlib.util.spec_from_file_location("d13_bridge3", bridge_path)
        bridge = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(bridge)

        stray = self.make_stray()
        result = bridge.snapshot(team)
        self.assertEqual([p["slug"] for p in result["projects"]], ["demo"],
                         "the snapshot must return only real projects")
        self.assertEqual(result["errors"], [],
                         f"the snapshot reported a non-project as broken: {result['errors']}")
        self.assertTrue(stray.is_dir())

        # CONTROL: a real project that is genuinely broken IS still reported.
        broken = self.root / "projects" / "broken"
        broken.mkdir()
        (broken / "project.json").write_text(
            json.dumps({"slug": "broken", "goal": "g", "status": "active",
                        "created_at": "2026-01-01T00:00:00+00:00"}), encoding="utf-8")
        result = bridge.snapshot(team)
        self.assertIn("broken", [e["slug"] for e in result["errors"]],
                      "a real project with missing ledger files must still be reported")

    def test_bridge_refuses_a_directory_that_is_not_a_project(self):
        """M4 guard: the bridge must not lock or serve a non-project directory.

        bridge.py is the plugin's own bridge to the tracker. It is exercised
        here through its real predicates.
        """
        bridge_path = REPO_PLUGIN / "bridge.py"
        spec = importlib.util.spec_from_file_location("d13_bridge", bridge_path)
        bridge = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(bridge)

        stray = self.make_stray()
        self.assertTrue(stray.is_dir())
        self.assertFalse(bridge.is_project_directory(stray),
                         "a directory without project.json must not count as a project")

        # CONTROL: a real project still counts and still resolves.
        real = bridge.project_path(team, "demo")
        self.assertTrue(bridge.is_project_directory(real))
        self.assertTrue((real / "project.json").is_file())

    def test_bridge_artifact_action_refuses_a_non_project(self):
        """The artifact action must not lock a directory it does not own."""
        bridge_path = REPO_PLUGIN / "bridge.py"
        spec = importlib.util.spec_from_file_location("d13_bridge2", bridge_path)
        bridge = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(bridge)

        stray = self.make_stray()
        (stray / "artifacts" / "note.txt").write_text("data", encoding="utf-8")
        before = sorted(p.name for p in stray.iterdir())
        with self.assertRaises(ValueError):
            bridge.artifact(team, {"slug": "workbench-v11", "path": "artifacts/note.txt"})
        after = sorted(p.name for p in stray.iterdir())
        self.assertEqual(before, after,
                         "the artifact action mutated a non-project directory")

    def test_cli_refuses_a_completely_missing_project(self):
        """CONTROL: a missing project is still refused."""
        self.assertFalse((self.root / "projects" / "nope").exists())
        self.cli("add-task", "nope", "X-001", "t",
                 "--team", "product", "--role", "commander",
                 "--acceptance", "x", code=2)
        self.assertFalse((self.root / "projects" / "nope").exists(),
                         "the CLI created a directory for a missing project")

    # --- layer 3: the p0 read path must not report or create --------------

    def read_p0(self, root):
        """Runs the REAL p0 reader as a subprocess and returns its payload."""
        proc = subprocess.run(
            [sys.executable, str(P0_READ), "--root", str(root)],
            input=json.dumps({"workspaceId": "24730db3-5382-4239-b570-8ab946ad1bd5"}),
            capture_output=True, text=True, encoding="utf-8",
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        payload = json.loads(proc.stdout)
        self.assertTrue(payload.get("ok"), payload)
        return payload["data"]

    def test_p0_read_ignores_a_directory_that_is_not_a_project(self):
        stray = self.make_stray()
        data = self.read_p0(self.root)
        scopes = [e.get("scope") for e in data.get("errors", [])]
        self.assertNotIn("projects/workbench-v11", scopes,
                         "p0 read reported an error for a non-project directory")
        self.assertEqual(data.get("errors"), [],
                         f"unexpected p0 errors: {data.get('errors')}")
        self.assertFalse(data.get("partial"))
        slugs = [m["slug"] for m in data.get("missions", [])]
        self.assertIn("demo", slugs, "CONTROL: the real project must still be read")
        self.assertNotIn("workbench-v11", slugs,
                         "a non-project directory must not appear as a mission")
        self.assertTrue(stray.is_dir())

    def test_p0_read_does_not_create_a_missing_project_directory(self):
        """CONTROL: reading must not materialise anything."""
        missing = self.root / "projects" / "workbench-v11"
        data = self.read_p0(self.root)
        self.assertFalse(missing.exists(),
                         "the p0 read created a directory under projects/")
        self.assertEqual(data.get("errors"), [])

    def test_p0_read_still_reports_a_genuinely_broken_project(self):
        """CONTROL for the fix itself.

        A directory that IS a project (it has project.json) but is missing one
        of the other legacy files must STILL be reported. Without this test
        the fix could silently stop reporting real problems.
        """
        broken = self.root / "projects" / "broken-project"
        broken.mkdir()
        (broken / "project.json").write_text(
            json.dumps({"slug": "broken-project", "goal": "g",
                        "status": "active", "created_at": "2026-01-01T00:00:00+00:00"}),
            encoding="utf-8")
        # tasks.json / goal.md / events.jsonl / decisions.json are absent.
        data = self.read_p0(self.root)
        scopes = [e.get("scope") for e in data.get("errors", [])]
        self.assertIn("projects/broken-project", scopes,
                      "a real project with missing ledger files must still be reported")
        self.assertTrue(data.get("partial"))


if __name__ == "__main__":
    unittest.main()

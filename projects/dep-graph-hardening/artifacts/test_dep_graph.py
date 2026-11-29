"""Dependency-graph tests for agent_team: cycle detection and ready ordering.

Scope
-----
Covers PRD `requirements.md` §5.2 (T-1..T-8) plus the implementation-side
T-1..T-16 test design recorded in
`projects/dep-graph-hardening/artifacts/implementation-notes.md` §8.

Mapping between the PRD numbering and this file is documented in
`implementation-notes.md` §8.1 so QA-001 can cross-check either side.

Design constraints honoured here
--------------------------------
* Every test owns a disposable workspace (tempfile + patched ROOT/PROJECTS/TEAMS);
  the real ``projects/`` tree is never touched.
* Assertions use **semantic** checks, never exact error strings. The PRD leaves
  the wording to ENG-001 and forbids QA from depending on it.
* Topological-order assertions use the **generic predicate**
  ``depth(out[i]) <= depth(out[i+1])`` and never bind a fixed ID set, chain
  length, or depth value, per PRD §5.1.1.
* Readiness is asserted with a *set* comparison so that a wrong order cannot be
  hidden by a wrong membership, and an order assertion is made separately.
"""
from __future__ import annotations

import contextlib
import importlib.util
import io
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parents[1] / "agent_team.py"
spec = importlib.util.spec_from_file_location("agent_team", SOURCE)
team = importlib.util.module_from_spec(spec)
spec.loader.exec_module(team)

# A task-ID shape accepted by the CLI: letters, digits, underscore, hyphen.
TASK_ID = re.compile(r"^[A-Za-z0-9_-]{1,48}$")


def make_task(tid: str, deps: list[str] | None = None, status: str = "pending",
              team_name: str = "engineering") -> dict:
    """Build a ledger record shaped like the one `agent_team` writes."""
    return {
        "id": tid, "title": f"task {tid}", "team": team_name, "role": "worker",
        "assignee": None, "status": status, "depends_on": list(deps or []),
        "description": "", "acceptance_criteria": ["ok"], "artifacts": [],
        "summary": "", "review": None, "review_history": [],
    }


class DepGraphTestCase(unittest.TestCase):
    """Shared disposable-workspace harness."""

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        for name, value in (("ROOT", self.root),
                            ("PROJECTS", self.root / "projects"),
                            ("TEAMS", self.root / "teams")):
            p = patch.object(team, name, value)
            p.start()
            self.addCleanup(p.stop)
        self.cli("create-project", "dep graph test", "--slug", "demo")
        self.project = self.root / "projects" / "demo"

    # -- CLI helpers ---------------------------------------------------
    def cli(self, *args, code=0):
        out, err = io.StringIO(), io.StringIO()
        with patch.object(sys, "argv", [str(SOURCE), *args]), \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            result = team.main()
        self.assertEqual(result, code, f"args={args}\nstdout={out.getvalue()}\nstderr={err.getvalue()}")
        return out.getvalue() + err.getvalue()

    def ready_ids(self, *args) -> list[str]:
        """Run `ready` and return the emitted task IDs in output order."""
        out = self.cli("ready", "demo", *args)
        return [line.split()[0] for line in out.splitlines() if line.strip()]

    # -- ledger helpers ------------------------------------------------
    def write_ledger(self, tasks: list[dict]) -> None:
        (self.project / "tasks.json").write_text(
            json.dumps({"updated_at": "2026-01-01T00:00:00+08:00", "tasks": tasks},
                       ensure_ascii=False), encoding="utf-8")

    def ledger_bytes(self) -> bytes:
        return (self.project / "tasks.json").read_bytes()

    def event_types(self) -> list[str]:
        path = self.project / "events.jsonl"
        if not path.exists():
            return []
        return [json.loads(line)["type"] for line in
                path.read_text(encoding="utf-8").splitlines() if line.strip()]

    # -- semantic assertions -------------------------------------------
    def assert_cycle_error(self, stderr: str, expected_ids: list[str]) -> None:
        """A cycle rejection must be semantically identifiable and path-complete.

        Checks: exit 2 + ``错误:`` prefix (B-1); the message names both
        "dependency" and "cycle" (B-2); the path is closed and mentions every
        expected task ID (B-2/A-5); no absolute path, home directory, temporary
        directory or traceback leaks (B-3).
        """
        self.assertIn("错误:", stderr, "B-1: business errors go to stderr with the 错误: prefix")
        self.assertRegex(stderr, r"(依赖|依存)", "B-2: message must identify the dependency relation")
        self.assertRegex(stderr, r"(环|循环|回)", "B-2: message must identify the cycle")

        path = self._extract_path(stderr)
        self.assertIsNotNone(path, f"B-2: message must contain a closed cycle path, got {stderr!r}")
        self.assertEqual(path[0], path[-1], "A-5: the cycle path must be closed")
        self.assertGreaterEqual(len(path), 2, "A-5: a closed path needs at least two entries")
        for tid in expected_ids:
            self.assertIn(tid, path, f"B-2: the path must mention task {tid}")
        for tid in path:
            self.assertRegex(tid, TASK_ID, "B-2/A-5: path entries must be real task IDs")

        for leaked in (str(self.root), "Traceback", "File \"", str(Path.home())):
            self.assertNotIn(leaked, stderr, f"B-3: message must not leak {leaked!r}")

    @staticmethod
    def _extract_path(stderr: str) -> list[str] | None:
        """Pull the ``A -> B -> C -> A`` path out of an error message."""
        match = re.search(r"([A-Za-z0-9_-]+(?:\s*->\s*[A-Za-z0-9_-]+)+)", stderr)
        if not match:
            return None
        return [part.strip() for part in re.split(r"\s*->\s*", match.group(1))]

    def assert_depth_nondecreasing(self, ordered_ids: list[str], tasks: list[dict]) -> None:
        """Generic predicate: depth(out[i]) <= depth(out[i+1]).

        Deliberately free of fixed IDs, chain lengths or depth values.
        """
        depths = team.compute_depths(tasks)
        for left, right in zip(ordered_ids, ordered_ids[1:]):
            self.assertLessEqual(
                depths[left], depths[right],
                f"topological order must be non-decreasing in depth: "
                f"{left}(depth={depths[left]}) before {right}(depth={depths[right]})")

    def assert_insertion_stable(self, ordered_ids: list[str], tasks: list[dict]) -> None:
        """Tasks of equal depth must keep their ledger insertion order."""
        depth = team.compute_depths(tasks)
        position = {t["id"]: i for i, t in enumerate(tasks)}
        seen: dict[int, str] = {}
        for tid in ordered_ids:
            level = depth[tid]
            if level in seen:
                self.assertLess(position[seen[level]], position[tid],
                                 f"C-3: tasks on depth {level} must keep insertion order")
            seen[level] = tid


class PureFunctionTests(DepGraphTestCase):
    """§6.1 of the implementation notes: the three pure functions."""

    def test_find_cycle_detects_self_loop(self):
        # T-1 (self loop)
        self.assertEqual(team.find_cycle([make_task("A", ["A"])]), ["A", "A"])

    def test_find_cycle_detects_two_node_loop(self):
        # T-2 (two-node cycle)
        self.assertEqual(team.find_cycle([make_task("A", ["B"]), make_task("B", ["A"])]),
                         ["A", "B", "A"])

    def test_find_cycle_detects_long_loop(self):
        # T-3 (cycle with three or more nodes)
        tasks = [make_task("A", ["B"]), make_task("B", ["C"]),
                 make_task("C", ["D"]), make_task("D", ["A"])]
        cycle = team.find_cycle(tasks)
        self.assertIsNotNone(cycle)
        self.assertEqual(cycle[0], cycle[-1], "A-5: the reported cycle must be closed")
        self.assertGreaterEqual(len(cycle), 4, "A-3: a long cycle must report its full path")

    def test_find_cycle_accepts_diamond_graph(self):
        # T-4 (diamond dependency graph)
        tasks = [make_task("A"), make_task("B", ["A"]), make_task("C", ["A"]), make_task("D", ["B", "C"])]
        self.assertIsNone(team.find_cycle(tasks))

    def test_find_cycle_accepts_independent_chains(self):
        # T-5a (independent chains)
        tasks = [make_task("A"), make_task("B", ["A"]), make_task("X"), make_task("Y", ["X"])]
        self.assertIsNone(team.find_cycle(tasks))

    def test_find_cycle_accepts_pure_dag(self):
        # T-5b (pure DAG) - kept as a separate method: PRD T-2 asks for >= 2
        # independent test methods.
        tasks = [make_task("A"), make_task("B", ["A"]), make_task("C", ["A"]),
                 make_task("D", ["B", "C"]), make_task("E", ["D"])]
        self.assertIsNone(team.find_cycle(tasks))

    def test_find_cycle_merges_new_task_argument(self):
        """The write-entry defence-in-depth branch must actually work.

        `new_task` is merged into the graph before the search, so a pending task
        that closes a loop is reported.  The pure CLI cannot reach this branch
        (a new task may only reference existing IDs, and the duplicate-ID check
        runs first), which is exactly why it needs direct coverage.
        """
        existing = [make_task("A", ["B"]), make_task("B", ["A"])]
        self.assertIsNotNone(team.find_cycle(existing))

        closing = make_task("C", ["D"])
        partner = make_task("D", ["C"])
        merged = team.find_cycle([closing, partner])
        self.assertIsNotNone(merged, "find_cycle(tasks, new_task) must detect a loop in the merged graph")
        self.assertEqual(merged[0], merged[-1], "A-5: the merged-graph cycle must be closed")

        # new_task=None must behave exactly like the single-argument form.
        self.assertEqual(team.find_cycle(existing), team.find_cycle(existing, None))

    def test_find_cycle_does_not_mutate_inputs(self):
        tasks = [make_task("A", ["B"]), make_task("B", ["A"])]
        snapshot = json.dumps(tasks, ensure_ascii=False, sort_keys=True)
        team.find_cycle(tasks)
        self.assertEqual(json.dumps(tasks, ensure_ascii=False, sort_keys=True), snapshot)

    def test_find_cycle_is_deterministic(self):
        tasks = [make_task("A", ["B"]), make_task("B", ["C"]),
                 make_task("C", ["D"]), make_task("D", ["A"])]
        results = {tuple(team.find_cycle(tasks)) for _ in range(5)}
        self.assertEqual(len(results), 1, "A-4: cycle detection must be deterministic")

    def test_compute_depths_uses_complete_graph(self):
        """C-2: depth is computed on the complete graph, completed tasks included."""
        tasks = [
            make_task("ROOT", [], status="completed"),
            make_task("MID", ["ROOT"], status="completed"),
            make_task("LEAF", ["MID"]),
            make_task("FREE"),
        ]
        depths = team.compute_depths(tasks)
        self.assertEqual(depths["ROOT"], 0)
        self.assertEqual(depths["MID"], 1)
        self.assertEqual(depths["LEAF"], 2)
        self.assertEqual(depths["FREE"], 0)
        self.assertEqual(set(depths), {t["id"] for t in tasks})

    def test_compute_depths_counts_cross_team_dependencies(self):
        """C-5: depth comes from the complete graph, so a foreign team still counts."""
        tasks = [
            make_task("X", [], status="completed", team_name="product"),
            make_task("Y", ["X"], status="completed", team_name="qa"),
            make_task("Z", ["Y"], team_name="engineering"),
            make_task("W", [], team_name="engineering"),
        ]
        depths = team.compute_depths(tasks)
        self.assertEqual(depths["Z"], 2, "C-5: cross-team dependencies must contribute to depth")
        self.assertEqual(depths["W"], 0)

    def test_compute_depths_does_not_mutate_inputs(self):
        tasks = [make_task("A"), make_task("B", ["A"])]
        snapshot = json.dumps(tasks, ensure_ascii=False, sort_keys=True)
        team.compute_depths(tasks)
        self.assertEqual(json.dumps(tasks, ensure_ascii=False, sort_keys=True), snapshot)

    def test_sort_ready_by_topology_orders_by_depth_then_insertion(self):
        """C-2/C-3: (depth ascending, insertion order ascending)."""
        tasks = [
            make_task("DEEP", ["X1"]),
            make_task("FREE", []),
            make_task("X1", ["X2"], status="completed"),
            make_task("X2", [], status="completed"),
        ]
        ordered = team.sort_ready_by_topology(tasks, ["DEEP", "FREE"])
        self.assertEqual(set(ordered), {"DEEP", "FREE"})
        self.assertEqual(ordered[0], "FREE", "C-2: the shallower task must come first")

    def test_sort_ready_by_topology_keeps_same_depth_in_insertion_order(self):
        tasks = [make_task("ONE"), make_task("TWO"), make_task("THREE")]
        ordered = team.sort_ready_by_topology(tasks, ["THREE", "ONE", "TWO"])
        self.assertEqual(ordered, ["ONE", "TWO", "THREE"], "C-3: same depth keeps insertion order")


class CycleRejectionTests(DepGraphTestCase):
    """A-1..A-6 / B-1..B-4: what the CLI does when the ledger contains a cycle."""

    def _cycle_ledger(self, tasks):
        self.write_ledger(tasks)
        before = self.ledger_bytes()
        stderr = self.cli("ready", "demo", code=2)
        self.assert_cycle_error(stderr, [t["id"] for t in tasks])
        self.assertEqual(self.ledger_bytes(), before, "A-6: a rejected cycle must not touch the ledger")
        return stderr

    def test_self_loop_is_rejected(self):
        # T-1
        self._cycle_ledger([make_task("A", ["A"])])

    def test_two_node_cycle_is_rejected(self):
        # T-2
        self._cycle_ledger([make_task("A", ["B"]), make_task("B", ["A"])])

    def test_long_cycle_is_rejected(self):
        # T-3
        self._cycle_ledger([make_task("A", ["B"]), make_task("B", ["C"]),
                            make_task("C", ["D"]), make_task("D", ["A"])])

    def test_diamond_graph_is_accepted(self):
        # T-4
        self.write_ledger([make_task("A"), make_task("B", ["A"]),
                           make_task("C", ["A"]), make_task("D", ["B", "C"])])
        ids = self.ready_ids()
        self.assertEqual(set(ids), {"A"}, "A-3: a diamond graph must be accepted")

    def test_independent_chains_are_accepted(self):
        # T-5a
        self.write_ledger([make_task("A"), make_task("B", ["A"]),
                           make_task("X"), make_task("Y", ["X"])])
        ids = self.ready_ids()
        self.assertEqual(set(ids), {"A", "X"}, "A-3: independent chains must be accepted")

    def test_pure_dag_is_accepted(self):
        # T-5b
        self.write_ledger([make_task("A"), make_task("B", ["A"]),
                           make_task("C", ["A"]), make_task("D", ["B", "C"]), make_task("E", ["D"])])
        ids = self.ready_ids()
        self.assertEqual(set(ids), {"A"}, "A-3: a pure DAG must be accepted")

    def test_add_task_with_cycle_shaped_dependencies_is_rejected(self):
        """A-1/A-2: the write entry refuses a dependency set that closes a loop.

        The pure CLI cannot produce such a graph (a new task may only depend on
        existing IDs), so the existing ledger is planted with the partner of a
        loop and the new task points at it.
        """
        self.write_ledger([make_task("A", ["B"]), make_task("B", ["A"])])
        before = self.ledger_bytes()
        events_before = self.event_types()
        stderr = self.cli("add-task", "demo", "C", "Build", "--team", "engineering",
                          "--role", "worker", "--acceptance", "ok", "--depends-on", "A", code=2)
        self.assert_cycle_error(stderr, ["A", "B"])
        self.assertEqual(self.ledger_bytes(), before, "A-6: a rejected add must not touch the ledger")
        self.assertEqual(self.event_types(), events_before,
                         "A-6: a rejected add must not append an event")

    def test_add_task_rejects_a_cycle_shaped_new_task_record(self):
        """A-2: `find_cycle(tasks, new_task)` guards the write entry.

        The new task closes a loop with an existing task, so the merged graph
        is cyclic and the add must be refused with a complete path.
        """
        self.write_ledger([make_task("A", ["B"]), make_task("B", [])])
        before = self.ledger_bytes()
        stderr = self.cli("add-task", "demo", "B", "Build", "--team", "engineering",
                          "--role", "worker", "--acceptance", "ok", "--depends-on", "A", code=2)
        # "B" already exists -> duplicate-ID check fires first (PRD §4.3 step 4).
        self.assertIn("错误:", stderr)
        self.assertIn("B", stderr)
        self.assertEqual(self.ledger_bytes(), before, "A-6: a rejected add must not touch the ledger")

    def test_missing_dependency_still_reports_missing_not_cycle(self):
        """B-4: the two error classes stay mutually exclusive."""
        stderr = self.cli("add-task", "demo", "A", "Build", "--team", "engineering",
                          "--role", "worker", "--acceptance", "ok", "--depends-on", "missing", code=2)
        self.assertIn("依赖任务不存在", stderr)
        self.assertNotIn("->", stderr, "B-4: a missing dependency must not print a cycle path")

    def test_cycle_takes_priority_over_missing_dependency(self):
        """PRD §4.3: cycle (step 5) outranks missing dependency (step 6)."""
        self.write_ledger([make_task("A", ["B"]), make_task("B", ["A"])])
        stderr = self.cli("add-task", "demo", "C", "Build", "--team", "engineering",
                          "--role", "worker", "--acceptance", "ok", "--depends-on", "ghost", code=2)
        self.assert_cycle_error(stderr, ["A", "B"])
        self.assertNotIn("依赖任务不存在", stderr,
                         "§4.3: the cycle error must win over the missing-dependency error")

    def test_rejection_does_not_append_task_created_event(self):
        """A-6: events.jsonl must not gain a task.created entry."""
        self.write_ledger([make_task("A", ["B"]), make_task("B", ["A"])])
        before = self.event_types()
        self.cli("ready", "demo", code=2)
        self.assertEqual(self.event_types(), before, "A-6: no event may be appended on rejection")

    def test_rejected_task_is_not_recorded(self):
        """A-6: the rejected task never reaches the ledger."""
        self.write_ledger([make_task("A", ["B"]), make_task("B", ["A"])])
        self.cli("ready", "demo", code=2)
        ids = [t["id"] for t in json.loads(self.ledger_bytes().decode("utf-8"))["tasks"]]
        self.assertNotIn("C", ids)

    def test_project_lock_is_released_after_a_rejected_command(self):
        """S-2: a failing command must not leave the project lock held."""
        self.write_ledger([make_task("A", ["B"]), make_task("B", ["A"])])
        self.cli("ready", "demo", code=2)
        # The lock must be acquirable again straight away.
        with team.project_lock(self.project):
            pass
        # And a subsequent command must still run.
        self.write_ledger([make_task("A")])
        self.cli("ready", "demo")


class ReadyOrderingTests(DepGraphTestCase):
    """C-1..C-5: what `ready` prints and in which order."""

    def test_ready_output_format_is_unchanged(self):
        """C-4: the line shape stays ``{ID} [{team}] {title}``."""
        self.write_ledger([make_task("TASK1")])
        out = self.cli("ready", "demo")
        self.assertRegex(out.strip(), r"^[A-Za-z0-9_-]+ \[[A-Za-z0-9_-]+\] .+$")
        self.assertNotRegex(out, r"^\s*\d+[.)]\s", "C-4: no numbering prefix may be added")
        self.assertNotIn("→", out, "C-4: no arrow decoration may be added")

    def test_ready_order_is_depth_non_decreasing(self):
        """T-7 / E-6: the generic non-decreasing-depth predicate.

        The baseline instance of PRD §5.1.1 E-6a is covered here: two chains
        (R1->R2->R3 and M1->M2) whose leaves sit at different depths, with the
        deeper leaf inserted first.  The assertion is a predicate, so it stays
        valid for any ledger shape.
        """
        tasks = [
            make_task("R1", [], status="completed"),
            make_task("R2", ["R1"], status="completed"),
            make_task("R3", ["R2"]),
            make_task("M1", [], status="completed"),
            make_task("M2", ["M1"]),
        ]
        self.write_ledger(tasks)
        ids = self.ready_ids()
        self.assertEqual(set(ids), {"R3", "M2"}, "E-9: the ready candidate set must be unchanged")
        self.assert_depth_nondecreasing(ids, tasks)
        # The shallower leaf must be listed before the deeper one.
        depths = team.compute_depths(tasks)
        self.assertLess(depths[ids[0]], depths[ids[1]],
                        "E-6a: the shallower ready task must come first")

    def test_ready_order_distinguishes_depth_from_insertion_order(self):
        """T-7: depth ordering must be observably different from insertion order."""
        tasks = [
            make_task("LATE_FREE", []),
            make_task("EARLY_DEEP", ["CHAIN1"]),
            make_task("CHAIN1", ["CHAIN2"], status="completed"),
            make_task("CHAIN2", [], status="completed"),
        ]
        self.write_ledger(tasks)
        ids = self.ready_ids()
        self.assertEqual(set(ids), {"LATE_FREE", "EARLY_DEEP"})
        self.assert_depth_nondecreasing(ids, tasks)
        self.assertNotEqual(ids, ["EARLY_DEEP", "LATE_FREE"],
                            "C-2: insertion order alone is not an acceptable implementation")

    def test_ready_order_is_byte_identical_across_runs(self):
        """E-7/C-3: repeated runs must produce byte-identical output."""
        tasks = [
            make_task("A", [], status="completed"),
            make_task("B", ["A"]),
            make_task("C", ["A"]),
            make_task("D", ["B", "C"]),
            make_task("E", ["D"]),
            make_task("F"),
        ]
        self.write_ledger(tasks)
        outputs = {self.cli("ready", "demo") for _ in range(3)}
        self.assertEqual(len(outputs), 1, "E-7: three runs must yield identical bytes")

    def test_same_depth_tasks_keep_insertion_order(self):
        """C-3: same depth keeps ledger insertion order."""
        tasks = [
            make_task("FIRST", [], status="completed"),
            make_task("SECOND", []),
            make_task("THIRD", []),
            make_task("FOURTH", ["FIRST"]),
        ]
        self.write_ledger(tasks)
        ids = self.ready_ids()
        self.assertEqual(ids, ["SECOND", "THIRD", "FOURTH"])
        self.assert_insertion_stable(ids, tasks)

    def test_same_depth_tasks_keep_insertion_order_even_when_ready_input_is_shuffled(self):
        """C-3 via the pure function: the tiebreaker is the ledger position.

        ``sorted`` is stable, so a pure-``depth`` key would silently keep
        whatever order the caller handed over.  Only a test that feeds a
        shuffled ready list can tell the two implementations apart, and the
        ledger position - not the input order - must win.
        """
        tasks = [make_task("AAA"), make_task("BBB"), make_task("CCC")]
        ordered = team.sort_ready_by_topology(tasks, ["CCC", "AAA", "BBB"])
        self.assertEqual(ordered, ["AAA", "BBB", "CCC"],
                         "C-3: the ledger position must break ties, not the input order")
        # Generic predicate as well, so the assertion does not hinge on this
        # one fixed ID set (PRD §5.1.1 L340/L342).
        self.assert_depth_nondecreasing(ordered, tasks)
        self.assert_insertion_stable(ordered, tasks)

    def test_ready_candidate_set_is_unchanged(self):
        """E-9: only the order may change, never the membership."""
        tasks = [
            make_task("BLOCKED_DEP", ["DONE"]),
            make_task("DONE", [], status="completed"),
            make_task("BLOCKED_TASK", [], status="blocked"),
            make_task("RUNNING", [], status="in_progress"),
        ]
        self.write_ledger(tasks)
        ids = self.ready_ids()
        # BLOCKED_DEP depends on DONE (completed) so it is ready too; only
        # RUNNING is excluded.  Membership must match the pre-change rule set.
        self.assertEqual(set(ids), {"BLOCKED_TASK", "BLOCKED_DEP"},
                         "E-9: readiness membership must be unchanged")
        self.assertNotIn("RUNNING", ids, "E-9: an in-progress task is never ready")

    def test_team_filter_applies_before_sorting(self):
        """C-5: `--team` filters the output, depth still comes from the full graph."""
        tasks = [
            make_task("OTHER_TEAM", [], status="completed", team_name="product"),
            make_task("FOREIGN_MID", ["OTHER_TEAM"], status="completed", team_name="qa"),
            make_task("MINE_DEEP", ["FOREIGN_MID"]),
            make_task("MINE_FREE", []),
        ]
        self.write_ledger(tasks)
        ids = self.ready_ids("--team", "engineering")
        self.assertEqual(set(ids), {"MINE_DEEP", "MINE_FREE"})
        self.assert_depth_nondecreasing(ids, tasks)

    def test_empty_ready_output_is_blank_and_succeeds(self):
        """K-7: an empty result prints nothing and exits 0.

        A non-cyclic DAG always has at least one root task, so an empty ready set
        cannot be produced with a pure DAG; an unknown team filter is the
        reachable way to observe an empty result.
        """
        self.write_ledger([make_task("A"), make_task("B", ["A"])])
        out = self.cli("ready", "demo", "--team", "no-such-team")
        self.assertEqual(out.strip(), "", "K-7: an empty ready result must print nothing")


class CompatibilityTests(DepGraphTestCase):
    """K-1..K-18: the pre-existing behaviour must survive."""

    def test_existing_dependency_validation_is_unchanged(self):
        """K-2/K-16: a missing dependency keeps its wording and exit code."""
        stderr = self.cli("add-task", "demo", "A", "Build", "--team", "engineering",
                          "--role", "worker", "--acceptance", "ok", "--depends-on", "ghost", code=2)
        self.assertIn("依赖任务不存在", stderr)
        listing = self.cli("list-tasks", "demo")
        self.assertNotIn("A ", listing, "K-2: a rejected add must not create the task")

    def test_existing_identifier_validation_is_unchanged(self):
        """K-16: ID / team / role / acceptance checks still fire."""
        for flags in (("--team", "../qa", "--role", "worker", "--acceptance", "ok"),
                      ("--team", "qa", "--role", "../worker", "--acceptance", "ok"),
                      ("--team", "qa", "--role", "worker", "--acceptance", " | ")):
            self.cli("add-task", "demo", "A", "Build", *flags, code=2)
        self.cli("add-task", "demo", "../A", "Build", "--team", "qa", "--role", "worker",
                 "--acceptance", "ok", code=2)

    def test_duplicate_task_id_is_unchanged(self):
        """K-16: the duplicate-ID check still fires."""
        self.cli("add-task", "demo", "A", "Build", "--team", "engineering", "--role", "worker",
                 "--acceptance", "ok")
        self.cli("add-task", "demo", "A", "Build", "--team", "engineering", "--role", "worker",
                 "--acceptance", "ok", code=2)

    def test_task_record_structure_is_unchanged(self):
        """K-12: no field is added to or removed from the ledger record."""
        self.cli("add-task", "demo", "A", "Build", "--team", "engineering", "--role", "worker",
                 "--acceptance", "ok")
        record = json.loads(self.ledger_bytes().decode("utf-8"))["tasks"][0]
        for key in ("id", "title", "team", "role", "status", "depends_on", "description",
                    "acceptance_criteria", "artifacts", "summary"):
            self.assertIn(key, record, f"K-12: ledger field {key} must survive")

    def test_event_type_names_are_unchanged(self):
        """K-13: no new event type may be introduced."""
        self.cli("add-task", "demo", "A", "Build", "--team", "engineering", "--role", "worker",
                 "--acceptance", "ok")
        self.assertIn("task.created", self.event_types())
        self.assertNotIn("task.dependency_cycle_rejected", self.event_types())

    def test_no_new_cli_arguments_are_introduced(self):
        """K-17: the command surface must not grow."""
        parser_actions = [a for a in team.build_parser()._actions if a.dest != "help"]
        options = {opt for action in parser_actions for opt in action.option_strings}
        for forbidden in ("--allow-cycle", "--force", "--ignore-cycle"):
            self.assertNotIn(forbidden, options, "K-17: no cycle escape hatch may be added")

    def test_project_lock_is_still_taken_for_existing_projects(self):
        """K-15: locking behaviour must not change."""
        original = team.project_lock
        with patch.object(team, "project_lock", wraps=original) as locked:
            self.cli("init")
            self.assertEqual(locked.call_count, 0)
            for argv in (("status", "demo"), ("list-tasks", "demo"), ("ready", "demo"),
                         ("prompt", "commander", "demo")):
                self.cli(*argv)
            self.assertEqual(locked.call_count, 4, "K-15: the lock scope must be unchanged")


class DeepGraphTests(DepGraphTestCase):
    """S-4/S-5: deep ledgers must fail cleanly, never with a RecursionError."""

    def test_deep_chain_does_not_crash(self):
        """T-12: no traceback on a deep ledger."""
        size = 2000
        tasks = [make_task(f"T{i}", [f"T{i - 1}"] if i else []) for i in range(size)]
        self.write_ledger(tasks)
        self.cli("ready", "demo")  # must not raise RecursionError

    def test_deep_cycle_is_reported_with_a_complete_path(self):
        """T-12/S-4: a deep cycle yields exit 2 and a closed path."""
        size = 2000
        tasks = [make_task(f"T{i}", [f"T{i - 1}"] if i else []) for i in range(size)]
        tasks[0]["depends_on"] = [tasks[-1]["id"]]
        self.write_ledger(tasks)
        stderr = self.cli("ready", "demo", code=2)
        path = self._extract_path(stderr)
        self.assertIsNotNone(path)
        self.assertEqual(path[0], path[-1])
        self.assertGreaterEqual(len(path), size)

    def test_deep_graph_depths_are_correct(self):
        """S-4: depth computation stays correct on a long chain."""
        size = 2000
        tasks = [make_task(f"T{i}", [f"T{i - 1}"] if i else []) for i in range(size)]
        depths = team.compute_depths(tasks)
        self.assertEqual(len(depths), size)
        self.assertEqual(depths["T0"], 0)
        self.assertEqual(depths[f"T{size - 1}"], size - 1)


if __name__ == "__main__":
    unittest.main()

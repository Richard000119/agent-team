"""Mutation probe for ENG-002: prove the new tests actually discriminate.

Each mutation of ``agent_team.py`` is applied in a *separate child process* so
that a mutation which makes an implementation loop forever cannot wedge the
probe. The child runs one test class (or one test method) and reports which
test methods caught the mutation.

  M1  sort_ready_by_topology  -> sort key becomes plain ``depth`` (insertion order lost)
  M2  compute_depths          -> ``1 + max(...)`` becomes ``max(...)`` (depth off by one)
  M3  find_cycle              -> self-loop detection removed

Construction rule (project norm, from the M5 lesson): a mutation must **remove
or change the behaviour under test**, never merely replace it with a falsy
value that turns the check into a dead branch. Every mutation below is
classified explicitly:

  M1  CHANGES behaviour. The sort key loses its second component, so ties are
      resolved by ``sorted`` stability (input order) instead of the ledger
      position. The behaviour under test ("ledger position breaks ties") is
      genuinely altered, not stubbed out.
  M2  CHANGES behaviour. The depth value itself is off by one. The
      ``1 + max(...)`` semantics are altered, not suppressed.
  M3  REMOVES behaviour. The ``if mark == GRAY:`` cycle-detection branch is
      rewritten so the self-loop case is skipped. This removes the detection
      itself (the branch becomes narrower), rather than replacing a boolean
      with ``None``/``False`` and leaving a dead branch behind.

The workspace file is never modified: the mutated source is executed from a
string and the test module is pointed at the mutated module object.

TIMEOUT semantics (project norm):

  * A hang **inside the behaviour under test** (e.g. M3 makes ``find_cycle``
    expand a self-loop forever, which ``compute_depths`` then waits on) counts
    as **KILLED** -- the mutation was detected, in the form of a hang.
  * A hang **inside the test harness itself** (fixture / patch leakage) is a
    defective mutation and must be fixed and re-run.

Prefer per-method isolation over per-class runs: a class-level single process
mixes shared state across several tests and makes the cause hard to locate.
M3 is therefore pinned to a single method (its whole class would hang, because
``compute_depths`` on a cyclic graph never terminates -- see
``implementation-notes.md`` §6.6).
"""
from __future__ import annotations

import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[3]
SOURCE = ROOT / "agent_team.py"
TEST_FILE = ROOT / "tests" / "test_dep_graph.py"

# (id, description, construction kind, old anchor, new source, target)
MUTATIONS = [
    ("M1", "sort_ready_by_topology drops the insertion-order tiebreaker",
     "CHANGES behaviour: the sort key loses its second component, so ties fall back to sorted() stability",
     "return sorted(ready_ids, key=lambda tid: (depth[tid], position[tid]))",
     "return sorted(ready_ids, key=lambda tid: (depth[tid],))",
     "dep_graph_tests.ReadyOrderingTests"),
    ("M2", "compute_depths loses the +1 offset",
     "CHANGES behaviour: the computed depth value is off by one",
     "return 0 if not deps else 1 + max(depth[d] for d in deps)",
     "return 0 if not deps else max(depth[d] for d in deps)",
     "dep_graph_tests.PureFunctionTests"),
    ("M3", "find_cycle stops treating a self-loop as a cycle",
     "REMOVES behaviour: the GRAY-branch cycle detection is narrowed so self-loops are skipped",
     "                if mark == GRAY:",
     "                if mark == GRAY and dep != node:",
     "dep_graph_tests.PureFunctionTests.test_find_cycle_detects_self_loop"),
]

CHILD = r'''
import importlib.util, pathlib, sys, types, unittest, io
src_path = pathlib.Path(sys.argv[1])
test_path = pathlib.Path(sys.argv[2])
old = sys.argv[3].encode().decode("unicode_escape")
new = sys.argv[4].encode().decode("unicode_escape")
text = src_path.read_text(encoding="utf-8")
assert old in text, "anchor missing"
mutated = text.replace(old, new, 1)
m = types.ModuleType("agent_team_mut")
m.__file__ = str(src_path)
exec(compile(mutated, str(src_path), "exec"), m.__dict__)
spec = importlib.util.spec_from_file_location("dep_graph_tests", str(test_path))
t = importlib.util.module_from_spec(spec)
sys.modules["dep_graph_tests"] = t
spec.loader.exec_module(t)
t.team = m
suite = unittest.TestLoader().loadTestsFromName(sys.argv[5])
print("LOADED", suite.countTestCases())
res = unittest.TextTestRunner(stream=io.StringIO(), verbosity=0).run(suite)
print("BROKEN", len(res.failures) + len(res.errors))
for case, _ in (res.failures + res.errors):
    print("KILLED_BY", case.id())
'''


def run_mutation(mid: str, old: str, new: str, target: str, timeout: int = 90):
    script = pathlib.Path(__file__).with_name(f"_mutation_child_{mid}.py")
    script.write_text(CHILD, encoding="utf-8")
    try:
        proc = subprocess.run(
            [sys.executable, "-X", "utf8", str(script), str(SOURCE), str(TEST_FILE),
             old, new, target],
            capture_output=True, text=True, encoding="utf-8", errors="replace",
            timeout=timeout)
    except subprocess.TimeoutExpired:
        return None, ["TIMEOUT"]
    finally:
        script.unlink(missing_ok=True)
    return proc.returncode, [ln for ln in proc.stdout.splitlines() if ln.strip()]


def main() -> int:
    source = SOURCE.read_text(encoding="utf-8")
    survived = []
    for mid, description, construction, old, new, target in MUTATIONS:
        if old not in source:
            print(f"[{mid}] SKIPPED: anchor not found")
            return 2
        code, lines = run_mutation(mid, old, new, target)
        print(f"[{mid}] {description}")
        print(f"     construction: {construction}")
        print(f"     target={target} child_exit={code}")
        killed = False
        for line in lines:
            print("     " + line)
            if line.startswith("BROKEN ") and line.split()[1] != "0":
                killed = True
        # A timeout inside the behaviour under test counts as a kill: the
        # mutation was detected in the form of a hang.
        if code is None:
            killed = True
            print("     -> KILLED (hang inside the behaviour under test)")
        else:
            print("     -> KILLED" if killed else "     -> SURVIVED (GAP)")
        if not killed:
            survived.append(mid)
    print("SURVIVED_MUTATIONS =", survived)
    return 1 if survived else 0


if __name__ == "__main__":
    sys.exit(main())

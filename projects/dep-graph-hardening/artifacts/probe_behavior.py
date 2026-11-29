"""Read-only probe: capture the CURRENT real behavior of agent_team.py around
depends-on parsing, cycle formation, ready filtering and CLI error/exit formats.

This script does not modify the repository or any project ledger. It builds a
throwaway workspace in a temp dir, exactly the way tests/test_agent_team.py does,
and prints the observable strings so the PRD can cite real output instead of guesses.

Run:  python -X utf8 projects/dep-graph-hardening/artifacts/probe_behavior.py
"""
import contextlib
import importlib.util
import io
import json
import pathlib
import sys
import tempfile
from unittest.mock import patch

SOURCE = pathlib.Path(__file__).resolve().parents[3] / "agent_team.py"
spec = importlib.util.spec_from_file_location("agent_team", SOURCE)
team = importlib.util.module_from_spec(spec)
spec.loader.exec_module(team)

tmp = tempfile.TemporaryDirectory()
root = pathlib.Path(tmp.name)
for name, value in (("ROOT", root), ("PROJECTS", root / "projects"), ("TEAMS", root / "teams")):
    patch.object(team, name, value).start()


def cli(*args):
    out, err = io.StringIO(), io.StringIO()
    with patch.object(sys, "argv", [str(SOURCE), *args]), contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = team.main()
    return code, out.getvalue(), err.getvalue()


def show(label, code, out, err):
    print(f"--- {label} | exit={code}")
    if out.strip():
        print(f"    stdout: {out.strip()!r}")
    if err.strip():
        print(f"    stderr: {err.strip()!r}")


cli("create-project", "probe goal", "--slug", "probe")
proj = root / "projects" / "probe"

def add(ident, deps="", team_name="engineering"):
    return cli("add-task", "probe", ident, "Build", "--team", team_name, "--role", "worker",
               "--acceptance", "result verified", "--depends-on", deps)

print("=== A. add-task --depends-on parsing ===")
show("add A (no deps)", *add("A"))
show("add B depends-on A", *add("B", "A"))
show("add C depends-on 'A, B'", *add("C", "A, B"))
show("add D depends-on ' A , , B ' (whitespace/empty tolerated?)", *add("D", " A , , B "))
show("add E depends-on missing", *add("E", "missing"))
ledger = team.load_json(proj / "tasks.json")["tasks"]
print("    ledger deps:", {t["id"]: t["depends_on"] for t in ledger})

print()
print("=== B. cycle formation is NOT rejected today ===")
show("add Z depends-on D", *add("Z", "D"))
# now create a real cycle: A -> B -> C -> A  by adding A2? A already exists.
# Instead make X depend on Z, and Z depends on D... need a back edge.
# The CLI only adds NEW tasks, so a cycle needs: task depends on an existing one.
# Build: P1 <- P2 <- P3, then add P1' that depends on P3 is not a cycle by itself.
# Real cycle: create P (no deps), then Q depends on P, then P cannot be edited...
# => Demonstrate via depends_on manipulation is not possible through CLI.
# So instead test: add-task with --depends-on listing an id that will later depend on it.

print("    NOTE: CLI add-task can only reference EXISTING ids, so a 2+-node cycle")
print("          is reachable only when a task already depends on the new one.")
print("          See scenario C for the reachable case.")

print()
print("=== C. reachable cycle: new task depends on a descendant ===")
# PROD-001 depends on nothing yet. Create chain: PROD-001 -> (later) ENG -> QA
# New task ENG-001 depends on PROD-001 ; new task QA-001 depends on ENG-001.
# Then a new task X that depends on QA-001 is not a cycle.
# Reachability of a cycle: the ledger can contain one if a task's depends_on
# points at a task that (transitively) depends on it. Test by direct ledger edit.
show("add C1", *add("C1"))
show("add C2 depends-on C1", *add("C2", "C1"))
tasks = team.load_json(proj / "tasks.json")["tasks"]
for t in tasks:
    if t["id"] == "C1":
        t["depends_on"] = ["C2"]  # C1 -> C2 -> C1 : cycle
team.save_tasks(proj, tasks)
print("    injected cycle C1 -> C2 -> C1 into ledger")
show("ready probe (cycle present)", *cli("ready", "probe"))
show("start-task C1 (deps not completed)", *cli("start-task", "probe", "C1", "--assignee", "w1"))
show("start-task C2 (deps not completed)", *cli("start-task", "probe", "C2", "--assignee", "w1"))
print("    => ready returns EMPTY for the cyclic pair while they stay pending: DEADLOCK")

print()
print("=== D. ready output format & ordering (today) ===")
show("ready probe --team engineering", *cli("ready", "probe", "--team", "engineering"))
show("ready probe --team qa", *cli("ready", "probe", "--team", "qa"))
show("ready unknown team", *cli("ready", "probe", "--team", "nosuchteam"))

print()
print("=== E. CLI error/exit-code conventions ===")
show("add-task with invalid id", *cli("add-task", "probe", "../X", "Build", "--team", "qa", "--role", "worker", "--acceptance", "ok"))
show("add-task missing acceptance", *cli("add-task", "probe", "Y", "Build", "--team", "qa", "--role", "worker", "--acceptance", " "))
show("add-task duplicate id", *add("A"))
show("start-task unknown", *cli("start-task", "probe", "NOPE", "--assignee", "w1"))
show("ready on missing project", *cli("ready", "nosuchproject"))

print()
print("=== F. tasks.json field structure (contract for downstream teams) ===")
tasks = team.load_json(proj / "tasks.json")["tasks"]
print("    top-level keys:", sorted(team.load_json(proj / "tasks.json").keys()))
print("    task keys:", sorted(tasks[0].keys()))
print("    sample task:", json.dumps(tasks[0], ensure_ascii=False)[:400])

print()
print("=== G. event log type names currently emitted ===")
evs = [json.loads(l) for l in (proj / "events.jsonl").read_text(encoding="utf-8").splitlines()]
print("    ", sorted({e["type"] for e in evs}))

print()
print("=== H. lock + atomic write behavior ===")
print("    lock file path:", proj / ".agent-team.lock")
print("    lock file exists now:", (proj / ".agent-team.lock").exists())

tmp.cleanup()

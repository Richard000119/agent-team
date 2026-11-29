"""Read-only probe #2: pin down the EXACT deadlock condition and the
reachability of self-loops / cycles through the public CLI surface.

Answers three questions the PRD must state precisely:
  1. Is a self-loop (task depends on itself) reachable via `add-task`?
  2. What exactly does `ready` return when a cycle exists? (empty for that
     subtree, but healthy branches still print -> what is the failure mode?)
  3. Does `ready` ordering today follow insertion order or dependency order?

Run:  python -X utf8 projects/dep-graph-hardening/artifacts/probe_cycle.py
"""
import contextlib
import importlib.util
import io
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
    body = (out + err).strip()
    print(f"--- {label} | exit={code} | {body!r}")


def add(ident, deps="", team_name="engineering"):
    return cli("add-task", "probe", ident, "Build", "--team", team_name, "--role", "worker",
               "--acceptance", "ok", "--depends-on", deps)


cli("create-project", "probe goal", "--slug", "probe")
proj = root / "projects" / "probe"

print("=== Q1. Is a self-loop reachable via add-task? ===")
# The new task's id must ALREADY exist for it to be its own dependency,
# but add-task rejects duplicate ids -> self-loop NOT creatable in one call.
show("add SELF depends-on SELF", *add("SELF", "SELF"))
print("    (rejected above is either 'already exists' or 'dependency not found')")

print()
print("=== Q2. Exact ready behavior with a cycle in the ledger ===")
add("HEALTHY")                      # independent healthy task
add("C1")
add("C2", "C1")
tasks = team.load_json(proj / "tasks.json")["tasks"]
for t in tasks:
    if t["id"] == "C1":
        t["depends_on"] = ["C2"]
team.save_tasks(proj, tasks)
code, out, err = cli("ready", "probe")
print(f"--- ready with cycle | exit={code} | stdout={out.strip()!r}")
print("    => healthy branches still print; ONLY the cyclic subtree vanishes.")
print("    => the failure is SILENT: exit=0, no warning, scheduler just never")
print("       gets the cyclic tasks -> permanent starvation (deadlock).")

print()
print("=== Q3. Does 'ready' respect dependency order today? ===")
add("Z_FIRST")      # inserted first
add("Y_DEP")        # inserted second, depends on Z_FIRST
code, out, err = cli("ready", "probe")
lines = [l for l in out.strip().splitlines() if l]
print(f"--- ready | exit={code}")
for l in lines:
    print(f"      {l}")
ready_ids = [l.split()[0] for l in lines]
print("    order:", ready_ids)
print("    => today 'ready' prints INSERTION order filtered by status, NOT")
print("       dependency/topological order. Z_FIRST and Y_DEP both appear")
print("       (Y_DEP's dep Z_FIRST is not completed yet? check):")

# check whether Y_DEP should be filtered
tasks = team.load_json(proj / "tasks.json")["tasks"]
by_id = {t["id"]: t for t in tasks}
for t in tasks:
    if t["id"] in ready_ids:
        deps = t["depends_on"]
        unmet = [d for d in deps if by_id[d]["status"] != "completed"]
        print(f"      {t['id']}: status={t['status']} deps={deps} unmet={unmet}")

print()
print("=== Q4. ready --team filter + stable order within a team ===")
code, out, err = cli("ready", "probe", "--team", "engineering")
print(f"--- ready --team engineering | exit={code} | {out.strip()!r}")

print()
print("=== Q5. get_tasks() validation of a cyclic ledger ===")
try:
    got = team.get_tasks(proj)
    print(f"    get_tasks ACCEPTED cyclic ledger, {len(got)} tasks (no cycle validation today)")
except Exception as exc:
    print(f"    get_tasks REJECTED: {exc}")

print()
print("=== Q6. start-task on a task whose dep is in a cycle ===")
show("start-task C2 (dep C1 pending, C1 in cycle)", *cli("start-task", "probe", "C2", "--assignee", "w"))

print()
print("=== Q7. Does 'finish-project' notice a cycle? ===")
show("finish-project (not all completed)", *cli("finish-project", "probe", "--summary", "x"))

tmp.cleanup()

"""Mutation test for the D-13 fix.

A test that passes both before and after the fix proves nothing. This script
reverts each guard one at a time, runs the regression suite, and requires
that the suite FAILS for every reverted guard. A guard whose removal leaves
the suite green is not actually load-bearing and must be reported.

Usage:  python tests/mutation_d13_check.py
"""
import io
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
AGENT_TEAM = REPO / "agent_team.py"
P0_READ = REPO / "plugin" / "dsh-agent-team" / "src" / "p0-read.py"
BRIDGE = REPO / "plugin" / "dsh-agent-team" / "src" / "bridge.py"
SUITE = REPO / "tests" / "test_d13_half_initialised_projects.py"

# Each mutant reverts ONE guard to its pre-fix behaviour.
MUTANTS = [
    (
        "M1 project_lock() creates the directory again",
        AGENT_TEAM,
        '    if create:\n'
        '        lock_path.parent.mkdir(parents=True, exist_ok=True)\n'
        '    elif not project.is_dir():\n'
        '        raise ValueError(f"项目不存在: {project.name}")\n',
        '    lock_path.parent.mkdir(parents=True, exist_ok=True)\n',
    ),
    (
        "M2 the CLI accepts any existing directory again",
        AGENT_TEAM,
        '            if not (project / "project.json").is_file():\n'
        '                raise ValueError(f"项目不存在或缺少 project.json: {args.slug}")\n',
        '            if not project.is_dir():\n'
        '                raise ValueError(f"项目不存在: {args.slug}")\n',
    ),
    (
        "M3 the p0 read scans every directory under projects/ again",
        P0_READ,
        "            if not (project / 'project.json').is_file(): continue\n",
        "",
    ),
    (
        "M4 the bridge treats any existing directory as a project again",
        BRIDGE,
        '    if not is_project_directory(project):\n'
        '        raise ValueError(f"Project does not exist: {slug}")\n',
        "",
    ),
    (
        "M5 the bridge snapshot stops checking the manifest",
        BRIDGE,
        "            if not is_project_directory(project):\n"
        "                continue\n",
        "",
    ),
]


def run_suite():
    # errors="replace" — the suite prints CJK to a Windows console code page
    # that is not UTF-8, and a strict decode would abort the whole run.
    proc = subprocess.run(
        [sys.executable, "-m", "unittest", "discover", "-s", "tests",
         "-p", "test_d13_half_initialised_projects.py"],
        cwd=str(REPO), capture_output=True, text=True, encoding="utf-8",
        errors="replace",
    )
    return proc.returncode, (proc.stdout or "") + (proc.stderr or "")


def main() -> int:
    backup = {}
    for _name, path, _old, _new in MUTANTS:
        backup[path] = path.read_text(encoding="utf-8")

    try:
        code, out = run_suite()
        if code != 0:
            print("BASELINE FAILED — the suite must pass before mutation testing.")
            print(out[-3000:])
            return 1
        print("baseline: suite PASSES with the fix in place")
        print("")
        survivors = []
        for name, path, old, new in MUTANTS:
            text = backup[path]
            if old not in text:
                print(f"[SKIP] {name} — anchor text not found (the fix may have changed)")
                survivors.append(name)
                continue
            path.write_text(text.replace(old, new, 1), encoding="utf-8")
            try:
                code, out = run_suite()
            finally:
                path.write_text(backup[path], encoding="utf-8")
            if code == 0:
                print(f"[SURVIVED] {name}")
                print("           the suite still passed — this guard is NOT load-bearing")
                survivors.append(name)
            else:
                failed = re.findall(r"^(?:FAIL|ERROR): (\S+)", out, re.M)
                print(f"[KILLED]  {name}")
                print(f"           suite failed as required; failing tests: {failed[:6]}")

        print("")
        if survivors:
            print(f"RESULT: {len(survivors)} mutant(s) SURVIVED — the fix is incomplete.")
            return 1
        print(f"RESULT: all {len(MUTANTS)} mutants killed — the fix is load-bearing.")
        return 0
    finally:
        for path, text in backup.items():
            path.write_text(text, encoding="utf-8")


if __name__ == "__main__":
    raise SystemExit(main())

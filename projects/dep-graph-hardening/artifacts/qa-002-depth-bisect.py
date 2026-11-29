"""compute_depths 爆炸条件二分定位（QA-002 证据）。

原则：绝不在主进程直接跑大规模；每个规模用独立子进程 + 超时 + 内存上限。
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path

PY = sys.executable
REPO = Path(r"D:\06_personal\agent-team")
WORKTREE = REPO / "agent_team.py"
PRISTINE = Path(r"C:\Users\Administrator\AppData\Local\Temp\qa002-baseline\agent_team_pristine.py")


def child_payload(mode: str, n: int) -> str:
    return f"""
import json, sys, time
sys.path.insert(0, {str(REPO)!r})
import agent_team as team

def make_chain(n, cyclic):
    tasks = []
    for i in range(n):
        deps = ["CH-%05d" % (i-1)] if i > 0 else []
        tasks.append({{"id": "CH-%05d" % i, "depends_on": deps}})
    if cyclic and n > 0:
        tasks[0]["depends_on"] = [tasks[-1]["id"]]
    return tasks

mode = {mode!r}
n = {n}
tasks = make_chain(n, mode == "cyclic")
t0 = time.perf_counter()
try:
    if mode == "cycle":
        r = team.find_cycle(tasks)
    else:
        r = team.compute_depths(tasks)
    ms = (time.perf_counter() - t0) * 1000
    print(json.dumps({{"ok": True, "ms": ms, "n": len(r) if r is not None else 0}}))
except Exception as exc:
    ms = (time.perf_counter() - t0) * 1000
    print(json.dumps({{"ok": False, "err": type(exc).__name__ + ": " + str(exc)[:200], "ms": ms}}))
"""


def run(mode: str, n: int, timeout: float = 25.0) -> dict:
    code = child_payload(mode, n)
    t0 = time.perf_counter()
    try:
        cp = subprocess.run([PY, "-X", "utf8", "-c", code], capture_output=True,
                            text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        return {"status": "TIMEOUT", "wall": round(time.perf_counter() - t0, 2)}
    wall = round(time.perf_counter() - t0, 3)
    out = (cp.stdout or "").strip()
    if not out:
        return {"status": "NOOUT", "wall": wall, "stderr": (cp.stderr or "")[-300:]}
    try:
        payload = json.loads(out.splitlines()[-1])
    except Exception:
        return {"status": "BADOUT", "wall": wall, "stdout": out[-300:]}
    payload["status"] = "OK" if payload.get("ok") else "ERROR"
    payload["wall"] = wall
    return payload


def main() -> int:
    print("=== 1. 最小规模二分：无环链 vs 尾部成环链 ===")
    print(f"{'mode':>8} {'n':>7}  result")
    for mode in ("acyclic", "cyclic"):
        for n in (2, 3, 4, 6, 10, 20, 50, 100, 200):
            r = run(mode, n, timeout=20.0)
            if r["status"] == "OK":
                print(f"{mode:>8} {n:>7}  OK  inner={r['ms']:.1f}ms  wall={r['wall']}s")
            else:
                print(f"{mode:>8} {n:>7}  {r['status']}  wall={r['wall']}s  "
                      f"{r.get('err', '')[:120]}")
            if r["status"] in ("TIMEOUT", "NOOUT"):
                break

    print("\n=== 2. 真实实现的 find_cycle 对照（成环长链） ===")
    for n in (100, 500, 1000, 5000):
        r = run("cycle", n, timeout=25.0)
        print(f"    cycle n={n:>5}  {r['status']}  {r}")

    print("\n=== 3. 工作树 vs pristine：基线对照（工作树才有 find_cycle/compute_depths） ===")
    for label, path in (("worktree", WORKTREE), ("pristine", PRISTINE)):
        print(f"    {label}: exists={path.exists()}  "
              f"has_find_cycle={'find_cycle' in path.read_text(encoding='utf-8')}  "
              f"has_compute_depths={'compute_depths' in path.read_text(encoding='utf-8')}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

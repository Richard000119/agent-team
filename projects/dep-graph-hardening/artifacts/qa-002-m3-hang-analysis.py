"""M-3 挂死机制取证：去掉 find_cycle 自环判定后为何无限循环。

变异（仅在临时副本）：
    if mark == GRAY and dep == node:
        continue
    if mark == GRAY:
        ...返回环路径...

自环图 A -> A（depends_on = ["A"]）：
  - root=A, color[A]=GRAY, stack=[["A",0]]
  - node=A, index=0 < len(deps)=1 → index=1, dep="A"
  - dep in by_id → mark = color["A"] = GRAY
  - 变异后：mark==GRAY 且 dep==node → continue（不返回环）
  - 回到循环：node=A, index=1 == len(deps) → else 分支 → color[A]=BLACK, stack.pop()
  - 栈空 → while 结束 → return None

单节点自环其实会正常返回 None（不是挂死）。
真正挂死的是 **多节点自环 + 长链** 组合，或 find_cycle 被反复调用。
本脚本用子进程逐个规模实测，定位确切触发条件。

判定口径：每个规模独立子进程 + 15s 超时。
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path

REPO = Path(r"D:\06_personal\agent-team")
MUT = Path(r"C:\Users\Administrator\AppData\Local\Temp\qa002-mutation\m3_probe")


def build(mutated: bool) -> Path:
    import shutil
    if MUT.exists():
        shutil.rmtree(MUT)
    MUT.mkdir(parents=True)
    src = (REPO / "agent_team.py").read_text(encoding="utf-8")
    if mutated:
        old = """                if mark == GRAY:
                    path: list[str] = []"""
        new = """                if mark == GRAY and dep == node:
                    continue
                if mark == GRAY:
                    path: list[str] = []"""
        assert old in src, "变异锚点未匹配"
        src = src.replace(old, new, 1)
    (MUT / "agent_team.py").write_text(src, encoding="utf-8", newline="\n")
    return MUT


def probe(mutated: bool, case: str, n: int) -> dict:
    code = (
        "import sys, json, time\n"
        f"sys.path.insert(0, {str(MUT)!r})\n"
        "import agent_team as team\n"
        "case = %r\n"
        "n = %d\n"
        "if case == 'self':\n"
        "    tasks = [{'id':'A','depends_on':['A']}]\n"
        "elif case == 'self_chain':\n"
        "    tasks = [{'id':'A','depends_on':['A']}]\n"
        "    for i in range(1, n):\n"
        "        tasks.append({'id':'T%%04d'%%i,'depends_on':['T%%04d'%%(i-1)]})\n"
        "elif case == 'self_in_chain':\n"
        "    tasks = [{'id':'T%%04d'%%i,'depends_on':(['T%%04d'%%(i-1)] if i else ['A'])}\n"
        "             for i in range(n)]\n"
        "    tasks.append({'id':'A','depends_on':['A']})\n"
        "elif case == 'cycle2':\n"
        "    tasks = [{'id':'A','depends_on':['B']},{'id':'B','depends_on':['A']}]\n"
        "t0=time.perf_counter()\n"
        "try:\n"
        "    r = team.find_cycle(tasks)\n"
        "    print(json.dumps({'ok':True,'ms':(time.perf_counter()-t0)*1000,'cycle':r}))\n"
        "except Exception as e:\n"
        "    print(json.dumps({'ok':False,'err':type(e).__name__+': '+str(e)[:200]}))\n"
    ) % (case, n)
    t0 = time.perf_counter()
    try:
        cp = subprocess.run([sys.executable, "-X", "utf8", "-c", code], capture_output=True,
                            text=True, timeout=15, encoding="utf-8", errors="replace")
    except subprocess.TimeoutExpired:
        return {"status": "TIMEOUT", "wall": round(time.perf_counter() - t0, 1)}
    out = (cp.stdout or "").strip().splitlines()
    payload = out[-1] if out else ""
    try:
        d = json.loads(payload)
    except Exception:
        d = {"raw": payload[:200], "stderr": (cp.stderr or "")[-200:]}
    d["status"] = "OK"
    d["wall"] = round(time.perf_counter() - t0, 3)
    return d


def main() -> int:
    print("=" * 78)
    print("M-3 挂死机制取证：find_cycle 去掉自环判定后的行为")
    print("=" * 78)
    cases = [
        ("self", 1), ("self", 2),
        ("self_chain", 5), ("self_chain", 50), ("self_chain", 200),
        ("self_in_chain", 10), ("self_in_chain", 100), ("self_in_chain", 500),
        ("cycle2", 2),
    ]
    for mutated in (False, True):
        build(mutated)
        label = "变异版(去自环判定)" if mutated else "原版(工作树)"
        print(f"\n--- {label} ---")
        for case, n in cases:
            r = probe(mutated, case, n)
            print(f"  case={case:<14} n={n:<5} {r['status']:<8} "
                  f"{json.dumps({k: v for k, v in r.items() if k != 'status'}, ensure_ascii=False)[:160]}")
    print("\n" + "=" * 78)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

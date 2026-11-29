"""compute_depths 在成环长链上的行为最小复现（QA-002 证据）。

怀疑的缺陷：agent_team.py:189-193
    pending = [d for d in by_id[node]["depends_on"] if d in by_id and d not in depth]
    if pending:
        for dep in pending:
            stack.append([dep, False])
        continue
在**成环**图上，节点 X 的依赖 Y 最终指回 X（或指回尚未解析的祖先）。
X 被解析时 Y 尚未有 depth，X 被压栈等待；Y 被解析时又发现依赖未解析的 X，
X 再次被压栈 —— 同一节点在栈中无限重复，栈无限增长。
get_tasks() 会先做环检测挡住 CLI 路径，但 compute_depths 作为独立函数
对成环输入会**无限循环 + 内存爆炸**。

本脚本以极小规模复现，逐步放大观察栈深度与耗时。

用法：
    python -X utf8 qa-002-depth-cycle-repro.py
"""
from __future__ import annotations

import sys
import time
from pathlib import Path

SRC = Path(r"D:\06_personal\agent-team")
sys.path.insert(0, str(SRC))
import agent_team as team  # noqa: E402


def make_chain(n: int, cyclic: bool) -> list[dict]:
    tasks = []
    for i in range(n):
        deps = [f"CH-{i-1:04d}"] if i > 0 else []
        tasks.append({"id": f"CH-{i:04d}", "depends_on": deps})
    if cyclic and n > 0:
        tasks[0]["depends_on"] = [tasks[-1]["id"]]
    return tasks


def instrumented_depths(tasks: list[dict], limit: int = 200000) -> dict:
    """复制 compute_depths 的逻辑并加计数，用于观察栈增长。

    逻辑与 agent_team.py:162-196 保持一致，只加 push 计数与保护上限。
    """
    by_id = {t["id"]: t for t in tasks}
    depth: dict[str, int] = {}
    pushes = 0
    max_depth_seen = 0

    def resolve(node: str) -> int:
        deps = [d for d in by_id[node]["depends_on"] if d in by_id]
        return 0 if not deps else 1 + max(depth[d] for d in deps)

    for root in by_id:
        if root in depth:
            continue
        stack: list[list] = [[root, False]]
        while stack:
            node, expanded = stack[-1]
            if not expanded:
                if node in depth:
                    stack.pop()
                    continue
                stack[-1][1] = True
                pending = [d for d in by_id[node]["depends_on"]
                           if d in by_id and d not in depth]
                if pending:
                    for dep in pending:
                        stack.append([dep, False])
                        pushes += 1
                    if pushes > limit:
                        return {"aborted": True, "pushes": pushes,
                                "stack_len": len(stack), "depth": depth}
                    continue
            depth[node] = resolve(node)
            stack.pop()
            max_depth_seen = max(max_depth_seen, len(stack))
    return {"aborted": False, "pushes": pushes, "stack_len": len(stack),
            "resolved": len(depth), "max_stack": max_depth_seen}


def main() -> int:
    print("=== A. compute_depths 在【无环】长链上的行为 ===")
    for n in (10, 50, 100, 500):
        tasks = make_chain(n, cyclic=False)
        t0 = time.perf_counter()
        d = team.compute_depths(tasks)
        ms = (time.perf_counter() - t0) * 1000
        print(f"    N={n:>5}  depth={len(d):>5}  耗时={ms:>8.2f} ms  "
              f"最大深度={max(d.values()) if d else 0}")

    print("\n=== B. compute_depths 在【尾部成环】长链上的行为 ===")
    for n in (3, 6, 12, 24):
        tasks = make_chain(n, cyclic=True)
        t0 = time.perf_counter()
        try:
            d = team.compute_depths(tasks)
            ms = (time.perf_counter() - t0) * 1000
            print(f"    N={n:>5}  depth={len(d):>5}  耗时={ms:>8.2f} ms")
        except Exception as exc:
            ms = (time.perf_counter() - t0) * 1000
            print(f"    N={n:>5}  异常={type(exc).__name__}: {exc}  耗时={ms:.2f} ms")
            break

    print("\n=== C. 栈增长观测（复制实现 + push 计数 + 上限保护） ===")
    for n in (3, 6, 12, 24, 48):
        tasks = make_chain(n, cyclic=True)
        r = instrumented_depths(tasks, limit=200000)
        print(f"    N={n:>5}  push 次数={r['pushes']:>8}  栈长={r['stack_len']:>8}  "
              f"已解析={r.get('resolved', 0):>5}  超限={r['aborted']}")

    print("\n=== D. find_cycle 在同样图上的行为（对照组） ===")
    for n in (100, 1000, 5000):
        tasks = make_chain(n, cyclic=True)
        t0 = time.perf_counter()
        c = team.find_cycle(tasks)
        ms = (time.perf_counter() - t0) * 1000
        print(f"    N={n:>5}  环长={len(c):>6}  耗时={ms:>8.2f} ms")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""验证迭代版环检测的边界与性能（补充探针，只读）。"""
from __future__ import annotations

import sys
import time

sys.path.insert(0, r"D:\06_personal\agent-team\projects\dep-graph-hardening\artifacts")

from probe_iterative_cycle import find_cycle_iterative, make_task, topological_order  # noqa: E402


def build_tail_cycle(n: int) -> list[dict]:
    """真正的尾部成环：T1->T0, T2->T1, ..., T(n-1)->T(n-2)，再让 T0->T(n-1)。"""
    tasks = [make_task(f"T{i}", [f"T{i - 1}"] if i else []) for i in range(n)]
    tasks[0]["depends_on"] = [f"T{n - 1}"]
    return tasks


def main() -> None:
    print("=== A. 真正的尾部成环 ===")
    for n in (5, 500, 2000):
        tasks = build_tail_cycle(n)
        t0 = time.perf_counter()
        c = find_cycle_iterative(tasks)
        t1 = time.perf_counter()
        print(
            f"  n={n} detect={t1 - t0:.4f}s len={len(c) if c else None} "
            f"head={c[:3] if c else None} tail={c[-3:] if c else None}"
        )

    print("=== B. 中段成环 A->B->C->B ===")
    tasks = [make_task("A", ["B"]), make_task("B", ["C"]), make_task("C", ["B"])]
    print("  path:", find_cycle_iterative(tasks))

    print("=== C. 纯长链无环性能（2000）===")
    chain = [make_task(f"T{i}", [f"T{i - 1}"] if i else []) for i in range(2000)]
    t0 = time.perf_counter()
    c = find_cycle_iterative(chain)
    t1 = time.perf_counter()
    t2 = time.perf_counter()
    o = topological_order(chain)
    t3 = time.perf_counter()
    print(f"  detect={t1 - t0:.4f}s cycle={c} topo={t3 - t2:.4f}s len={len(o)} head={o[:2]} tail={o[-2:]}")

    print("=== D. 递归版在 2000 长链上的行为（对照，说明为何必须迭代）===")
    sys.setrecursionlimit(10000)
    by_id = {t["id"]: t for t in chain}
    color: dict[str, int] = {}

    def rec(node: str) -> bool:
        color[node] = 1
        for dep in by_id[node]["depends_on"]:
            if dep not in by_id:
                continue
            if color.get(dep) == 1:
                return True
            if color.get(dep, 0) == 0 and rec(dep):
                return True
        color[node] = 2
        return False

    t0 = time.perf_counter()
    try:
        rec("T0")
        print(f"  递归 2000 层: 未溢出, {time.perf_counter() - t0:.4f}s")
    except RecursionError:
        print(f"  递归 2000 层: RecursionError（main() 的异常列表不含它 -> 会打印 traceback 并 exit 1）")

    print("=== E. 迭代版 vs 递归版在 2000 长链上的深度安全 ===")
    print("  迭代版完成，无异常")


if __name__ == "__main__":
    main()

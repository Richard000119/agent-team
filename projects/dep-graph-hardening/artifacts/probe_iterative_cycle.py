"""验证迭代版 DFS 环检测与拓扑排序的原型。

目的：
1. 证明迭代实现（显式栈）在 500 / 2000 任务长链下不栈溢出、不显著退化。
2. 确认环路径输出格式与自环 / 两节点环 / 长环 / 菱形图的具体表现。
3. 确认拓扑排序的稳定性（插入序）。

只读探针：不修改仓库任何文件，仅在临时目录内构造账本并调用原型函数。
"""
from __future__ import annotations

import json
import tempfile
import time
from pathlib import Path
from typing import Any

# ---------------------------------------------------------------------------
# 原型 A：迭代版 DFS 三色染色（推荐实现）
# ---------------------------------------------------------------------------


def find_cycle_iterative(tasks: list[dict[str, Any]]) -> list[str] | None:
    """迭代 DFS 三色染色法。返回环路径（首尾同一节点），无环返回 None。

    路径方向：task -> depends_on（我依赖谁），首尾闭合表示成环。
    非递归，避免 RecursionError（main() 的异常列表不含 RecursionError）。
    """
    by_id = {t["id"]: t for t in tasks}
    WHITE, GRAY, BLACK = 0, 1, 2
    color: dict[str, int] = {tid: WHITE for tid in by_id}
    parent: dict[str, str | None] = {tid: None for tid in by_id}

    for root in by_id:
        if color[root] != WHITE:
            continue
        # stack 中保存 (node, 下一个待遍历的依赖下标)
        stack: list[list[Any]] = [[root, 0]]
        color[root] = GRAY
        while stack:
            node, idx = stack[-1]
            deps = by_id[node]["depends_on"]
            if idx < len(deps):
                stack[-1][1] = idx + 1
                dep = deps[idx]
                if dep not in by_id:
                    continue
                c = color[dep]
                if c == GRAY:
                    # 回边 -> 重建环路径
                    path: list[str] = []
                    cur: str | None = node
                    while cur is not None:
                        path.append(cur)
                        cur = parent[cur]
                    path.reverse()
                    # path 从 root 到 node；node 的依赖 dep 在栈上
                    if dep in path:
                        cut = path.index(dep)
                        path = path[cut:]
                    path.append(dep)
                    return path
                if c == WHITE:
                    color[dep] = GRAY
                    parent[dep] = node
                    stack.append([dep, 0])
                # BLACK: 已完成，跳过
            else:
                color[node] = BLACK
                stack.pop()
    return None


# ---------------------------------------------------------------------------
# 原型 B：Kahn 拓扑排序（稳定）
# ---------------------------------------------------------------------------


def topological_order(tasks: list[dict[str, Any]]) -> list[str]:
    """Kahn 算法。依赖在前；同层保持账本插入序。O(V + E)。"""
    by_id = {t["id"]: t for t in tasks}
    index = {t["id"]: i for i, t in enumerate(tasks)}
    indegree = {t["id"]: 0 for t in tasks}
    children: dict[str, list[str]] = {t["id"]: [] for t in tasks}
    for t in tasks:
        for dep in t["depends_on"]:
            if dep in by_id:
                indegree[t["id"]] += 1
                children[dep].append(t["id"])
    # 用 (index, id) 保证同层稳定
    import heapq

    heap = [(index[tid], tid) for tid, d in indegree.items() if d == 0]
    heapq.heapify(heap)
    order: list[str] = []
    while heap:
        _, node = heapq.heappop(heap)
        order.append(node)
        for child in children[node]:
            indegree[child] -= 1
            if indegree[child] == 0:
                heapq.heappush(heap, (index[child], child))
    return order


def make_task(tid: str, deps: list[str] | None = None) -> dict[str, Any]:
    return {
        "id": tid, "title": f"task {tid}", "team": "engineering", "role": "developer",
        "status": "pending", "depends_on": deps or [], "description": "", "acceptance_criteria": ["x"],
        "artifacts": [], "summary": "", "review": None, "review_history": [],
    }


def main() -> None:
    print("=== 1. 自环 ===")
    tasks = [make_task("A", ["A"])]
    print("  path:", find_cycle_iterative(tasks))

    print("=== 2. 两节点环 ===")
    tasks = [make_task("A", ["B"]), make_task("B", ["A"])]
    print("  path:", find_cycle_iterative(tasks))

    print("=== 3. 长环 (4 节点) ===")
    tasks = [
        make_task("A", ["B"]), make_task("B", ["C"]), make_task("C", ["D"]), make_task("D", ["A"]),
    ]
    print("  path:", find_cycle_iterative(tasks))

    print("=== 4. 菱形图（无环）===")
    tasks = [
        make_task("A", []), make_task("B", ["A"]), make_task("C", ["A"]), make_task("D", ["B", "C"]),
    ]
    print("  cycle:", find_cycle_iterative(tasks))
    print("  topo :", topological_order(tasks))

    print("=== 5. 多条独立链（稳定插入序）===")
    tasks = [
        make_task("A", []), make_task("B", ["A"]), make_task("C", ["B"]),
        make_task("X", []), make_task("Y", ["X"]),
        make_task("Z", []),
    ]
    print("  topo :", topological_order(tasks))

    print("=== 6. 长链性能 (无环) ===")
    for n in (500, 2000):
        chain = [make_task(f"T{i}", [f"T{i-1}"] if i else []) for i in range(n)]
        t0 = time.perf_counter()
        c = find_cycle_iterative(chain)
        t1 = time.perf_counter()
        o = topological_order(chain)
        t2 = time.perf_counter()
        print(f"  n={n}: cycle={c} detect={t1-t0:.4f}s topo={t2-t1:.4f}s order_len={len(o)} head={o[:3]} tail={o[-2:]}")

    print("=== 7. 长链性能 (尾部成环) ===")
    for n in (500, 2000):
        chain = [make_task(f"T{i}", [f"T{i-1}"] if i else []) for i in range(n)]
        chain[-1]["depends_on"] = ["T0"]
        t0 = time.perf_counter()
        c = find_cycle_iterative(chain)
        t1 = time.perf_counter()
        print(f"  n={n}: detect={t1-t0:.4f}s path_len={len(c) if c else None} path_head={c[:3] if c else None} path_tail={c[-3:] if c else None}")

    print("=== 8. 自环 + 复杂结构混合 ===")
    tasks = [
        make_task("A", ["B"]), make_task("B", ["C"]), make_task("C", ["B"]), make_task("D", ["D"]),
    ]
    print("  path:", find_cycle_iterative(tasks))


if __name__ == "__main__":
    main()

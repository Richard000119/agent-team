"""验证 PRD C-2 要求的「完整图深度 + (depth, 插入序) 排序」原型。

对照验证：
- C-2 反例：仅对 ready 子集做 Kahn 排序 -> 退化为插入序（不可接受）
- 正确实现：完整图 memo 化 depth，再按 (depth, index) 排序 ready 候选
- C-3 稳定性：同层保持插入序；连续多次运行逐字节相同
- S-4：5000 节点长链不栈溢出

同时验证迭代版环检测与 memo 化深度计算的配合。
"""
from __future__ import annotations

import time
from typing import Any


def make_task(tid: str, deps: list[str] | None = None) -> dict[str, Any]:
    return {
        "id": tid, "title": f"task {tid}", "team": "engineering", "role": "developer",
        "status": "pending", "depends_on": deps or [], "description": "", "acceptance_criteria": ["x"],
        "artifacts": [], "summary": "", "review": None, "review_history": [],
    }


def find_cycle(tasks: list[dict[str, Any]]) -> list[str] | None:
    """迭代 DFS 三色染色，返回环路径（首尾闭合）。无环返回 None。"""
    by_id = {t["id"]: t for t in tasks}
    WHITE, GRAY, BLACK = 0, 1, 2
    color: dict[str, int] = {tid: WHITE for tid in by_id}
    parent: dict[str, str | None] = {tid: None for tid in by_id}

    for root in by_id:
        if color[root] != WHITE:
            continue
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
                    path: list[str] = []
                    cur: str | None = node
                    while cur is not None:
                        path.append(cur)
                        cur = parent[cur]
                    path.reverse()
                    if dep in path:
                        path = path[path.index(dep):]
                    path.append(dep)
                    return path
                if c == WHITE:
                    color[dep] = GRAY
                    parent[dep] = node
                    stack.append([dep, 0])
            else:
                color[node] = BLACK
                stack.pop()
    return None


def compute_depths(tasks: list[dict[str, Any]]) -> dict[str, int]:
    """完整图 memo 化 depth(T) = 0 / 1 + max(depth(D))。迭代实现，无递归。"""
    by_id = {t["id"]: t for t in tasks}
    depth: dict[str, int] = {}
    # 每个节点的状态：未访问 / 访问中 / 完成
    for root in by_id:
        if root in depth:
            continue
        stack: list[list[Any]] = [[root, False]]
        while stack:
            node, expanded = stack[-1]
            if not expanded:
                if node in depth:
                    stack.pop()
                    continue
                stack[-1][1] = True
                deps = [d for d in by_id[node]["depends_on"] if d in by_id]
                pending = [d for d in deps if d not in depth]
                if pending:
                    for d in pending:
                        stack.append([d, False])
                    continue
                depth[node] = 0 if not deps else 1 + max(depth[d] for d in deps)
                stack.pop()
            else:
                deps = [d for d in by_id[node]["depends_on"] if d in by_id]
                depth[node] = 0 if not deps else 1 + max(depth[d] for d in deps)
                stack.pop()
    return depth


def ready_order_depth(tasks: list[dict[str, Any]], team: str | None = None) -> list[dict[str, Any]]:
    """PRD C-2 正确实现：完整图深度 + (depth, 插入序) 排序。"""
    by_id = {t["id"]: t for t in tasks}
    depth = compute_depths(tasks)
    candidates = [
        t for t in tasks
        if (not team or t["team"] == team)
        and t["status"] in ("pending", "blocked")
        and all(by_id[d]["status"] == "completed" for d in t["depends_on"])
    ]
    indexed = list(enumerate(candidates))
    indexed.sort(key=lambda pair: (depth[pair[1]["id"]], pair[0]))
    return [t for _, t in indexed]


def ready_order_kahn_subset(tasks: list[dict[str, Any]], team: str | None = None) -> list[dict[str, Any]]:
    """PRD C-2 反例：仅对 ready 子集做 Kahn -> 退化为插入序。用于对照。"""
    by_id = {t["id"]: t for t in tasks}
    candidates = [
        t for t in tasks
        if (not team or t["team"] == team)
        and t["status"] in ("pending", "blocked")
        and all(by_id[d]["status"] == "completed" for d in t["depends_on"])
    ]
    return candidates  # ready 子集内无依赖边 -> Kahn 结果 == 插入序


def main() -> None:
    print("=== 1. C-2 关键区分场景 ===")
    print("  场景：完整图有层级，但 ready 子集内部无依赖边")
    # Z_FIRST 无依赖；Y_DEP 依赖 Z_FIRST（Z_FIRST 已 completed -> Y_DEP ready）
    # 若 Z_FIRST 已完成，Y_DEP ready；另有一个 pending 且无依赖的 W_FREE
    tasks = [
        make_task("W_FREE", []),
        make_task("Z_FIRST", []),
        make_task("Y_DEP", ["Z_FIRST"]),
        make_task("V_TOP", ["Y_DEP"]),
    ]
    for t in tasks:
        t["status"] = "completed" if t["id"] in ("Z_FIRST", "Y_DEP") else "pending"
    print("  tasks.json 插入序:", [t["id"] for t in tasks])
    print("  depths        :", compute_depths(tasks))
    print("  C-2 正确(depth):", [t["id"] for t in ready_order_depth(tasks)])
    print("  反例(kahn子集) :", [t["id"] for t in ready_order_kahn_subset(tasks)])
    print("  -> 两者可区分:", [t["id"] for t in ready_order_depth(tasks)] != [t["id"] for t in ready_order_kahn_subset(tasks)])

    print()
    print("=== 2. C-3 稳定性：同层保持插入序 ===")
    tasks = [
        make_task("B1", []), make_task("A1", []), make_task("C1", []),
        make_task("D1", ["B1"]),
    ]
    for t in tasks:
        t["status"] = "completed" if t["id"] == "B1" else "pending"
    print("  插入序 :", [t["id"] for t in tasks])
    print("  输出序 :", [t["id"] for t in ready_order_depth(tasks)])
    runs = {tuple(t["id"] for t in ready_order_depth(tasks)) for _ in range(5)}
    print("  5 次运行结果唯一:", len(runs) == 1)

    print()
    print("=== 3. C-5 跨团队深度不被 --team 过滤扭曲 ===")
    tasks = [
        make_task("P_DEEP", [], ), make_task("Q_MID", ["P_DEEP"]), make_task("R_TOP", ["Q_MID"]),
    ]
    tasks[0]["team"] = "product"; tasks[1]["team"] = "qa"; tasks[2]["team"] = "engineering"
    for t in tasks:
        t["status"] = "completed" if t["id"] in ("P_DEEP", "Q_MID") else "pending"
    print("  完整图 depths:", compute_depths(tasks))
    print("  ready --team engineering:", [t["id"] for t in ready_order_depth(tasks, "engineering")])
    print("  (R_TOP depth 含跨队依赖 P_DEEP/Q_MID)")

    print()
    print("=== 4. S-4: 5000 节点长链（不栈溢出、不退化）===")
    n = 5000
    chain = [make_task(f"T{i}", [f"T{i - 1}"] if i else []) for i in range(n)]
    t0 = time.perf_counter()
    c = find_cycle(chain)
    t1 = time.perf_counter()
    d = compute_depths(chain)
    t2 = time.perf_counter()
    print(f"  detect={t1 - t0:.4f}s cycle={c}")
    print(f"  depth ={t2 - t1:.4f}s  T0={d['T0']} T4999={d['T4999']}  (期望 0 / {n - 1})")

    print()
    print("=== 5. 5000 节点尾部成环 ===")
    chain2 = [make_task(f"T{i}", [f"T{i - 1}"] if i else []) for i in range(n)]
    chain2[0]["depends_on"] = [f"T{n - 1}"]
    t0 = time.perf_counter()
    c2 = find_cycle(chain2)
    t1 = time.perf_counter()
    print(f"  detect={t1 - t0:.4f}s path_len={len(c2) if c2 else None} head={c2[:3] if c2 else None} tail={c2[-3:] if c2 else None}")

    print()
    print("=== 6. 菱形 / 独立链 放行 ===")
    tasks = [
        make_task("A", []), make_task("B", ["A"]), make_task("C", ["A"]), make_task("D", ["B", "C"]),
        make_task("X", []), make_task("Y", ["X"]),
    ]
    print("  菱形+独立链 cycle:", find_cycle(tasks))
    print("  depths:", compute_depths(tasks))

    print()
    print("=== 7. 自环 ===")
    print("  path:", find_cycle_iterative := find_cycle([make_task("A", ["A"])]))


if __name__ == "__main__":
    main()

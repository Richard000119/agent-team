"""找出 C-2「深度排序」与「Kahn 子集排序」真正可区分的场景。

原理：ready 集合内无依赖边，但两个 ready 任务在**完整图**中的 depth 可以不同。
depth 由它们各自的（已完成的）依赖链决定。

例：
  A_FREE   无依赖                      -> depth 0
  B_DEEP   依赖 X1 <- X2 <- X3 (全 completed) -> depth 3
两者都可 ready。Kahn 子集排序 -> 插入序 A,B；深度排序 -> B(depth3) 在 A(depth0) 后。
若插入序恰好是 B,A，则两者结果相同；反之可区分。

因此 QA-001 需要构造「插入序与深度序相反」的场景。
"""
from __future__ import annotations

import sys

sys.path.insert(0, r"D:\06_personal\agent-team\projects\dep-graph-hardening\artifacts")

from probe_depth_topo import compute_depths, make_task, ready_order_depth, ready_order_kahn_subset  # noqa: E402


def main() -> None:
    print("=== 可区分场景：插入序与深度序相反 ===")
    # 插入序：B_DEEP 在前，A_FREE 在后
    # depth : A_FREE=0, B_DEEP=3
    tasks = [
        make_task("B_DEEP", ["X1"]),   # depth 3
        make_task("A_FREE", []),       # depth 0
        make_task("X1", ["X2"]),
        make_task("X2", ["X3"]),
        make_task("X3", []),
    ]
    for t in tasks:
        t["status"] = "completed" if t["id"] in ("X1", "X2", "X3") else "pending"

    print("  tasks.json 插入序:", [t["id"] for t in tasks])
    print("  完整图 depths    :", compute_depths(tasks))
    depth_out = [t["id"] for t in ready_order_depth(tasks)]
    kahn_out = [t["id"] for t in ready_order_kahn_subset(tasks)]
    print("  C-2 深度排序输出 :", depth_out)
    print("  反例 Kahn 子集   :", kahn_out)
    print("  => 可区分:", depth_out != kahn_out)

    print()
    print("=== 三层深度阶梯 ===")
    tasks = [
        make_task("D3", ["C1"]),   # depth 3
        make_task("D2", ["C2"]),   # depth 2
        make_task("D1", ["C3"]),   # depth 1
        make_task("D0", []),       # depth 0
        make_task("C1", ["B1"]), make_task("C2", ["B1"]), make_task("C3", ["B1"]),
        make_task("B1", ["A1"]),
        make_task("A1", []),
    ]
    for t in tasks:
        t["status"] = "completed" if t["id"] in ("A1", "B1", "C1", "C2", "C3") else "pending"
    print("  插入序 :", [t["id"] for t in tasks])
    print("  depths :", {k: v for k, v in sorted(compute_depths(tasks).items(), key=lambda x: x[1])})
    print("  深度排序:", [t["id"] for t in ready_order_depth(tasks)])
    print("  Kahn子集:", [t["id"] for t in ready_order_kahn_subset(tasks)])

    print()
    print("=== 确认 ready 集合内部确实无依赖边（PRD C-1 推论）===")
    for t in tasks:
        assert all(next(x for x in tasks if x['id'] == d)["status"] == "completed"
                   for d in t["depends_on"]) or t["status"] != "pending", t
    print("  断言通过：ready 候选的所有依赖均为 completed -> ready 集合内无依赖边")


if __name__ == "__main__":
    main()

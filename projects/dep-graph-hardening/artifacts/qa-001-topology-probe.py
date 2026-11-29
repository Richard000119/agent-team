"""QA-001 C 阶段断言台 —— 区分"真拓扑排序"与"退化实现"。

PRD §3.3 C-2 的核心洞察：
  ready 候选集合内部**实际上不存在依赖边**（候选的所有依赖均已 completed）。
  因此"仅对 ready 子集做 Kahn 排序"会退化成插入序 —— 两者输出完全一致，
  等于没修。QA-001 必须能区分这两种实现。

区分方法（Commander 指示）：构造**跨深度 ready 任务并存**的图，
验证输出顺序确实按**完整图的拓扑深度**排列，而非账本插入序。

本测试台用两种手法同时施压：

  手法 1 —— 插入序反例图（SHUFFLE 图）
      账本插入顺序被刻意打乱，使其与拓扑深度顺序**完全相反**。
      若实现退化为插入序，输出顺序会是 SHUFFLE 顺序；
      若实现正确按深度排序，输出顺序是 DEPTH 顺序。
      两者完全不同，断言极具区分力。

  手法 2 —— 跨团队依赖图（CROSS 图）
      依赖边跨团队，验证深度计算包含跨团队依赖边
      （PRD §3.3 C-5：--team 过滤只作用于候选集合，深度仍按完整图算）。

  手法 3 —— completed 任务参与深度（DEEP 图）
      中间节点已 completed，它仍是完整图的一部分，
      其深度必须计入下游任务的深度（PRD §3.3 C-2：含 completed 任务）。

所有图均为 DAG。断言方式：比较实际输出顺序 vs 期望的深度序，
并同时记录"若按插入序会得到什么"，用于在报告中展示区分力。

用法：
    python -X utf8 qa-001-topology-probe.py            # 全部图
    python -X utf8 qa-001-topology-probe.py --only shuffle
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

SRC = Path(r"D:\06_personal\agent-team")

# 手法 1：插入序与深度序完全相反
# 账本插入序: S-3(深) S-2(中) S-1(浅)  -> 插入序输出会是 S-3, S-2, S-1
# 正确深度序: S-1(浅) S-2(中) S-3(深)
SHUFFLE_GRAPH = {
    # id: (depends_on, team, title)
    "S-3": (["S-2"], "qa", "deep task"),
    "S-2": (["S-1"], "qa", "mid task"),
    "S-1": ([], "qa", "shallow task"),
}
SHUFFLE_EXPECT_DEPTH_ORDER = ["S-1", "S-2", "S-3"]
SHUFFLE_INSERT_ORDER = ["S-3", "S-2", "S-1"]

# 手法 2：跨团队依赖
# X-1 在 engineering，依赖 X-0(qa)；X-0 已 completed
# X-2 在 engineering，依赖 X-1；X-2 与 X-0 同深度(0)的分支无关
# depth: X-0=0, X-1=1, X-2=2
# ready 候选: X-1, X-2 —— 若深度只算同团队子图，两者深度会被压成 0/1，
#   与"含跨团队边"算出的 1/2 顺序相同 → 无法区分。
# 因此再加一个只依赖 X-0（qa 队）的 qa 节点 X-3，深度=1，
#   与 X-1(engineering) 同深度 —— 用它把"跨团队边是否计入"编码进相对顺序。
CROSS_GRAPH = {
    "X-1": (["X-0"], "engineering", "cross-team dependent"),
    "X-0": ([], "qa", "cross-team dependency"),
    "X-3": (["X-0"], "qa", "same-depth sibling"),
    "X-2": (["X-1"], "engineering", "cross-team grandchild"),
}
# depth: X-0=0, X-1=1, X-3=1, X-2=2
# ready 候选: X-1, X-3（X-2 依赖 pending 的 X-1，非 ready）
# 正确深度序: X-1(depth1) -> X-3(depth1, 同层按插入序 X-1 先)
# 若深度只算同团队子图: X-1 在 engineering 子图深度=0, X-3 在 qa 子图深度=1
#   -> 顺序会变成 X-3, X-1（qa 子图深度高）-> 可区分
CROSS_EXPECT_DEPTH_ORDER = ["X-1", "X-3"]
CROSS_EXPECT_DEPTHS = {"X-0": 0, "X-1": 1, "X-3": 1, "X-2": 2}

# 手法 3：completed 中间节点参与深度
# D-2 -> D-1(completed) -> D-0(completed)  => depth(D-2)=2
# D-4 -> D-3(completed) => depth(D-4)=1
# D-5 -> D-4(pending)  => 非 ready
# ready 候选: D-2, D-4
# 正确: depth1(D-4) -> depth2(D-2)
# 若只看未完成节点: D-2/D-4 深度全为 0 -> 退化为插入序 D-2, D-4 -> 可区分
DEEP_GRAPH = {
    "D-0": ([], "qa", "root"),
    "D-1": (["D-0"], "qa", "middle completed"),
    "D-2": (["D-1"], "qa", "leaf pending"),
    "D-3": ([], "qa", "second root completed"),
    "D-4": (["D-3"], "qa", "shallow pending"),
    "D-5": (["D-4"], "qa", "mid pending"),
}
DEEP_EXPECT_DEPTH_ORDER = ["D-4", "D-2"]
DEEP_EXPECT_DEPTHS = {"D-0": 0, "D-3": 0, "D-1": 1, "D-4": 1, "D-2": 2, "D-5": 2}

# ready 候选 = status ∈ {pending, blocked} 且全部依赖 completed
# 对 SHUFFLE 图：S-3 依赖 S-2(pending) -> 非 ready；S-2 依赖 S-1(pending) -> 非 ready；
#   仅 S-1 ready。这会让 ready 集合退化为单元素，无法验证排序！
# 因此 SHUFFLE 图必须先把 S-1/S-2 置 completed，使 S-3 成为唯一 ready ——
#   但那样又只剩一个候选。真正的做法：ready 集合的"深度差异"必须靠
#   completed 祖先链制造，而非 ready 节点之间的边。
#
# 修正后的 SHUFFLE 图：三个 ready 节点，各自依赖不同长度的 completed 祖先链
SHUFFLE_GRAPH_FIXED = {
    # ready 节点，depends_on 指向 completed 祖先链
    "S-3": (["C-3", "C-2"], "qa", "deep ready task"),      # 祖先链深 2
    "S-2": (["C-2"], "qa", "mid ready task"),              # 祖先链深 1
    "S-1": (["C-1"], "qa", "shallow ready task"),           # 祖先链深 1
    # completed 祖先
    "C-1": ([], "qa", "completed root 1"),
    "C-2": (["C-1"], "qa", "completed mid"),
    "C-3": (["C-2"], "qa", "completed deep"),
}
# 账本插入序刻意与深度序相反：S-3, S-2, S-1, C-1, C-2, C-3
SHUFFLE_INSERT_ORDER_FIXED = ["S-3", "S-2", "S-1", "C-1", "C-2", "C-3"]
# 深度：depth(C-1)=0, depth(C-2)=1, depth(C-3)=2
#       depth(S-1)=1+depth(C-1)=1
#       depth(S-2)=1+depth(C-2)=2
#       depth(S-3)=1+max(depth(C-3),depth(C-2))=1+2=3
SHUFFLE_EXPECT_DEPTH_ORDER_FIXED = ["S-1", "S-2", "S-3"]
# 同层：S-1(depth1) 与 C-* 不同。ready 候选只有 S-1,S-2,S-3 —— 深度 1,2,3 各一，层次分明。

COMPLETED_IDS = {
    "shuffle": ["C-1", "C-2", "C-3"],
    "cross": ["X-0"],
    "deep": ["D-0", "D-1", "D-3"],
}

GRAPHS = {
    "shuffle": {
        "graph": SHUFFLE_GRAPH_FIXED,
        "insert_order": SHUFFLE_INSERT_ORDER_FIXED,
        "expect": SHUFFLE_EXPECT_DEPTH_ORDER_FIXED,
        "depths": {"S-1": 1, "S-2": 2, "S-3": 3, "C-1": 0, "C-2": 1, "C-3": 2},
        "purpose": "插入序与深度序完全相反 —— 退化实现会输出错误顺序",
    },
    "cross": {
        "graph": CROSS_GRAPH,
        "insert_order": ["X-1", "X-0", "X-3", "X-2"],
        "expect": CROSS_EXPECT_DEPTH_ORDER,
        "depths": CROSS_EXPECT_DEPTHS,
        "purpose": "跨团队依赖 —— 深度必须含跨团队边（X-1 深度=1 而非 0）",
    },
    "deep": {
        "graph": DEEP_GRAPH,
        "insert_order": ["D-0", "D-1", "D-2", "D-3", "D-4", "D-5"],
        "expect": DEEP_EXPECT_DEPTH_ORDER,
        "depths": DEEP_EXPECT_DEPTHS,
        "purpose": "completed 祖先参与深度计算（D-2 深度=2 而非 0）",
    },
}


def build_sandbox(root: Path) -> Path:
    root.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(SRC / "agent_team.py", root / "agent_team.py")
    shutil.copyfile(SRC / "team.cmd", root / "team.cmd")
    return root


def write_ledger(root: Path, project: str, graph: dict, insert_order: list[str],
                 completed: list[str]) -> None:
    tasks = []
    for ident in insert_order:
        deps, team, title = graph[ident]
        tasks.append({
            "id": ident, "title": title, "team": team, "role": "dev", "assignee": None,
            "status": "completed" if ident in completed else "pending",
            "depends_on": deps, "description": title, "acceptance_criteria": ["ok"],
            "artifacts": [], "summary": "", "review": None, "review_history": [],
            "created_at": "2026-01-01T00:00:00+08:00",
            "updated_at": "2026-01-01T00:00:00+08:00",
        })
    proj = root / "projects" / project
    proj.mkdir(parents=True, exist_ok=True)
    (proj / "tasks.json").write_text(
        json.dumps({"updated_at": "2026-01-01T00:00:00+08:00", "tasks": tasks},
                   ensure_ascii=False, indent=2), encoding="utf-8", newline="\n")
    (proj / "project.json").write_text(
        json.dumps({"slug": project, "goal": "topology probe", "status": "active",
                    "created_at": "2026-01-01T00:00:00+08:00"}, ensure_ascii=False),
        encoding="utf-8", newline="\n")
    (proj / "goal.md").write_text("# topology probe\n", encoding="utf-8")
    (proj / "decisions.json").write_text("{}\n", encoding="utf-8")
    (proj / "events.jsonl").write_text("", encoding="utf-8")
    (proj / "artifacts").mkdir(exist_ok=True)
    (proj / "reports").mkdir(exist_ok=True)


def run_ready(root: Path, project: str) -> tuple[int, str, str]:
    proc = subprocess.run(["cmd", "/c", "team.cmd", "ready", project], cwd=str(root),
                          capture_output=True, encoding="utf-8", errors="replace", timeout=60)
    return proc.returncode, proc.stdout, proc.stderr


def parse_ready(stdout: str) -> list[str]:
    ids = []
    for line in stdout.splitlines():
        line = line.strip()
        if not line:
            continue
        ids.append(line.split(" ", 1)[0])
    return ids


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default=None)
    args = ap.parse_args()

    base = Path(tempfile.gettempdir()) / "qa001-topology-probe"
    if base.exists():
        shutil.rmtree(base)
    findings: list[str] = []
    notes: list[str] = []

    for name, spec in GRAPHS.items():
        if args.only and name != args.only:
            continue
        root = build_sandbox(base / name)
        project = "topo"
        write_ledger(root, project, spec["graph"], spec["insert_order"], COMPLETED_IDS[name])

        code, out, err = run_ready(root, project)
        actual = parse_ready(out)
        expect = spec["expect"]
        insert_result = [i for i in spec["insert_order"] if i in set(expect)]

        print(f"\n{'=' * 70}")
        print(f"=== 图: {name} — {spec['purpose']} ===")
        print(f"{'=' * 70}")
        for ident in spec["insert_order"]:
            deps, team, title = spec["graph"][ident]
            state = "completed" if ident in COMPLETED_IDS[name] else "pending"
            print(f"    {ident:6} [{team:12}] {state:10} depends_on={deps}")
        print(f"\n--- ready | exit={code}")
        print(f"    stdout 原文: {out.strip()!r}")
        if err.strip():
            print(f"    stderr: {err.strip()!r}")

        print(f"\n--- 顺序判定 ---")
        print(f"    期望（按完整图深度）: {expect}")
        print(f"    实际输出顺序        : {actual}")
        print(f"    若为退化实现(插入序): {insert_result}")

        if code != 0:
            findings.append(f"[{name}] ready exit={code}，非 0（期望 0）")
            if err.strip():
                findings.append(f"[{name}] stderr: {err.strip()[:200]}")
        elif actual == expect:
            print(f"    PASS: 输出按完整图拓扑深度排列")
        elif actual == insert_result:
            print(f"    FAIL: 输出退化为插入序 —— 未实现拓扑排序（PRD §3.3 C-2 反例）")
            findings.append(f"[{name}] 输出退化为插入序 {actual}，期望深度序 {expect}")
        else:
            print(f"    FAIL: 输出顺序既非深度序也非插入序（需人工核查）")
            findings.append(f"[{name}] 输出顺序异常: {actual}")

        if set(actual) != set(expect):
            findings.append(f"[{name}] 候选集合不一致: 实际 {set(actual)} 期望 {set(expect)}")

        # 可重现性：连续 3 次输出必须逐字节相同
        runs = [run_ready(root, project)[1] for _ in range(3)]
        if len(set(runs)) != 1:
            findings.append(f"[{name}] 连续 3 次 ready 输出不一致（稳定性违反 PRD §3.3 C-3）")
            print(f"    FAIL: 稳定性 —— 3 次输出不一致")
        else:
            print(f"    PASS: 连续 3 次 ready 输出逐字节相同 (sha256={hashlib.sha256(runs[0].encode()).hexdigest()[:16]})")

        # 行格式契约 K-6
        import re
        for line in out.splitlines():
            if line.strip() and not re.match(r"^[\w-]+ \[[\w-]+\] .+$", line.strip()):
                findings.append(f"[{name}] 行格式违反 K-6: {line!r}")

        shutil.rmtree(root, ignore_errors=True)

    print(f"\n{'=' * 70}")
    print("=== 拓扑排序断言台结论 ===")
    print(f"{'=' * 70}")
    if findings:
        print("判定失败：")
        for f in findings:
            print(f"    FAIL: {f}")
        return 1
    print("    PASS: 全部图按完整图拓扑深度排列，稳定性与行格式契约均满足")
    for n in notes:
        print(f"    NOTE: {n}")
    shutil.rmtree(base, ignore_errors=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

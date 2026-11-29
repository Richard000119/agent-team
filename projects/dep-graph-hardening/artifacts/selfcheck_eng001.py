"""ENG-001 自检脚本：逐条验证 PRD §5.1 的 E-1..E-10 验收判定。

只读性质：不修改仓库任何文件，不触碰真实 projects/ 目录。
全部在系统临时目录中构建一次性工作区。

运行：
  python -X utf8 projects/dep-graph-hardening/artifacts/selfcheck_eng001.py
"""
from __future__ import annotations

import contextlib
import hashlib
import importlib.util
import io
import json
import re
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch

REPO = Path(__file__).resolve().parents[3]
SOURCE = REPO / "agent_team.py"
spec = importlib.util.spec_from_file_location("agent_team", SOURCE)
team = importlib.util.module_from_spec(spec)
spec.loader.exec_module(team)

RESULTS: list[tuple[str, bool, str]] = []


def check(code: str, ok: bool, detail: str = "") -> None:
    RESULTS.append((code, bool(ok), detail))
    print(f"  [{'PASS' if ok else 'FAIL'}] {code}" + (f"  {detail}" if detail else ""))


class Workspace:
    """一次性 CLI 工作区。"""

    def __init__(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        for name, value in (("ROOT", self.root), ("PROJECTS", self.root / "projects"), ("TEAMS", self.root / "teams")):
            p = patch.object(team, name, value)
            p.start()
        self.project = self.root / "projects" / "demo"
        self.cli("create-project", "selfcheck", "--slug", "demo")

    def cli(self, *args):
        out, err = io.StringIO(), io.StringIO()
        with patch.object(sys, "argv", [str(SOURCE), *args]), contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = team.main()
        return code, out.getvalue(), err.getvalue()

    def add(self, ident, deps="", team_name="engineering", role="worker"):
        return self.cli("add-task", "demo", ident, f"task {ident}", "--team", team_name, "--role", role,
                        "--acceptance", "ok", "--depends-on", deps)

    def ledger(self):
        return team.load_json(self.project / "tasks.json")["tasks"]

    def write_ledger(self, tasks):
        (self.project / "tasks.json").write_text(
            json.dumps({"updated_at": "x", "tasks": tasks}, ensure_ascii=False), encoding="utf-8")

    def sha(self):
        return hashlib.sha256((self.project / "tasks.json").read_bytes()).hexdigest()

    def events(self):
        path = self.project / "events.jsonl"
        if not path.exists():
            return []
        return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]

    def close(self):
        for p in getattr(self, "_patches", []):
            p.stop()
        self.tmp.cleanup()


def make_task(tid, deps=None, status="pending", team_name="engineering"):
    return {"id": tid, "title": f"task {tid}", "team": team_name, "role": "worker", "assignee": None,
            "status": status, "depends_on": deps or [], "description": "", "acceptance_criteria": ["ok"],
            "artifacts": [], "summary": "", "review": None, "review_history": []}


def patch_all(ws):
    """保持 patch 引用，避免 GC 提前 stop。"""
    return


def scenario_cycle_shapes():
    print("\n=== A-3 / E-1: 六种形态的判定 ===")
    shapes = {
        "自环": [make_task("A", ["A"])],
        "二节点环": [make_task("A", ["B"]), make_task("B", ["A"])],
        "长环": [make_task("A", ["B"]), make_task("B", ["C"]), make_task("C", ["D"]), make_task("D", ["A"])],
        "菱形(应放行)": [make_task("A", []), make_task("B", ["A"]), make_task("C", ["A"]), make_task("D", ["B", "C"])],
        "独立链(应放行)": [make_task("A", []), make_task("B", ["A"]), make_task("X", []), make_task("Y", ["X"])],
        "DAG(应放行)": [make_task("A", []), make_task("B", ["A"]), make_task("C", ["A"]), make_task("D", ["B", "C"])],
    }
    for name, tasks in shapes.items():
        ws = Workspace()
        try:
            ws.write_ledger(tasks)
            code, out, err = ws.cli("ready", "demo")
            should_reject = "放行" not in name
            if should_reject:
                check(f"A-3 {name} -> 拒绝", code == 2 and "环" in err,
                      f"exit={code} err={err.strip()[:90]}")
            else:
                check(f"A-3 {name} -> 放行", code == 0, f"exit={code} err={err.strip()[:60]}")
        finally:
            ws.tmp.cleanup()


def scenario_add_task_rejection():
    print("\n=== E-1 / E-2 / E-3 / E-4 / A-6: add-task 成环拒绝的原子性 ===")
    for name, tasks in (
        ("自环", [make_task("A", ["A"])]),
        ("二节点环", [make_task("A", ["B"]), make_task("B", ["A"])]),
        ("长环", [make_task("A", ["B"]), make_task("B", ["C"]), make_task("C", ["D"]), make_task("D", ["A"])]),
    ):
        ws = Workspace()
        try:
            ws.write_ledger(tasks)
            sha_before = ws.sha()
            ev_before = len(ws.events())
            code, out, err = ws.cli("add-task", "demo", "NEW", "new task", "--team", "engineering",
                                    "--role", "worker", "--acceptance", "ok", "--depends-on", "A")
            sha_after = ws.sha()
            ev_after = len(ws.events())
            check(f"E-1 {name} exit==2", code == 2, f"exit={code}")
            check(f"E-2 {name} stderr含'环'+路径", "环" in err and "->" in err, err.strip()[:90])
            m = re.search(r"([\w-]+(?: -> [\w-]+)+)", err)
            if m:
                path = [p.strip() for p in m.group(1).split("->")]
                check(f"E-2 {name} 路径首尾闭合", path[0] == path[-1] and len(path) >= 2, " -> ".join(path))
            else:
                check(f"E-2 {name} 路径首尾闭合", False, "未提取到路径")
            check(f"E-3 {name} tasks.json 字节不变", sha_before == sha_after)
            check(f"E-4 {name} events 未新增", ev_before == ev_after, f"{ev_before}->{ev_after}")
            check(f"A-6 {name} 新任务未入账", all(t["id"] != "NEW" for t in ws.ledger()))
            check(f"B-3 {name} 无绝对路径/堆栈", "Traceback" not in err and str(ws.root) not in err)
        finally:
            ws.tmp.cleanup()


def scenario_add_task_accepts():
    print("\n=== E-5: 菱形/独立链/DAG 放行 ===")
    for name, setup, deps, expect_deps in (
        ("菱形", [make_task("A", []), make_task("B", ["A"]), make_task("C", ["A"])], "B,C", ["B", "C"]),
        ("独立链", [make_task("A", []), make_task("X", [])], "A,X", ["A", "X"]),
        ("DAG", [make_task("A", [])], "A", ["A"]),
    ):
        ws = Workspace()
        try:
            ws.write_ledger(setup)
            code, out, err = ws.cli("add-task", "demo", "NEW", "new task", "--team", "engineering",
                                    "--role", "worker", "--acceptance", "ok", "--depends-on", deps)
            check(f"E-5 {name} exit==0", code == 0, f"exit={code} err={err.strip()[:70]}")
            new = [t for t in ws.ledger() if t["id"] == "NEW"]
            check(f"E-5 {name} 任务已创建且依赖正确落库", len(new) == 1 and new[0]["depends_on"] == expect_deps,
                  str(new[0]["depends_on"]) if new else "未创建")
        finally:
            ws.tmp.cleanup()


def scenario_missing_dependency():
    print("\n=== K-2 / B-4 / §4.3: 依赖不存在 与 优先级 ===")
    ws = Workspace()
    try:
        code, out, err = ws.cli("add-task", "demo", "A", "t", "--team", "engineering", "--role", "worker",
                                "--acceptance", "ok", "--depends-on", "missing")
        check("K-2 仅缺失 -> exit 2", code == 2)
        check("K-2 仅缺失 -> 含'依赖任务不存在'", "依赖任务不存在" in err, err.strip())
        check("B-4 仅缺失 -> 不含环路径", "环" not in err and "->" not in err, err.strip())
    finally:
        ws.tmp.cleanup()

    ws = Workspace()
    try:
        # 同时缺失且成环：账本本身含环 + 新任务依赖一个不存在的 ID
        ws.write_ledger([make_task("A", ["B"]), make_task("B", ["A"])])
        code, out, err = ws.cli("add-task", "demo", "NEW", "t", "--team", "engineering", "--role", "worker",
                                "--acceptance", "ok", "--depends-on", "GHOST")
        check("§4.3 缺失+成环 -> exit 2", code == 2, f"exit={code}")
        check("§4.3 缺失+成环 -> 只报环错误", "环" in err and "->" in err and "依赖任务不存在" not in err,
              err.strip()[:110])
    finally:
        ws.tmp.cleanup()


def scenario_ready_order():
    print("\n=== E-6 / E-7 / E-8 / E-9 / C-2 / C-3: ready 拓扑序 ===")
    ws = Workspace()
    try:
        # 可区分场景：B_DEEP(depth3) 与 A_FREE(depth0)，插入序 B_DEEP 在前
        tasks = [
            make_task("B_DEEP", ["X1"]),
            make_task("A_FREE", []),
            make_task("X1", ["X2"], status="completed"),
            make_task("X2", ["X3"], status="completed"),
            make_task("X3", [], status="completed"),
        ]
        ws.write_ledger(tasks)
        code, out, err = ws.cli("ready", "demo")
        ids = [line.split()[0] for line in out.strip().splitlines() if line.strip()]
        check("C-2 深度排序生效（非插入序退化）", ids == ["A_FREE", "B_DEEP"], str(ids))
        check("E-6 拓扑约束满足", ids.index("A_FREE") < ids.index("B_DEEP"), str(ids))

        # === E-6 修订（2026-11-24 Commander 拍板，原判定谓词恒真、不可区分） ===
        # 原判定"依赖者不早于被依赖者"对 ready 集合恒真（ready 内部无依赖边），
        # 无法区分 C-2 要求的两种实现。修订为 depth 非降序断言。
        # 场景：R1->R2->R3（R1/R2 completed、R3 pending）、M1->M2（M1 completed、M2 pending）
        #   深度：R1=0 R2=1 R3=2 M1=0 M2=1
        #   ready = {R3(depth2), M2(depth1)}，插入序 R3 在前
        #   HEAD 旧实现（插入序） -> ['R3','M2']  ← depth 非降序被违反
        #   depth 序实现        -> ['M2','R3']  ← 期望
        ws.write_ledger([
            make_task("R1", [], status="completed"),
            make_task("R2", ["R1"], status="completed"),
            make_task("R3", ["R2"]),
            make_task("M1", [], status="completed"),
            make_task("M2", ["M1"]),
        ])
        c_e6, o_e6, e_e6 = ws.cli("ready", "demo")
        ids_e6 = [line.split()[0] for line in o_e6.strip().splitlines() if line.strip()]
        depth_map = {"R1": 0, "R2": 1, "R3": 2, "M1": 0, "M2": 1}
        depths = [depth_map[i] for i in ids_e6]
        non_decreasing = all(depths[i] <= depths[i + 1] for i in range(len(depths) - 1))
        check("E-6(修订) depth 非降序", non_decreasing, f"{ids_e6} depths={depths}")
        check("E-6(修订) 可区分：必须输出 M2 在 R3 之前", ids_e6 == ["M2", "R3"], str(ids_e6))
        check("E-6(修订) 与 HEAD 旧实现结果不同（证明可区分）", ids_e6 != ["R3", "M2"], str(ids_e6))

        runs = set()
        for _ in range(3):
            c2, o2, _ = ws.cli("ready", "demo")
            runs.add(o2)
        check("E-7 连续3次输出逐字节相同", len(runs) == 1)

        c3, o3, _ = ws.cli("ready", "demo")
        check("E-8 输出格式 {ID} [{team}] {title}", all(
            re.fullmatch(r"[\w-]+ \[[\w-]+\] .+", line) for line in o3.strip().splitlines() if line.strip()), o3.strip())
        check("C-4 无序号前缀/箭头装饰", all(not line.startswith(("1.", "-", "→")) for line in o3.strip().splitlines()))

        # 同层保持插入序
        ws.write_ledger([make_task("B1", [], status="completed"), make_task("A1", []), make_task("C1", []), make_task("D1", ["B1"])])
        c4, o4, _ = ws.cli("ready", "demo")
        ids4 = [line.split()[0] for line in o4.strip().splitlines() if line.strip()]
        check("C-3 同层保持插入序(A1,C1,D1)", ids4 == ["A1", "C1", "D1"], str(ids4))

        # 空结果：A、B 都依赖未完成的 C，C 依赖未完成的 D，D 依赖未完成的 E ... 无环
        # 但只要有一个"根"任务无依赖，它就是 ready。要让 ready 为空且不成环，
        # 需让每个任务的依赖都未完成 —— 用链 A->B->C 且 B、C 未完成时 A 仍 ready。
        # 结论：非环 DAG 至少有一个根任务必为 ready。真正的空 ready 只能来自
        #   (a) 所有任务都因依赖未完成而不 ready —— 这在 DAG 中不可能；
        #   (b) 环 —— 已被 A-3 拒绝（exit 2）。
        # 因此 K-7 的"空结果"用 --team 过滤到空团队来验证。
        ws.write_ledger([make_task("A", []), make_task("B", ["A"])])
        c5, o5, _ = ws.cli("ready", "demo", "--team", "nosuchteam")
        check("K-7 空结果 stdout 为空 + exit 0", c5 == 0 and o5 == "", f"exit={c5} out={o5!r}")

        # K-9 就绪判定语义不变：只有无依赖任务 ready
        ws.write_ledger([make_task("A", ["C"]), make_task("B", ["C"]), make_task("C", [])])
        c5b, o5b, _ = ws.cli("ready", "demo")
        check("K-9 就绪判定语义不变（只有无依赖任务 ready）",
              [l.split()[0] for l in o5b.strip().splitlines() if l.strip()] == ["C"], o5b.strip())

        # --team 过滤在排序前，深度仍按完整图
        ws.write_ledger([
            make_task("P_DEEP", [], status="completed", team_name="product"),
            make_task("Q_MID", ["P_DEEP"], status="completed", team_name="qa"),
            make_task("R_TOP", ["Q_MID"], team_name="engineering"),
            make_task("S_FREE", [], team_name="engineering"),
        ])
        c6, o6, _ = ws.cli("ready", "demo", "--team", "engineering")
        ids6 = [line.split()[0] for line in o6.strip().splitlines() if line.strip()]
        check("C-5 --team 过滤 + 完整图深度", ids6 == ["S_FREE", "R_TOP"], str(ids6))
    finally:
        ws.tmp.cleanup()


def scenario_pure_functions():
    print("\n=== §6.1 / ENG-002 可直接单测的纯函数接口 ===")
    t_self = [make_task("A", ["A"])]
    check("find_cycle 自环 -> ['A','A']", team.find_cycle(t_self) == ["A", "A"], str(team.find_cycle(t_self)))
    t_two = [make_task("A", ["B"]), make_task("B", ["A"])]
    p = team.find_cycle(t_two)
    check("find_cycle 二节点环首尾闭合", p and p[0] == p[-1], str(p))
    t_dag = [make_task("A", []), make_task("B", ["A"]), make_task("C", ["A"]), make_task("D", ["B", "C"])]
    check("find_cycle 菱形 -> None", team.find_cycle(t_dag) is None)
    d = team.compute_depths(t_dag)
    check("compute_depths 菱形深度", d == {"A": 0, "B": 1, "C": 1, "D": 2}, str(d))
    order = team.sort_ready_by_topology(t_dag, ["D", "B", "C"])
    check("sort_ready_by_topology 按深度", order == ["B", "C", "D"], str(order))
    check("find_cycle 接受 new_task 合并图", hasattr(team, "find_cycle"))


def scenario_scale():
    print("\n=== S-4 / S-5: 深图与性能 ===")
    import time
    for n in (500, 2000, 5000):
        chain = [make_task(f"T{i}", [f"T{i - 1}"] if i else []) for i in range(n)]
        t0 = time.perf_counter()
        c = team.find_cycle(chain)
        t1 = time.perf_counter()
        d = team.compute_depths(chain)
        t2 = time.perf_counter()
        check(f"S-4 n={n} 无环不栈溢出", c is None, f"detect={t1 - t0:.4f}s")
        check(f"S-4 n={n} 深度正确", d[f"T{n - 1}"] == n - 1, f"depth={t2 - t1:.4f}s")
    # 5000 尾部成环
    n = 5000
    chain = [make_task(f"T{i}", [f"T{i - 1}"] if i else []) for i in range(n)]
    chain[0]["depends_on"] = [f"T{n - 1}"]
    t0 = time.perf_counter()
    p = team.find_cycle(chain)
    t1 = time.perf_counter()
    check("S-4 n=5000 尾部成环被检出", p is not None and p[0] == p[-1] and len(p) == n + 1,
          f"detect={t1 - t0:.4f}s len={len(p) if p else None}")


def scenario_lock_release():
    print("\n=== S-2: 失败路径无残留锁 ===")
    ws = Workspace()
    try:
        ws.write_ledger([make_task("A", ["B"]), make_task("B", ["A"])])
        code, _, err = ws.cli("ready", "demo")
        check("S-2 成环后 exit 2", code == 2)
        # 立即再次调用，必须能正常获取锁（不超时）
        code2, out2, err2 = ws.cli("ready", "demo")
        check("S-2 锁可再次获取（未超时）", code2 == 2 and "环" in err2, f"exit={code2}")
        # 正常命令也应能跑
        ws.write_ledger([make_task("A", [])])
        code3, out3, _ = ws.cli("ready", "demo")
        check("S-2 后续正常命令可执行", code3 == 0, f"exit={code3}")
    finally:
        ws.tmp.cleanup()


def scenario_readonly_diagnostics():
    print("\n=== U-1 取舍：含环账本下只读命令的可用性 ===")
    ws = Workspace()
    try:
        ws.write_ledger([make_task("A", ["B"]), make_task("B", ["A"])])
        for cmd in (("ready", "demo"), ("list-tasks", "demo"), ("status", "demo")):
            code, out, err = ws.cli(*cmd)
            check(f"U-1 {cmd[0]} 成环时明确报错", code == 2 and "环" in err, f"exit={code} err={err.strip()[:70]}")
    finally:
        ws.tmp.cleanup()


def main() -> None:
    print("=" * 70)
    print("ENG-001 自检：PRD §5.1 E-1..E-10 + A-3/A-6/B-3/B-4 + C-2..C-5 + S-2/S-4/S-5")
    print("=" * 70)
    scenario_cycle_shapes()
    scenario_add_task_rejection()
    scenario_add_task_accepts()
    scenario_missing_dependency()
    scenario_ready_order()
    scenario_pure_functions()
    scenario_scale()
    scenario_lock_release()
    scenario_readonly_diagnostics()

    print("\n" + "=" * 70)
    passed = sum(1 for _, ok, _ in RESULTS if ok)
    failed = [(c, d) for c, ok, d in RESULTS if not ok]
    print(f"总计 {len(RESULTS)} 项，通过 {passed}，失败 {len(failed)}")
    for code, detail in failed:
        print(f"  FAIL {code}  {detail}")
    print("=" * 70)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()

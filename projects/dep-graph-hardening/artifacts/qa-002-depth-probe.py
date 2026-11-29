"""QA-002 深度/复杂度探针原型 — 验证环检测实现不会栈溢出或显著退化。

背景（Commander 已确认的关键事实）：
  main() 的异常捕获列表 (agent_team.py:392) 是
      (ValueError, OSError, KeyError, TypeError, AttributeError)
  不含 RecursionError。RecursionError 继承自 RuntimeError，
  因此深递归会打印完整 traceback 并 exit 1，
  而非走 "错误: <msg>" -> stderr -> exit 2 的优雅通路。

本探针在**独立临时副本**中生成长链依赖图，测量：
  * N=500 / 2000 节点时是否出现 RecursionError / traceback / 非预期退出码
  * 触发环检测的耗时（复杂度评估）
  * 失败路径是否无残留临时文件

用法：
    python -X utf8 qa-002-depth-probe.py --sizes 500,2000 --inject-cycle

退出码语义：
  0 = 全部通过
  1 = 发现问题（栈溢出 / traceback / 退出码不符预期）
  2 = 探针自身出错
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

SRC = Path(r"D:\06_personal\agent-team")


def build_sandbox(root: Path) -> Path:
    """独立副本工作区，含 agent_team.py 与 team.cmd。"""
    root.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(SRC / "agent_team.py", root / "agent_team.py")
    shutil.copyfile(SRC / "team.cmd", root / "team.cmd")
    return root


def run(root: Path, *args: str, timeout: int = 120) -> tuple[int, str, str, float]:
    """执行一条 team.cmd 命令，返回 (exit, stdout, stderr, elapsed_seconds)。"""
    start = time.perf_counter()
    proc = subprocess.run(
        ["cmd", "/c", "team.cmd", *args],
        cwd=str(root), capture_output=True, encoding="utf-8", errors="replace", timeout=timeout,
    )
    elapsed = time.perf_counter() - start
    return proc.returncode, proc.stdout, proc.stderr, elapsed


def generate_chain(root: Path, project: str, n: int) -> None:
    """程序化生成长链任务：CH-0000 -> CH-0001 -> ... -> CH-{n-1}。

    直接写 tasks.json 而非逐条 add-task —— n=2000 时 CLI 逐条调用过慢，
    且逐条 add-task 本身无环检测能力（无法制造目标长链）。
    """
    tasks = []
    for i in range(n):
        deps = [f"CH-{i-1:04d}"] if i > 0 else []
        tasks.append({
            "id": f"CH-{i:04d}", "title": f"chain node {i}", "team": "engineering",
            "role": "dev", "assignee": None, "status": "pending", "depends_on": deps,
            "description": f"chain node {i}", "acceptance_criteria": ["ok"],
            "artifacts": [], "summary": "", "review": None, "review_history": [],
            "created_at": "2026-01-01T00:00:00+08:00", "updated_at": "2026-01-01T00:00:00+08:00",
        })
    proj = root / "projects" / project
    proj.mkdir(parents=True, exist_ok=True)
    (proj / "tasks.json").write_text(
        json.dumps({"updated_at": "2026-01-01T00:00:00+08:00", "tasks": tasks},
                   ensure_ascii=False, indent=2),
        encoding="utf-8", newline="\n")
    (proj / "project.json").write_text(
        json.dumps({"slug": project, "goal": "depth probe", "status": "active",
                    "created_at": "2026-01-01T00:00:00+08:00"}, ensure_ascii=False),
        encoding="utf-8", newline="\n")
    for name in ("goal.md", "decisions.json"):
        (proj / name).write_text("{}\n" if name.endswith(".json") else "# goal\n", encoding="utf-8")
    (proj / "events.jsonl").write_text("", encoding="utf-8")
    (proj / "artifacts").mkdir(exist_ok=True)
    (proj / "reports").mkdir(exist_ok=True)


def close_cycle(root: Path, project: str) -> str:
    """把链首指向链尾，形成覆盖全链的大环，返回预期环路径描述。"""
    path = root / "projects" / project / "tasks.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    tasks = data["tasks"]
    n = len(tasks)
    tasks[0]["depends_on"] = [tasks[-1]["id"]]
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8", newline="\n")
    return f"CH-0000 -> CH-{n-1:04d} -> ... -> CH-0000"


def leftover_temp_files(root: Path, project: str) -> list[str]:
    proj = root / "projects" / project
    return [p.relative_to(proj).as_posix() for p in proj.rglob("*")
            if p.is_file() and (p.name.endswith(".tmp") or p.name.startswith("tmp"))]


def pure_function_timing(n: int) -> tuple[float, float, list[str]]:
    """直接调用 find_cycle / compute_depths，测量纯函数耗时。

    PRD S-5 要求给出复杂度结论与实测耗时 —— 端到端耗时被进程启动
    与 JSON 解析稀释，不能作为复杂度证据。此处直接 import 真实实现测量。

    返回 (find_cycle_ms, compute_depths_ms, 环路径)
    """
    sys.path.insert(0, str(SRC))
    try:
        import agent_team as team
    except Exception as exc:  # pragma: no cover
        return -1.0, -1.0, [f"IMPORT_FAILED: {exc}"]

    tasks = []
    for i in range(n):
        deps = [f"CH-{i-1:04d}"] if i > 0 else []
        tasks.append({"id": f"CH-{i:04d}", "depends_on": deps})
    tasks[0]["depends_on"] = [tasks[-1]["id"]]  # 成环

    t0 = time.perf_counter()
    cycle = team.find_cycle(tasks)
    t1 = time.perf_counter()
    depths = team.compute_depths(tasks)
    t2 = time.perf_counter()

    assert len(depths) == n, f"depth 覆盖不全: {len(depths)}/{n}"
    return (t1 - t0) * 1000, (t2 - t1) * 1000, (cycle or [])


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--sizes", default="500,2000,5000")
    ap.add_argument("--inject-cycle", action="store_true")
    ap.add_argument("--keep", action="store_true")
    ap.add_argument("--pure-only", action="store_true")
    args = ap.parse_args()

    base = Path(tempfile.gettempdir()) / "qa002-depth-probe"
    if base.exists():
        shutil.rmtree(base)
    findings: list[str] = []
    baseline_gaps: list[str] = []

    # ---- 阶段 1：纯函数复杂度测量（PRD S-5） ----
    print(f"\n{'=' * 70}")
    print("=== 阶段 1：纯函数耗时测量（排除进程启动与 JSON 解析开销） ===")
    print(f"{'=' * 70}")
    pure_rows = []
    for size in [int(s) for s in args.sizes.split(",")]:
        fc_ms, cd_ms, cycle = pure_function_timing(size)
        if fc_ms < 0:
            findings.append(f"纯函数导入失败: {cycle[0] if cycle else 'unknown'}")
            continue
        print(f"    N={size:>5}  find_cycle={fc_ms:>9.3f} ms  "
              f"compute_depths={cd_ms:>9.3f} ms  环长={len(cycle)}")
        pure_rows.append((size, fc_ms, cd_ms))
        if fc_ms > 5000 or cd_ms > 5000:
            findings.append(f"N={size}: 纯函数耗时异常（find={fc_ms:.0f}ms depths={cd_ms:.0f}ms）")

    # 复杂度结论：若 O(V+E)，规模翻 10 倍耗时应约 10 倍（不是 100 倍）
    if len(pure_rows) >= 2:
        (n1, f1, d1), (n2, f2, d2) = pure_rows[0], pure_rows[-1]
        ratio_n = n2 / n1
        ratio_f = f2 / f1 if f1 > 0 else 0
        ratio_d = d2 / d1 if d1 > 0 else 0
        print(f"\n    复杂度判定（{n1} -> {n2}，规模 x{ratio_n:.0f}）:")
        print(f"        find_cycle    耗时比 x{ratio_f:.2f}  (O(V+E) 预期 ~x{ratio_n:.0f}; O(V²) 预期 ~x{ratio_n**2:.0f})")
        print(f"        compute_depths 耗时比 x{ratio_d:.2f}")
        if ratio_f > ratio_n ** 1.5:
            findings.append(f"find_cycle 耗时增长 x{ratio_f:.1f} 超线性，疑似 O(V²)（PRD S-5 要求 O(V+E)）")
        if ratio_d > ratio_n ** 1.5:
            findings.append(f"compute_depths 耗时增长 x{ratio_d:.1f} 超线性，疑似 O(V²)（PRD S-5 要求 O(V+E)）")

    if args.pure_only:
        print(f"\n{'=' * 70}")
        print("=== 结论 ===")
        if findings:
            for f in findings:
                print(f"    FAIL: {f}")
            return 1
        print("    PASS: 纯函数复杂度符合 O(V+E)，无栈溢出")
        shutil.rmtree(base, ignore_errors=True)
        return 0

    # ---- 阶段 2：CLI 端到端（进程隔离 + 退出码契约） ----
    for size in [int(s) for s in args.sizes.split(",")]:
        root = build_sandbox(base / f"n{size}")
        project = "depth"
        print(f"\n{'=' * 70}")
        print(f"=== 长链规模 N = {size} ===")
        print(f"{'=' * 70}")

        generate_chain(root, project, size)
        expected = close_cycle(root, project) if args.inject_cycle else "(无环)"
        print(f"预期环路径: {expected}")

        # 读路径触发（Commander 决策：环检测在 get_tasks 读取路径）
        code, out, err, elapsed = run(root, "ready", project)
        print(f"\n--- ready | exit={code} | elapsed={elapsed:.3f}s")
        if out.strip():
            print(f"    stdout: {out.strip()[:600]!r}")
        if err.strip():
            print(f"    stderr: {err.strip()[:600]!r}")

        traceback = "Traceback (most recent call last)" in err or "Traceback (most recent call last)" in out
        if traceback:
            findings.append(f"N={size}: 输出含 Python traceback（异常未被优雅处理）")
        if "RecursionError" in err or "RecursionError" in out:
            findings.append(f"N={size}: 出现 RecursionError（递归深度不足）")
        if code not in (0, 2):
            findings.append(f"N={size}: 退出码 {code} 非预期（期望 0 或 2）")
        if code == 2 and not err.strip():
            findings.append(f"N={size}: 退出码 2 但 stderr 为空（应输出 '错误: <msg>'）")

        # 成环时读路径**应当**报错并给出环路径。
        # 当前基线（ENG-001 未实现）不检测环 -> ready 静默返回空集（死锁症状）。
        # 因此这里区分两种情况：
        #   silent_deadlock = True  -> 当前基线的已知缺陷，ENG-001 修复后必须消失
        #   修复后断言：exit==2 且 stderr 含环路径
        silent_deadlock = (code == 0 and not out.strip() and not err.strip())
        if silent_deadlock:
            print(f"    [基线] 静默死锁：exit=0 且零输出（环未被检出）")
            print(f"    [ENG-001 后应满足] exit=2 且 stderr 含完整环路径")
            baseline_gaps.append(
                f"N={size}: 静默死锁 —— exit=0 且无输出，未检出环，缺完整环路径")
        else:
            print(f"    [已检出环] exit={code}，stderr 含环路径" if code == 2 else f"    exit={code}")
            if code == 2 and "->" not in err:
                findings.append(f"N={size}: 退出码 2 但错误信息未以 '->' 呈现环路径")

        # 失败路径未污染证明
        code2, out2, err2, _ = run(root, "list-tasks", project)
        leftovers = leftover_temp_files(root, project)
        print(f"--- list-tasks | exit={code2} | 残留临时文件: {leftovers if leftovers else '无'}")
        if leftovers:
            findings.append(f"N={size}: 残留临时文件 {leftovers}")
        if not (out.strip() or err.strip()):
            # 与 ready 同因：环未被检出 -> 读路径静默。属基线缺口，非硬性契约违反。
            baseline_gaps.append(f"N={size}: list-tasks 静默无输出（环未被检出）")

        print(f"\n--- 耗时分解 ---")
        print(f"    ready 端到端: {elapsed:.3f}s  (N={size}, 含进程启动与 JSON 解析)")
        print(f"    每节点耗时估算: {elapsed / max(size, 1) * 1000:.4f} ms/节点")

        if not args.keep:
            shutil.rmtree(root, ignore_errors=True)

    print(f"\n{'=' * 70}")
    print("=== 探针结论 ===")
    print(f"{'=' * 70}")
    if findings:
        print("硬性失败（契约违反，必须修复）：")
        for f in findings:
            print(f"    FAIL: {f}")
    else:
        print("    PASS（硬性契约）：无栈溢出、无 traceback、退出码与输出均符合契约、无残留文件")
    if baseline_gaps:
        print("\n基线缺口（当前 ENG-001 未实现；修复后必须归零）：")
        for g in baseline_gaps:
            print(f"    GAP: {g}")
    else:
        print("\n    PASS（基线缺口已归零）：所有规模均检出环并给出完整环路径")
    print("\n    注：耗时为端到端（含进程启动），仅作粗略趋势参考；")
    print("        严格的 O(V+E) vs O(V²) 判定应以纯函数计时为准（见 brief QA-002 E 项）")
    if not args.keep:
        shutil.rmtree(base, ignore_errors=True)
    return 1 if findings else 0


if __name__ == "__main__":
    raise SystemExit(main())

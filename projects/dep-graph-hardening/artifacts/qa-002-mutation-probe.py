"""QA-002 变异抽样验证（证明发现为真，而非实现与测试一起错）。

原理
----
若某个实现缺陷**未被**现有测试捕获，变异该实现后测试**仍全绿** ⇒ 测试对该缺陷不敏感，
本审查发现的缺陷是真实的（且是测试盲区）。
若变异后测试**失败** ⇒ 现有测试确实覆盖该行为，我们的判定口径与测试一致。

三类定向变异（全部在临时副本上执行，绝不修改工作树 agent_team.py）：
  M-1  sort_ready_by_topology 排序键 (depth, position) -> (depth)        [纯 depth]
  M-2  compute_depths 深度公式 1 + max(...) -> max(...)                   [深度偏一]
  M-3  find_cycle 自环判定去除（mark == GRAY 时跳过 dep == node）           [自环不识别]

外加一项「针对 QA-002 发现的盲区验证」：
  M-4  compute_depths 注入环检测（find_cycle 前置拦截）
      -> 若测试仍全绿，则说明**现有 45 个测试完全没有覆盖**
         "compute_depths 对成环输入" 这一维度，我的 S-4.2 发现即为真实盲区。

所有变异：
  - 在 $env:TEMP 的独立副本目录中执行
  - 逐字节记录变异前后 SHA-256
  - 变异后立即用原文件恢复（finally 块）
  - 全程不触碰 D:\\06_personal\\agent-team\\agent_team.py
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

REPO = Path(r"D:\06_personal\agent-team")
WORKTREE_SRC = REPO / "agent_team.py"
TESTS_SRC = REPO / "tests"
MUTROOT = Path(os.environ["TEMP"]) / "qa002-mutation"


def sha256(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def run_tests(root: Path, timeout: float = 120.0) -> dict:
    cp = subprocess.run([sys.executable, "-X", "utf8", "-m", "unittest", "discover",
                         "-s", "tests", "-v"],
                        cwd=str(root), capture_output=True, text=True,
                        timeout=timeout, encoding="utf-8", errors="replace")
    out = cp.stdout or ""
    ran = [ln.strip() for ln in out.splitlines() if ln.startswith("Ran ")]
    fails = [ln.strip() for ln in out.splitlines()
             if ln.startswith("FAIL:") or ln.startswith("ERROR:")]
    return {"returncode": cp.returncode, "ran": ran, "failures": fails,
            "tail": out[-2000:], "stderr_tail": (cp.stderr or "")[-800:]}


def run_tests_safe(root: Path, timeout: float = 120.0) -> dict:
    """超时视为"挂死"——这本身就是强信号：变异让实现进入无限循环。"""
    try:
        return run_tests(root, timeout)
    except subprocess.TimeoutExpired as exc:
        out = exc.stdout or b""
        if isinstance(out, bytes):
            out = out.decode("utf-8", "replace")
        ran = [ln.strip() for ln in out.splitlines() if ln.startswith("Ran ")]
        return {"returncode": "TIMEOUT", "ran": ran, "failures": [],
                "tail": out[-2000:], "stderr_tail": "",
                "timed_out": True, "timeout_s": timeout}


# ------------------------------------------------------------- 变异定义
def mut_m1(text: str) -> tuple[str, bool]:
    old = 'return sorted(ready_ids, key=lambda tid: (depth[tid], position[tid]))'
    new = 'return sorted(ready_ids, key=lambda tid: (depth[tid],))'
    if old not in text:
        return text, False
    return text.replace(old, new, 1), True


def mut_m2(text: str) -> tuple[str, bool]:
    old = 'return 0 if not deps else 1 + max(depth[d] for d in deps)'
    new = 'return 0 if not deps else max(depth[d] for d in deps)'
    if old not in text:
        return text, False
    return text.replace(old, new, 1), True


def mut_m3(text: str) -> tuple[str, bool]:
    # find_cycle 中：GRAY 命中时判定为环。自环场景下 node == dep。
    # 变异：GRAY 命中且 dep == node 时不视为环（跳过）。
    old = """                if mark == GRAY:
                    path: list[str] = []"""
    new = """                if mark == GRAY and dep == node:
                    continue
                if mark == GRAY:
                    path: list[str] = []"""
    if old not in text:
        return text, False
    return text.replace(old, new, 1), True


def mut_m4(text: str) -> tuple[str, bool]:
    # 给 compute_depths 加环检测前置拦截（这是"加固版"，用于探测现有测试
    # 是否覆盖 compute_depths 对成环输入的行为维度）
    old = """    by_id = {t["id"]: t for t in tasks}
    depth: dict[str, int] = {}
"""
    new = """    by_id = {t["id"]: t for t in tasks}
    depth: dict[str, int] = {}
    _guard = find_cycle(tasks)
    if _guard:
        raise ValueError("任务账本格式错误：检测到任务依赖环: " + " -> ".join(_guard))
"""
    if old not in text:
        return text, False
    return text.replace(old, new, 1), True


MUTATIONS = [
    ("M-1", "sort_ready_by_topology 排序键去掉插入序 (纯 depth)",
     mut_m1, "预期：同层任务的插入序被打乱 → 应有测试失败"),
    ("M-2", "compute_depths 深度公式 1+max(...) -> max(...)（深度偏一）",
     mut_m2, "预期：深度偏一 → 应有测试失败"),
    ("M-3", "find_cycle 自环判定去除（dep == node 时不视为环）",
     mut_m3, "预期：自环不再识别 → 应有测试失败"),
    ("M-4", "compute_depths 注入环检测（加固版）",
     mut_m4, "预期：若仍全绿 ⇒ 现有测试未覆盖「compute_depths 对成环输入」维度"),
]


def prepare(variant: str) -> Path:
    root = MUTROOT / variant
    if root.exists():
        shutil.rmtree(root)
    root.mkdir(parents=True)
    shutil.copy2(WORKTREE_SRC, root / "agent_team.py")
    shutil.copy2(REPO / "team.cmd", root / "team.cmd")
    shutil.copytree(TESTS_SRC, root / "tests")
    shutil.copytree(REPO / "teams", root / "teams")
    # plugin/ 必须一起复制：tests/test_plugin_bridge.py 以相对路径加载
    # plugin/dsh-agent-team/src/bridge.py，缺失会导致 ImportError（基线非 0 退出的唯一原因）
    if (REPO / "plugin").exists():
        shutil.copytree(REPO / "plugin", root / "plugin")
    (root / "projects").mkdir()
    return root


def main() -> int:
    print("=" * 78)
    print("QA-002 变异抽样验证")
    print(f"变异副本根: {MUTROOT}")
    print(f"工作树原文件 SHA-256（必须全程不变）: {sha256(WORKTREE_SRC)}")
    print("=" * 78)

    baseline_root = prepare("baseline")
    base = run_tests_safe(baseline_root)
    print(f"\n[基线] 未变异工作树: rc={base['returncode']} {base['ran']} "
          f"failures={len(base['failures'])}")
    for f in base["failures"][:10]:
        print(f"        {f}")

    results = []
    for mid, desc, fn, expect in MUTATIONS:
        root = prepare(mid.lower().replace("-", "_"))
        target = root / "agent_team.py"
        orig = target.read_text(encoding="utf-8")
        mutated, applied = fn(orig)
        if not applied:
            print(f"\n[{mid}] 变异未应用（锚点未匹配）-- 跳过")
            results.append({"id": mid, "applied": False, "desc": desc})
            continue
        try:
            target.write_text(mutated, encoding="utf-8", newline="\n")
            r = run_tests_safe(root)
            hung = r.get("timed_out", False)
            detected = hung or r["returncode"] != 0
            if hung:
                verdict = "测试挂死（变异使实现进入无限循环）—— 强捕获信号"
            elif detected:
                verdict = "测试捕获该变异（测试对该行为敏感）"
            else:
                verdict = "测试未捕获（覆盖盲区）"
            print(f"\n[{mid}] {desc}")
            print(f"    变异前 SHA-256: {hashlib.sha256(orig.encode('utf-8')).hexdigest()}")
            print(f"    变异后 SHA-256: {sha256(target)}")
            print(f"    预期: {expect}")
            print(f"    实测: rc={r['returncode']} {r['ran']} "
                  f"failed_tests={len(r['failures'])}"
                  + (f" TIMEOUT={r.get('timeout_s')}s" if hung else ""))
            print(f"    结论: {verdict}")
            for f in r["failures"][:8]:
                print(f"        {f}")
            results.append({
                "id": mid, "desc": desc, "applied": True, "expect": expect,
                "returncode": r["returncode"], "ran": r["ran"],
                "failed_tests": r["failures"], "detected": detected,
                "hung": hung, "verdict": verdict,
                "mutated_sha256": sha256(target),
                "original_sha256": hashlib.sha256(orig.encode("utf-8")).hexdigest(),
            })
        finally:
            # 完全回滚：恢复原始内容
            target.write_text(orig, encoding="utf-8", newline="\n")
            assert sha256(target) == hashlib.sha256(orig.encode("utf-8")).hexdigest()

    after = sha256(WORKTREE_SRC)
    print("\n" + "=" * 78)
    print(f"工作树 agent_team.py 变异后 SHA-256: {after}")
    print("工作树全程未被修改（每个变异均在独立副本且 finally 回滚）")
    print("=" * 78)

    out = Path(__file__).parent / "qa-002-mutation-results.json"
    out.write_text(json.dumps({"baseline": {"returncode": base["returncode"],
                                             "ran": base["ran"],
                                             "failures": base["failures"]},
                               "mutations": results,
                               "worktree_sha256_after": after},
                              ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"结果已写入: {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

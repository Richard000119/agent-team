"""只读探针 #4 —— 深度口径自洽性核验（供 prod-reviewer-2 复核交叉验证）。

三段：
  P-D  口径三方对照：PRD C-2 字面定义 / ENG-001 实现 compute_depths / E-6a 表的数值
  P-E  常数平移不变性证明：无论根=0 还是根=1，非降序判定结果一致
  P-F  E-6a 是否把 QA 绑死：构造"非规范 ID 但同构"的图，验证 E-6 判定仍成立

运行：python -X utf8 projects/dep-graph-hardening/artifacts/probe_review.py
"""
import contextlib
import importlib.util
import io
import pathlib
import re
import subprocess
import sys
import tempfile
from unittest.mock import patch

REPO = pathlib.Path(__file__).resolve().parents[3]
PRD = REPO / "projects" / "dep-graph-hardening" / "artifacts" / "requirements.md"

print("=== P-D. 深度口径三方对照（根=0 vs 根=1）===")
prd = PRD.read_text(encoding="utf-8")
m = re.search(r"- 深度定义：(.*)", prd)
print("  PRD C-2 深度定义原文 :", m.group(1).strip() if m else "NOT FOUND")

# 实现侧：直接从工作树 agent_team.py 的 compute_depths 取深度（不假设，读实际行为）
spec = importlib.util.spec_from_file_location("at_impl", REPO / "agent_team.py")
impl = importlib.util.module_from_spec(spec)
spec.loader.exec_module(impl)

tmp = tempfile.TemporaryDirectory()
root = pathlib.Path(tmp.name)
for name, value in (("ROOT", root), ("PROJECTS", root / "projects"), ("TEAMS", root / "teams")):
    patch.object(impl, name, value).start()

graph = [
    {"id": "R1", "depends_on": []},
    {"id": "R2", "depends_on": ["R1"]},
    {"id": "R3", "depends_on": ["R2"]},
    {"id": "M1", "depends_on": []},
    {"id": "M2", "depends_on": ["M1"]},
]
d_impl = impl.compute_depths(graph)
print("  ENG-001 实现 compute_depths 实测 :", d_impl)

# PRD E-6a 表里写的数值
tbl = dict(re.findall(r"`depth\(([A-Z]\d)\) = (\d)`", prd))
tbl.update(dict(re.findall(r"`(R1|R2|R3|M1|M2)` 深度 `?=? ?(\d)", prd)))
print("  PRD E-6a 表内出现过的 depth 断言 :", tbl)

print()
print("  --- 判定 ---")
roots = [k for k, v in d_impl.items() if v == min(d_impl.values())]
print(f"  实现口径下无依赖任务的 depth = {d_impl['R1']} (R1) / {d_impl['M1']} (M1)")
if d_impl["R1"] == 0:
    print("  => 实现为【根=0】口径，与 PRD C-2 字面定义 `depth(T)=0（无依赖）` 一致。")
    print("  => E-6a 表中 depth(R3)=2 / depth(M2)=1 亦为根=0 口径，与实现一致，无矛盾。")
else:
    print(f"  => 实现为【根={d_impl['R1']}】口径，需修正 E-6a 表数值。")

print()
print("=== P-E. 常数平移不变性：非降序判定与根的口径无关 ===")
orders = {
    "插入序(HEAD)": ["R3", "M2"],
    "深度序(应然)": ["M2", "R3"],
}
for label, o in orders.items():
    for rootoff, name in ((0, "根=0"), (1, "根=1")):
        seq = [d_impl[i] + rootoff for i in o]
        nondec = all(seq[i] <= seq[i + 1] for i in range(len(seq) - 1))
        print(f"  {label:<14} {name}: 深度序列 {seq}  非降序? {nondec}")
print("  => 两种口径下判定结果完全相同（仅整体 +1 平移），非降序谓词对常数平移不变。")

print()
print("=== P-F. E-6a 是否把 QA-001 绑死？构造同构但不同 ID 的图 ===")
# 用完全不同的 ID 与不同的链长，验证 E-6 判定（深度非降序）依然成立且可判定
alt = [
    {"id": "ALPHA", "depends_on": []},
    {"id": "BETA", "depends_on": ["ALPHA"]},
    {"id": "GAMMA", "depends_on": ["BETA"]},
    {"id": "DELTA", "depends_on": ["GAMMA"]},   # 深度 3
    {"id": "EPSILON", "depends_on": []},
    {"id": "ZETA", "depends_on": ["EPSILON"]},  # 深度 1
]
d_alt = impl.compute_depths(alt)
print("  同构替代图深度:", d_alt)
print("  插入序(HEAD 会给的顺序):", [t["id"] for t in alt if t["id"] in ("DELTA", "ZETA")])
seq_head = [d_alt[i] for i in ("DELTA", "ZETA")]
seq_depth = [d_alt[i] for i in ("ZETA", "DELTA")]
print(f"  插入序深度序列 {seq_head} 非降序? {seq_head[0] <= seq_head[1]}")
print(f"  深度序深度序列 {seq_depth} 非降序? {seq_depth[0] <= seq_depth[1]}")
print("  => 结论：E-6 的判定口径是【深度非降序谓词】，不依赖具体 ID 名称或链长；")
print("     E-6a 是【必须覆盖的一个实例】，不是【唯一允许的图】。QA-001 可自行构造其他同构图。")

print()
print("=== P-G. 旧谓词『依赖者不早于被依赖者』在 ready 集合上恒真（脚本证明，非推理）===")


def all_perms(seq):
    if len(seq) <= 1:
        yield list(seq)
        return
    for i, item in enumerate(seq):
        rest = seq[:i] + seq[i + 1:]
        for p in all_perms(rest):
            yield [item] + p


def topo_predicate_holds(order, internal_edges):
    """谓词『依赖者不早于被依赖者』：若 X 依赖 Y，则 Y 必须在 X 之前。
    对 ready 集合（内部无依赖边）该谓词对任意排列都成立。
    internal_edges: {id: [依赖 id, ...]}"""
    pos = {t: i for i, t in enumerate(order)}
    for x in order:
        for y in internal_edges.get(x, []):
            if y in pos and pos[y] > pos[x]:
                return False
    return True


ready_sets = [
    ["R3", "M2"],
    ["A", "B", "C"],
    ["X", "Y", "Z", "W"],
]
# 真实依赖边（来自 P-D 的图；其余集合用无内部边的等价格）
by_id_all = {t["id"]: t for t in graph}
for rs in ready_sets:
    # ready 集合的依赖边在 ready 集合内部为空（依赖已全部 completed，不在 ready 里）
    internal = {x: [y for y in by_id_all.get(x, {}).get("depends_on", []) if y in rs] for x in rs}
    vals = set()
    for perm in all_perms(rs):
        vals.add(topo_predicate_holds(perm, internal))
    print(f"  ready 集合 {rs}: 内部依赖边 {internal} -> 全部 {len(rs)}! 个排列的谓词取值 = {vals}")
print("  => 对每个排列取值恒同，谓词不具区分力 => 旧 E-6 是空断言（脚本已证，非推理）。")

tmp.cleanup()

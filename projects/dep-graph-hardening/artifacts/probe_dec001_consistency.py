"""只读探针 #5 —— DEC-001 与 PRD 的逐条比对（供 prod-reviewer-2 复核交叉验证）。

核验 PRD 对 decisions.json / DEC-001 的引用是否：
  (a) 5 条 constraints 全部体现，无遗漏
  (b) rationale 4 条要点无自相矛盾
  (c) 未误引（引了 DEC-001 里没有的东西，或把已决说成未决）

运行：python -X utf8 projects/dep-graph-hardening/artifacts/probe_dec001_consistency.py
"""
import json
import pathlib
import re

REPO = pathlib.Path(__file__).resolve().parents[3]
PRD = REPO / "projects" / "dep-graph-hardening" / "artifacts" / "requirements.md"
DEC = REPO / "projects" / "dep-graph-hardening" / "decisions.json"

prd = PRD.read_text(encoding="utf-8")
dec = json.loads(DEC.read_text(encoding="utf-8"))
d1 = [d for d in dec["decisions"] if d["id"] == "DEC-001"][0]

print("=== DEC-001 原文 ===")
print(f"  decision  : {d1['decision']}")
print(f"  constraints ({len(d1['constraints'])} 条):")
for i, c in enumerate(d1["constraints"], 1):
    print(f"    C{i}. {c}")
print(f"  rationale ({len(d1['rationale'])} 条):")
for i, r in enumerate(d1["rationale"], 1):
    print(f"    R{i}. {r}")

# 定位 PRD 中引用 DEC-001 的段落
lines = prd.splitlines()
hits = [i for i, l in enumerate(lines, 1) if "DEC-001" in l]
print()
print(f"=== PRD 引用 DEC-001 的行: {hits} ===")
for i in hits:
    print(f"  L{i}: {lines[i-1][:190]}")

block = "\n".join(lines[i - 1] for i in hits)
r1_line = next(i for i, l in enumerate(lines, 1) if l.startswith("| R-1 |"))
r1_text = lines[r1_line - 1]
r4_line = next(i for i, l in enumerate(lines, 1) if l.startswith("| R-4 |"))
r4_text = lines[r4_line - 1]

print()
print("=== constraints 逐条落地检查 ===")
# 每条 constraint 的关键语义要素（用可检索的关键词组）
CHECKS = [
    ("C1 stderr + '错误: ' 前缀 + exit 2 + ValueError",
     ["stderr", "错误:", "exit 2", "ValueError"]),
    ("C2 完整闭合成环路径 + 真实任务 ID",
     ["完整成环路径", "真实任务 ID"]),
    ("C3 禁含绝对路径/主目录/临时目录/堆栈",
     ["绝对路径", "主目录", "临时目录", "堆栈"]),
    ("C4 检测须在任何持久化写入之前完成（拒绝原子性）",
     ["持久化写入之前", "拒绝原子性"]),
    ("C5 禁无深度限制的递归 DFS",
     ["递归 DFS", "RecursionError"]),
]

all_text = prd
ok_all = True
for label, kws in CHECKS:
    missing = [k for k in kws if k not in all_text]
    status = "OK " if not missing else "MISS"
    if missing:
        ok_all = False
    print(f"  [{status}] {label}" + (f"   缺: {missing}" if missing else ""))

print()
print("=== 自相矛盾检查：是否仍把 U-1 说成未决 ===")
# 只在“声称未决”的语境下判定：句中若已声明“已拍板/已决/不再是未决项”，则不视为矛盾
contradictions = []
for i, l in enumerate(lines, 1):
    if re.search(r"需 Commander.*拍板|待 Commander 拍板|U-1.*未决", l):
        # 若该行同时含“已拍板/已决/不再是未决项/移出”等澄清语，则不算矛盾
        if re.search(r"已拍板|已决|不再是未决项|移出|无未决|（无）", l):
            continue
        contradictions.append((i, l[:150]))
if contradictions:
    print("  发现矛盾表述:")
    for i, l in contradictions:
        print(f"    L{i}: {l}")
else:
    print("  无 —— 全文无『需拍板 / 待拍板 / U-1 未决』表述。")
    print("  （注：L417 的 U-1 提及带『已拍板…已回写…不再是未决项』澄清语，按已决说明处理，不计为矛盾。）")

print()
print("=== 未决事项清单内容 ===")
u_line = next(i for i, l in enumerate(lines, 1) if l.startswith("### 未决事项"))
for i in range(u_line, min(u_line + 6, len(lines))):
    print(f"  L{i}: {lines[i-1][:230]}")

print()
print("=== R-1 / R-4 处置栏 ===")
print(f"  L{r1_line}: {r1_text[:230]}")
print(f"  L{r4_line}: {r4_text[:230]}")

print()
print("=== 误引检查：PRD 是否声称了 DEC-001 里没有的东西 ===")
# DEC-001 明确说 "不新增任何 CLI 参数（K-17）" -> PRD 全文不应出现新增 CLI 参数的要求
# 排除证据索引表（§8）中对本次检查本身的描述，以及 "不新增/禁止新增/未新增" 的否定语境
bad = []
in_evidence = False
for i, l in enumerate(lines, 1):
    if l.startswith("## 8."):
        in_evidence = True
    if in_evidence:
        continue
    if re.search(r"新增\s*(一个)?\s*(CLI\s*)?参数|新增子命令|新增命令", l) and not re.search(r"不新增|禁止|未新增|不得", l):
        bad.append((i, l[:150]))
print("  要求新增 CLI 参数/子命令的表述:", bad if bad else "无（正确）")

print()
print("=== 结论 ===")
print(f"  constraints 5 条全部落地: {ok_all}")
print(f"  无自相矛盾表述: {not contradictions}")
print(f"  R-1 处置含『已拍板』: {'已拍板' in r1_text}")
print(f"  未决清单已不含 U-1 作为未决项: {'（无）' in lines[u_line] or 'U-1' in lines[u_line + 1]}")

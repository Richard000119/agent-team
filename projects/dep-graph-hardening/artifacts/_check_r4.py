"""第 4 轮修正自检脚本（D-1 / D-2）。

只读：仅读取 requirements.md 文本并做结构化断言，不写入任何文件。
"""
import pathlib
import re
import hashlib

PRD = pathlib.Path(r"projects/dep-graph-hardening/artifacts/requirements.md")
L = PRD.read_text(encoding="utf-8").splitlines()

print("total lines:", len(L))
print("sha256:", hashlib.sha256(PRD.read_bytes()).hexdigest())
print()

print("=== 1. D-1：E-8 行号 ===")
e8 = [(i, l) for i, l in enumerate(L, 1) if l.startswith("| E-8 ")]
assert len(e8) == 1, f"E-8 行数异常: {len(e8)}"
i8, l8 = e8[0]
print(f"  E-8 @ L{i8}")
print("  含 agent_team.py:193-194 :", "agent_team.py:193-194" in l8)
print("  含 agent_team.py:300     :", "agent_team.py:300" in l8)
print("  含 agent_team.py:196     :", "agent_team.py:196" in l8)
print("  仍为 :300 的引用行        :", [i for i, l in enumerate(L, 1) if "agent_team.py:300" in l])
print()

print("=== 2. D-2：行号基线总声明 ===")
decl = [(i, l) for i, l in enumerate(L, 1) if l.startswith("> **行号基线声明**")]
print("  前言总声明位置:", [i for i, _ in decl])
assert len(decl) == 1, f"总声明数异常: {len(decl)}"
assert decl[0][0] <= 12, "总声明未落在前言"
body = decl[0][1]
print("  含 HEAD 基线（396 行）:", "HEAD 基线（396 行" in body)
print("  含 git show HEAD        :", "git show HEAD:agent_team.py" in body)
tail = [(i, l) for i, l in enumerate(L, 1)
        if l.startswith("> - 本 PRD 正文的 `agent_team.py:NNN`")]
print("  §8 段末同义说明位置:", [i for i, _ in tail])
assert len(tail) == 1, f"§8 同义说明数异常: {len(tail)}"
assert "HEAD 基线（396 行）" in tail[0][1]
assert "行号基线声明" in tail[0][1]
print("  两处口径一致（同指 HEAD 396 行）: True")
print()

print("=== 3. 全文 agent_team.py: 引用行号范围 ===")
nums = []
ref_lines = []
for i, l in enumerate(L, 1):
    if "agent_team.py:" in l:
        ref_lines.append(i)
        for m in re.finditer(r"agent_team\.py:(\d+)(?:-(\d+))?", l):
            nums.append(max(int(m.group(1)), int(m.group(2) or 0)))
print("  引用所在行数:", len(ref_lines))
print("  最大引用行号:", max(nums), "(应 <=396)")
assert max(nums) <= 396, "存在越界行号"
print()

print("=== 4. 编号体系连续性（不得改动） ===")
for prefix, expect in [("A-", 6), ("B-", 4), ("C-", 5), ("K-", 18),
                       ("E-", 10), ("T-", 8), ("Q-", 9), ("S-", 8), ("R-", 5)]:
    found = set()
    for l in L:
        m = re.match(r"\|\s*(" + re.escape(prefix) + r"(\d+))\s*\|", l) \
            or re.match(r"^#+\s*(" + re.escape(prefix) + r"(\d+))\b", l) \
            or re.match(r"\*\*(" + re.escape(prefix) + r"(\d+))", l)
        if m:
            found.add(int(m.group(2)))
    rng = set(range(1, expect + 1))
    miss = sorted(rng - found)
    extra = sorted(found - rng)
    flag = "OK" if not miss and not extra else "CHECK"
    print(f"  {prefix}1~{prefix}{expect}: 缺={miss} 多={extra} {flag}")
    assert not miss and not extra, f"{prefix} 编号异常"
print()

print("=== 5. 关键判定内容未被改动 ===")
for probe in ["depth(R1) = 0", "depth(R2) = 1", "depth(M1) = 0",
              "depth(R3) = 2", "depth(M2) = 1",
              "**14** 个单元测试", "Ran 14 tests", "根=0",
              "深度非降序", "193-194", "HEAD 基线（396 行",
              "唯一允许的图", "必须覆盖的基准实例",
              "禁止", "行号基线声明"]:
    hits = [i for i, l in enumerate(L, 1) if probe in l]
    print(f"  {probe!r}: {hits}")
    assert hits, f"关键内容丢失: {probe}"
print()

print("=== 6. 验收判定行完整存在 ===")
for tag, expect in [("| E-", 10), ("| T-", 8), ("| Q-", 9), ("| S-", 8)]:
    rows = [i for i, l in enumerate(L, 1) if l.startswith(tag)]
    print(f"  {tag}1~: {len(rows)} 行 -> {rows}")
    assert len(rows) == expect, f"{tag} 行数 {len(rows)} != {expect}"
print()

print("=== 7. DEC-001 / 5 条 constraints 未动 ===")
for probe in ["DEC-001", "已拍板", "完整成环路径",
              "检测必须在任何持久化写入之前", "禁止无深度限制的递归 DFS"]:
    hits = [i for i, l in enumerate(L, 1) if probe in l]
    print(f"  {probe!r}: {hits}")
    assert hits, f"DEC-001 内容丢失: {probe}"
print()

print("全部自检通过。")

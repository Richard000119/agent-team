#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Sync the retainedHistoricalReferences list in evidence.json with the
actual r3 locations. Reads the md/json to locate the core provenance lines
(no hand-typed line numbers).
"""
import json
import re
from pathlib import Path

ART = Path(r"D:\技术研发部\agent-team\projects\workbench-live-readonly\artifacts")
MD = ART / "LIVE-001-host-inventory.md"
JS = ART / "LIVE-001-evidence.json"

md_t = MD.read_text(encoding="utf-8")
md_lines = md_t.splitlines()


def locate(pred):
    for i, ln in enumerate(md_lines):
        if pred(ln):
            return i + 1
    return None


l1 = locate(lambda ln: "首次提交版本在 D-1、C-03 摘录处写入了" in ln)
l2 = locate(lambda ln: "rev.1 转录了上游指令串中的" in ln and ln.startswith("| **F-1**"))
assert l1 and l2, (l1, l2)
print("md core provenance lines: L%d (D-1 说明), L%d (§7 F-1 行)" % (l1, l2))

obj = json.loads(JS.read_text(encoding="utf-8"))
obj["candidatePackage"]["sha256Provenance"]["retainedHistoricalReferences"] = [
    "md L%d（D-1 修订说明段，缩写 …C47C419…，标注为 rev.1 错误来源，保留）" % l1,
    "md §7 F-1 行（L%d，缩写 …C47C419…，标注为 rev.1 错值，保留）" % l2,
    "json sha256Provenance.note（缩写 …C47C419…，标注为 rev.1 错值，保留）",
    "另有 §8 变更表/本节的缩写引用：md 17 处、json 6 处，全部为省略号缩写，无一落在 64 位十六进制串内（断言见 §5 C-41b C 组）",
]
JS.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print("written.")
for x in obj["candidatePackage"]["sha256Provenance"]["retainedHistoricalReferences"]:
    print("  -", x)

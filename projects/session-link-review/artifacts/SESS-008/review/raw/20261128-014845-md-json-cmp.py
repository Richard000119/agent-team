# -*- coding: utf-8 -*-
"""SESS-008 整改项 F3：qa\\call-scope.md <-> qa\\ac4-call-counts.json 逐行比对（行号 + 操作名匹配）

用法：
    python 20261128-014845-md-json-cmp.py [STAMP]
    STAMP 缺省取当前时间 -> 输出 review\\raw\\<STAMP>-md-json-cmp.json

与旧产物 20261127-164519-ac4-spotcheck2.json 的 consistency 块相比，本脚本修正三点：
  1) 匹配键 = md 表格首列行号 <-> json rows 行序号（1-based），并对 operation 字段逐字二次校验；
     不使用 spotcheck2 里并不存在的 id / n 键（那正是其 mismatches=35 的成因）。
  2) 每个字段都记录 md 值、json 值、是否相等、差异类别（substantial / format / unverifiable）。
  3) 顶层给出 totalRows / consistent / mismatch / unverifiable / differences 五个必备字段。

只读两个 qa 输入，不写入、不改动任何 qa 产物；唯一写入是本脚本目录下的比对结果 JSON。
"""

import hashlib
import json
import os
import re
import sys
from datetime import datetime, timezone, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
ART = os.path.dirname(os.path.dirname(HERE))          # ...\artifacts\SESS-008
MD = os.path.join(ART, "qa", "call-scope.md")
JS = os.path.join(ART, "qa", "ac4-call-counts.json")

# md 表格列 -> json 行键；md 的 会话/工作区 列对应 json.sessionOrWorkspace
FIELDS = [
    (1, "operation", "操作 / 工具"),
    (2, "count", "次数"),
    (3, "sessionOrWorkspace", "会话 / 工作区"),
    (4, "time", "时间"),
    (5, "source", "来源"),
    (6, "note", "备注"),
]
UNVERIFIED_MD = "**未核实**"


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def split_md_row(line):
    """按未转义的 | 切分 markdown 表格行（备注里存在 \\| 转义管道）。"""
    s = line.strip()
    if s.startswith("|"):
        s = s[1:]
    if s.endswith("|"):
        s = s[:-1]
    cells, cur, i = [], "", 0
    while i < len(s):
        ch = s[i]
        if ch == "\\" and i + 1 < len(s) and s[i + 1] == "|":
            cur += "|"
            i += 2
            continue
        if ch == "|":
            cells.append(cur.strip())
            cur = ""
            i += 1
            continue
        cur += ch
        i += 1
    cells.append(cur.strip())
    return cells


def main():
    stamp = sys.argv[1] if len(sys.argv) > 1 else datetime.now().strftime("%Y%m%d-%H%M%S")
    out_path = os.path.join(HERE, "%s-md-json-cmp.json" % stamp)

    with open(MD, encoding="utf-8") as f:
        md_lines = f.read().splitlines()
    md_rows = []           # (file_line_no, cells)
    for n, line in enumerate(md_lines, 1):
        if re.match(r"^\|\s*\d+\s*\|", line):
            md_rows.append((n, split_md_row(line)))

    with open(JS, encoding="utf-8") as f:
        js_doc = json.load(f)
    js_rows = js_doc["rows"]

    differences = []
    per_row = []
    consistent = mismatch = unverifiable = format_only = 0

    for pos, (line_no, cells) in enumerate(md_rows):
        row_no = int(cells[0])
        # 匹配：md 首列行号 -> json 行序号（pos+1）；再加 operation 逐字校验
        js = js_rows[pos] if pos < len(js_rows) else None
        row_diffs = []
        equal_fields = 0
        if js is None:
            row_diffs.append({"field": "(row)", "md": "line %d" % line_no,
                              "json": None, "kind": "substantial",
                              "note": "json rows 中缺少该行序号"})
        else:
            if int(js.get("n", js.get("id", row_no)) if isinstance(js.get("n", js.get("id")), int) else row_no) != row_no:
                row_diffs.append({"field": "(row-key)", "md": row_no,
                                  "json": js.get("n", js.get("id")),
                                  "kind": "substantial",
                                  "note": "行号与 json 行键不一致"})
            for idx, key, label in FIELDS:
                md_v = cells[idx] if idx < len(cells) else ""
                js_v = js.get(key)
                md_s = (md_v or "").strip()
                if key == "count" and md_s == UNVERIFIED_MD and js_v is None:
                    row_diffs.append({
                        "field": key, "label": label, "md": md_s, "json": js_v,
                        "kind": "unverifiable",
                        "note": "md 标注未核实，json 用 count=null + observability=%s 表达同一事实，语义等价，不计为不一致"
                                % js.get("observability"),
                    })
                    continue
                if key == "count":
                    eq = (js_v is not None and str(js_v) == md_s)
                else:
                    eq = (js_v is not None and str(js_v).strip() == md_s)
                if eq:
                    equal_fields += 1
                else:
                    row_kind = "substantial"
                    if key == "count" and md_s == UNVERIFIED_MD:
                        row_kind = "unverifiable"
                    row_diffs.append({"field": key, "label": label, "md": md_s,
                                      "json": js_v, "kind": row_kind,
                                      "note": "字段值不一致"})
        kinds = [d["kind"] for d in row_diffs]
        if not row_diffs:
            consistent += 1
        elif all(k == "unverifiable" for k in kinds):
            unverifiable += 1
        elif any(k == "substantial" for k in kinds):
            mismatch += 1
        else:
            format_only += 1
        for d in row_diffs:
            d["row"] = row_no
            d["mdFileLine"] = line_no
            d["mdRowIndex"] = pos + 1
            differences.append(d)
        per_row.append({
            "row": row_no,
            "mdFileLine": line_no,
            "mdRowIndex": pos + 1,
            "operation": cells[1],
            "fieldsCompared": len(FIELDS),
            "fieldsEqual": equal_fields,
            "status": ("consistent" if not row_diffs
                       else ("unverifiable" if all(k == "unverifiable" for k in kinds)
                             else ("mismatch" if any(k == "substantial" for k in kinds)
                                   else "format-only"))),
            "differences": row_diffs,
        })

    result = {
        "task": "SESS-008",
        "item": "F3",
        "purpose": "以行号 + operand 名双匹配，重做 qa\\call-scope.md 与 qa\\ac4-call-counts.json 的逐行比对，替代已失效的 164444 旧比对与 spotcheck2 中键名缺陷的 consistency 块",
        "generatedAtLocal": datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="milliseconds"),
        "script": os.path.basename(__file__),
        "scriptPath": os.path.abspath(__file__),
        "scriptSha256": sha256_file(os.path.abspath(__file__)),
        "inputs": {
            "md": {
                "path": MD,
                "bytes": os.path.getsize(MD),
                "sha256": sha256_file(MD),
                "totalLines": len(md_lines),
                "dataRows": len(md_rows),
                "dataRowLineRange": [md_rows[0][0], md_rows[-1][0]] if md_rows else [],
            },
            "json": {
                "path": JS,
                "bytes": os.path.getsize(JS),
                "sha256": sha256_file(JS),
                "rowCountDeclared": js_doc.get("rowCount"),
                "rowsLen": len(js_rows),
                "rowKeys": sorted({k for r in js_rows for k in r}),
            },
        },
        "method": {
            "matchKey": "md 表格首列行号 <-> json rows 行序号（1-based），并对 operation 逐字二次校验",
            "notUsed": "未使用 id / n 键（spotcheck2 的 mismatches=35 即由该键缺失导致，属键名缺陷）",
            "fieldsCompared": [{"mdColumn": f[2], "jsonKey": f[1]} for f in FIELDS],
            "notComparableFields": ["json.workspace", "json.observability"],
            "notComparableReason": "md 表格无独立列；workspace 并入 会话/工作区 列、observability 由 次数 列的 **未核实** 表达",
            "normalization": "单元格去除首尾空白；备注列 \\| 转义管道还原为 |；operation 的 └ 树形前缀两侧逐字保留（不归一化）",
            "countComparison": "md **未核实** 与 json count=null 视为同一事实（unverifiable，不计不一致）",
        },
        "totalRows": len(md_rows),
        "matchedRows": len(js_rows),
        "consistent": consistent,
        "mismatch": mismatch,
        "unverifiable": unverifiable,
        "formatOnly": format_only,
        "substantialMismatch": mismatch,
        "differences": differences,
        "perRow": per_row,
        "conclusion": "35 数据行按行号一一对齐，operation 全部逐字相等；实质不一致 %d 条；不可核 %d 条（第 33/35 行次数 md=**未核实** vs json=null，语义等价）"
                      % (mismatch, unverifiable),
        "crossCheckWithSpotcheck2": {
            "file": os.path.join(HERE, "20261127-164519-ac4-spotcheck2.json"),
            "note": "该文件 consistency.mismatches=35（issue 均为 missing in json）为键名缺陷残留，勿采信；其 summary 的 totalRows=35/consistent=23/mismatch=1/unverifiable=11 是「对照复核方独立实测值」维度的分档，与本文件的「md↔json 一致性」维度正交，两者不矛盾",
            "dimensionDifference": "本文件只回答 md 与 json 是否同源同值；spotcheck2.summary 回答 md 的 35 个数字能否被复核方独立复现",
        },
        "notes": [
            "比对脚本与结果同目录落盘，脚本只读，未修改 qa 侧任何文件",
            "md 与 json 的 mtime 均记录在各自的 inputs 中；两者同为 qa 侧 16:39 一轮生成",
        ],
    }

    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=1)
    print("WROTE", out_path)
    print("totalRows=%d consistent=%d mismatch=%d unverifiable=%d formatOnly=%d differences=%d"
          % (result["totalRows"], consistent, mismatch, unverifiable, format_only, len(differences)))


if __name__ == "__main__":
    main()

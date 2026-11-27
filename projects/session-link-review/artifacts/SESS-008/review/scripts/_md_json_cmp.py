import sys, os, json, time
sys.stdout.reconfigure(encoding="utf-8")
QA = r"D:\技术研发部\agent-team\projects\session-link-review\artifacts\SESS-008\qa"
acc = json.load(open(os.path.join(QA, "ac4-call-counts.json"), encoding="utf-8"))
cs = open(os.path.join(QA, "call-scope.md"), "rb").read().decode("utf-8", "replace")

md_rows = []
for ln, line in enumerate(cs.splitlines(), 1):
    s = line.strip()
    if not s.startswith("|"):
        continue
    cells = [c.strip() for c in s.strip("|").split("|")]
    if len(cells) < 6 or set("".join(cells)) <= set("-: "):
        continue
    if cells[0].lower() in ("#", "序号"):
        continue
    md_rows.append({"line": ln, "id": cells[0], "label": cells[1], "count": cells[2],
                    "scope": cells[3], "time": cells[4], "source": cells[5]})

jrows = acc["rows"]
print("=== md 行数 =", len(md_rows), " json rows =", len(jrows), "===")
mism = []
for i, (m, j) in enumerate(zip(md_rows, jrows), 1):
    md_c = m["count"].strip().strip("*")
    md_num = None if md_c == "未核实" else md_c
    j_c = None if j.get("count") is None else str(j["count"])
    issues = []
    if md_num != j_c:
        issues.append(f"count md={md_c} json={j_c}")
    # 标签对齐：md 用 '转录工具调用 [A]: bash'，json 用 '转录工具调用 [A]: bash'
    if m["label"].strip() != (j.get("operation") or "").strip():
        issues.append(f"label md={m['label']!r} json={j.get('operation')!r}")
    if m["time"].strip() != (j.get("time") or "").strip():
        issues.append(f"time md={m['time']!r} json={j.get('time')!r}")
    if m["source"].strip() != (j.get("source") or "").strip():
        issues.append(f"source md={m['source']!r} json={j.get('source')!r}")
    if issues:
        mism.append({"idx": i, "md": m, "issues": issues})

print(f"不一致行数 = {len(mism)}")
for x in mism[:12]:
    print(f"  idx {x['idx']} (md L{x['md']['line']}): {x['issues']}")

print("\n=== readableTable 字段 ===")
rt = acc.get("readableTable")
print(type(rt), (len(rt) if hasattr(rt, "__len__") else ""))
if isinstance(rt, str):
    print(rt[:1500])
elif isinstance(rt, list):
    for r in rt[:6]:
        print("  ", json.dumps(r, ensure_ascii=False))

print("\n=== rawEvidence 字段 ===")
re_ = acc.get("rawEvidence")
print(json.dumps(re_, ensure_ascii=False, indent=2)[:2000] if re_ else "(none)")

print("\n=== verdict / verdictReason ===")
print("verdict:", acc.get("verdict"))
print("reason:", acc.get("verdictReason"))
print("method:", acc.get("method"))
print("generatedAtLocal:", acc.get("generatedAtLocal"))

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
rev_worker_msg_audit.py -- SESS-008 独立复核方自写脚本
区分 Worker 转录里 command_message_* / npm install 关键词的**性质**：
  A) 真正的 tool/call 工具调用（= 实际执行）
  B) assistant/message 的散文提及 / tool/result 回显 / system 提示里的工具名清单
判定依据：tool/call 记录的 data.name 字段。
另：
  - 检查 messages.sqlite3 是否因 Worker 而新增行（已独立确认 2/7/2）
  - 列出所有出现关键词的行号 + 该行 type + 上下文摘要
"""
import sys, os, json, re, time, pathlib
from collections import Counter, defaultdict

sys.stdout.reconfigure(encoding="utf-8")
WORK = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None

KWS = ["command_message_send", "command_message_reply", "command_message_reconcile",
       "command_message_inspect", "npm install", "pnpm install", "npm pack", "pnpm pack"]

recs = []
with open(WORK / "W-session.v4.jsonl", "r", encoding="utf-8", errors="replace") as f:
    for i, line in enumerate(f, 1):
        line = line.strip()
        if not line:
            continue
        try:
            recs.append((i, json.loads(line)))
        except Exception:
            pass

# 1) 真实 tool/call 的 name
call_names = Counter()
call_name_lines = defaultdict(list)
for ln, r in recs:
    if r.get("type") == "tool/call":
        n = (r.get("data") or {}).get("name")
        call_names[n] += 1
        call_name_lines[n].append(ln)

print("=" * 78)
print("### 1) Worker 真实 tool/call 工具名（唯一权威的『是否执行过』证据）")
print("=" * 78)
for k, v in sorted(call_names.items(), key=lambda kv: (-kv[1], str(kv[0]))):
    print(f"  {k}: {v}  lines={call_name_lines[k]}")
print("\n  含 command_message_ 的真实调用:",
      {k: v for k, v in call_names.items() if k and "command_message" in str(k)})
print("  含 install/pack 的真实调用:",
      {k: v for k, v in call_names.items() if k and re.search(r"(install|pack|npm|pnpm)", str(k), re.I)})

# 2) 关键词出现在哪些 type 里
print()
print("=" * 78)
print("### 2) 关键词出现位置的记录类型分布")
print("=" * 78)
kw_by_type = defaultdict(Counter)
kw_examples = defaultdict(list)
for ln, r in recs:
    t = r.get("type")
    blob = json.dumps(r, ensure_ascii=False)
    for kw in KWS:
        if kw in blob:
            kw_by_type[kw][t] += 1
            if len(kw_examples[(kw, t)]) < 3:
                # 找到关键词附近的文本片段
                idx = blob.find(kw)
                kw_examples[(kw, t)].append((ln, blob[max(0, idx - 260):idx + 260]))

for kw in KWS:
    print(f"\n  --- {kw} ---")
    for t, c in kw_by_type.get(kw, {}).items():
        print(f"    type={t}: {c}")
        for ln, ctx in kw_examples[(kw, t)]:
            print(f"      L{ln}: ...{ctx}...")

result = {
    "generatedAtLocal": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
    "script": "rev_worker_msg_audit.py (independent reviewer rewrite)",
    "realToolCallNames": dict(call_names),
    "realToolCallLines": {k: v for k, v in call_name_lines.items()},
    "realCommandMessageCalls": {k: v for k, v in call_names.items() if k and "command_message" in str(k)},
    "realPackageCalls": {k: v for k, v in call_names.items() if k and re.search(r"(install|pack|npm|pnpm)", str(k), re.I)},
    "keywordTypeDistribution": {kw: dict(c) for kw, c in kw_by_type.items()},
}
if OUT is not None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2, default=str)
    print("\nJSON written:", OUT)

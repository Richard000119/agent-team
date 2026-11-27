#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
rev_ac2_transcript.py -- SESS-008 独立复核方自写脚本
在独立解码出的 A/B 会话转录中检索：
  1) 入站落地记录：type=agent/inbox/spliced, target=next-turn, source.rpcId
  2) user/message 事件里携带的 rpcId
  3) command_message_send / command_message_reply 工具调用
  4) assistant/message 的实质回复
  5) 工具调用名直方图（用于 AC4 抽查）
  6) turnOutline / agent 回合边界
"""
import sys, os, json, re, time, pathlib
from collections import Counter, defaultdict

sys.stdout.reconfigure(encoding="utf-8")

WORK = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None

MSG1 = "beac14bd-1c35-429d-a016-ce4f1f1b1360"
MSG2 = "900979d8-92da-4f0f-bf47-02c322e421a1"
RPC_SHORT1 = "beac14bd"
RPC_SHORT2 = "900979d8"


def iter_records(path):
    n = 0
    bad = 0
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            n += 1
            try:
                yield n, json.loads(line)
            except Exception:
                bad += 1
                continue


def walk(obj, path="", out=None):
    """深度遍历 JSON，产出 (jsonPath, value)。"""
    if out is None:
        out = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            walk(v, f"{path}.{k}", out)
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            walk(v, f"{path}[{i}]", out)
    else:
        out.append((path, obj))
    return out


def summarize(tag, path):
    print("\n" + "=" * 78)
    print(f"### {tag}  transcript: {path}")
    print("=" * 78)
    recs = []
    for lineno, r in iter_records(path):
        recs.append((lineno, r))
    print(f"总行数(非空JSONL): {len(recs)}")

    # 顶层类型直方图
    tc = Counter()
    for _, r in recs:
        if isinstance(r, dict):
            tc[r.get("type")] += 1
    print("顶层 type 直方图:", dict(tc))

    # 事件类型（entry.type）
    ec = Counter()
    for _, r in recs:
        if isinstance(r, dict):
            e = r.get("entry")
            if isinstance(e, dict):
                ec[e.get("type")] += 1
    print("entry.type 直方图:", dict(ec))

    # 找 agent/inbox/spliced
    inbox = []
    for lineno, r in recs:
        s = json.dumps(r, ensure_ascii=False)
        if "agent/inbox/spliced" in s or "inbox/spliced" in s:
            inbox.append((lineno, r))
    print(f"\n--- 含 'agent/inbox/spliced' 的记录: {len(inbox)} ---")
    for lineno, r in inbox:
        e = r.get("entry") if isinstance(r, dict) else None
        et = e.get("type") if isinstance(e, dict) else None
        tgt = e.get("target") if isinstance(e, dict) else None
        src = e.get("source") if isinstance(e, dict) else None
        print(f"  line {lineno}: entry.type={et!r} target={tgt!r}")
        if isinstance(src, dict):
            print(f"      source.rpcId={src.get('rpcId')!r} source keys={sorted(src.keys())}")
        elif src is not None:
            print(f"      source={src!r}")
        # content 摘要
        if isinstance(e, dict) and e.get("content") is not None:
            c = e.get("content")
            print(f"      content(head)={str(c)[:600]}")

    # 找 rpcId 出现
    print("\n--- rpcId 出现位置 ---")
    for rpc in (RPC_SHORT1, RPC_SHORT2):
        hits = []
        for lineno, r in recs:
            s = json.dumps(r, ensure_ascii=False)
            if rpc in s:
                hits.append(lineno)
        print(f"  rpcId {rpc}: {len(hits)} 行 -> {hits[:20]}")

    # 工具调用统计：找 toolName / tool 字段
    tools = Counter()
    tool_examples = defaultdict(list)
    for lineno, r in recs:
        s = json.dumps(r, ensure_ascii=False)
        for m in re.finditer(r'"(?:toolName|tool|name)"\s*:\s*"([a-zA-Z_][a-zA-Z0-9_.-]*)"', s):
            pass
        # 更精确：遍历
        for p, v in walk(r):
            if isinstance(v, str) and p.endswith(".toolName"):
                tools[v] += 1
                if len(tool_examples[v]) < 3:
                    tool_examples[v].append(lineno)
    print("\n--- toolName 直方图 ---")
    for k, v in sorted(tools.items(), key=lambda kv: (-kv[1], kv[0])):
        print(f"  {k}: {v}   lines={tool_examples[k]}")

    # command_message_* 相关
    print("\n--- command_message_* 出现 ---")
    for tool in ("command_message_send", "command_message_reply", "command_message_inspect", "command_message_reconcile"):
        hits = [ln for ln, r in recs if tool in json.dumps(r, ensure_ascii=False)]
        print(f"  {tool}: {len(hits)} 行 -> {hits[:12]}")

    # assistant/message 实质回复
    print("\n--- assistant/message 记录 ---")
    am = [(ln, r) for ln, r in recs if isinstance(r, dict) and (r.get("entry") or {}).get("type") == "assistant/message"] if isinstance(recs[0][1], dict) else []
    print(f"  count = {len(am)}")

    # user/message
    um = []
    for ln, r in recs:
        if isinstance(r, dict):
            e = r.get("entry")
            if isinstance(e, dict) and e.get("type") == "user/message":
                um.append((ln, r))
    print(f"\n--- user/message 记录: {len(um)} ---")
    for ln, r in um:
        e = r.get("entry")
        s = json.dumps(e, ensure_ascii=False)
        has_rpc = RPC_SHORT1 in s or RPC_SHORT2 in s
        print(f"  line {ln}: rpcPresent={has_rpc} head={s[:500]}")

    return {
        "totalRecords": len(recs),
        "topTypes": dict(tc),
        "entryTypes": dict(ec),
        "inboxSplicedLines": [ln for ln, _ in inbox],
        "toolHistogram": dict(tools),
    }


def main():
    result = {"generatedAtLocal": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
              "script": "rev_ac2_transcript.py (independent reviewer rewrite)",
              "targetMessageIds": {"msg1_request": MSG1, "msg2_reply": MSG2}}
    A = WORK / "A-session.v4.jsonl"
    B = WORK / "B-session.v4.jsonl"
    for tag, p in (("A", A), ("B", B)):
        result[tag] = summarize(tag, p)

    if OUT is not None:
        OUT.parent.mkdir(parents=True, exist_ok=True)
        with open(OUT, "w", encoding="utf-8") as f:
            json.dump(result, f, ensure_ascii=False, indent=2)
        print("\nJSON written:", OUT)


if __name__ == "__main__":
    main()

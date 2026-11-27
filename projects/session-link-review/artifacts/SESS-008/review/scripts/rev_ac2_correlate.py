#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
rev_ac2_correlate.py -- SESS-008 独立复核方自写脚本（最终版）
在独立解码出的 A/B 会话转录（扁平结构 type/seq/time/data）中检索并核验：
  1) agent/inbox/spliced 落地记录：data.target == 'next-turn'，data.inserted[].source.rpcId
  2) user/message 事件中携带的 rpcId（真正进入模型上下文的用户消息）
  3) tool/call 的工具名与参数（command_message_send / command_message_reply）
  4) assistant/message 的实质回复内容
  5) tool/call 名直方图（供 AC4 独立抽查）
  6) turn/start / turn/end 边界与 assistant 回应所在 turn
"""
import sys, os, json, re, time, pathlib
from collections import Counter, defaultdict

sys.stdout.reconfigure(encoding="utf-8")

WORK = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None

MSG1 = "beac14bd-1c35-429d-a016-ce4f1f1b1360"
MSG2 = "900979d8-92da-4f0f-bf47-02c322e421a1"
TS_RE = re.compile(r"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)")


def load(tag):
    recs = []
    with open(WORK / f"{tag}-session.v4.jsonl", "r", encoding="utf-8", errors="replace") as f:
        for i, line in enumerate(f, 1):
            line = line.strip()
            if not line:
                continue
            try:
                recs.append((i, json.loads(line)))
            except Exception:
                pass
    return recs


def rpc_ids_in(obj):
    """递归找出所有 rpcId 值"""
    found = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k == "rpcId" and isinstance(v, str):
                found.append(v)
            else:
                found.extend(rpc_ids_in(v))
    elif isinstance(obj, list):
        for v in obj:
            found.extend(rpc_ids_in(v))
    return found


def text_of(obj, limit=1400):
    """提取文本内容"""
    out = []
    def rec(o):
        if isinstance(o, dict):
            if o.get("type") == "text" and isinstance(o.get("text"), str):
                out.append(o["text"])
            for k, v in o.items():
                if k != "text":
                    rec(v)
        elif isinstance(o, list):
            for v in o:
                rec(v)
    rec(obj)
    s = "\n".join(out)
    return s[:limit]


def analyze(tag):
    recs = load(tag)
    print("\n" + "=" * 78)
    print(f"### {tag}  transcript records = {len(recs)}")
    print("=" * 78)

    types = Counter(r.get("type") for _, r in recs)
    print("type 直方图:", json.dumps(dict(types), ensure_ascii=False))

    res = {"recordCount": len(recs), "typeHistogram": dict(types)}

    # ---- agent/inbox/spliced ----
    print("\n--- agent/inbox/spliced 落地记录 ---")
    inbox_rows = []
    for ln, r in recs:
        if r.get("type") != "agent/inbox/spliced":
            continue
        d = r.get("data") or {}
        target = d.get("target")
        ins = d.get("inserted") or []
        rpcs = []
        for it in ins:
            rpcs.extend(rpc_ids_in(it))
        body = text_of(ins)
        row = {"line": ln, "seq": r.get("seq"), "target": target,
               "insertedCount": len(ins), "rpcIds": rpcs,
               "hasRpc": bool(rpcs), "bodyHead": body[:500]}
        inbox_rows.append(row)
        mark = ""
        if MSG1 in rpcs:
            mark = "  <<< MSG1 (beac14bd) 入站"
        if MSG2 in rpcs:
            mark = "  <<< MSG2 (900979d8) 入站"
        print(f"  line {ln} seq={r.get('seq')} target={target!r} inserted={len(ins)} rpcIds={rpcs}{mark}")
        if rpcs:
            print(f"      body: {body[:400]}")
    res["inboxSpliced"] = inbox_rows
    res["msg1LandedInThisSession"] = any(MSG1 in row["rpcIds"] for row in inbox_rows)
    res["msg2LandedInThisSession"] = any(MSG2 in row["rpcIds"] for row in inbox_rows)

    # ---- user/message ----
    print("\n--- user/message 事件 ---")
    um_rows = []
    for ln, r in recs:
        if r.get("type") != "user/message":
            continue
        d = r.get("data") or {}
        rpcs = rpc_ids_in(d)
        txt = text_of(d)
        um_rows.append({"line": ln, "seq": r.get("seq"), "rpcIds": rpcs,
                        "textHead": txt[:400], "textLen": len(txt)})
        mark = ""
        if MSG1 in rpcs:
            mark = "  <<< MSG1"
        if MSG2 in rpcs:
            mark = "  <<< MSG2"
        print(f"  line {ln} seq={r.get('seq')} rpcIds={rpcs} textLen={len(txt)}{mark}")
        print(f"      {txt[:320]}")
    res["userMessages"] = um_rows
    res["msg1InUserMessage"] = any(MSG1 in row["rpcIds"] for row in um_rows)
    res["msg2InUserMessage"] = any(MSG2 in row["rpcIds"] for row in um_rows)

    # ---- tool/call ----
    print("\n--- tool/call 工具名直方图 ---")
    tool_hist = Counter()
    tool_lines = defaultdict(list)
    cm_rows = []
    for ln, r in recs:
        if r.get("type") != "tool/call":
            continue
        d = r.get("data") or {}
        name = d.get("name") or d.get("toolName") or (d.get("tool") or {}).get("name")
        if isinstance(name, str):
            tool_hist[name] += 1
            tool_lines[name].append(ln)
        s = json.dumps(d, ensure_ascii=False)
        if "command_message_send" in s or "command_message_reply" in s:
            cm_rows.append({"line": ln, "seq": r.get("seq"), "name": name,
                            "data": json.dumps(d, ensure_ascii=False)[:1400]})
    for k, v in sorted(tool_hist.items(), key=lambda kv: (-kv[1], kv[0])):
        print(f"  {k}: {v}  lines={tool_lines[k][:6]}")
    res["toolCallHistogram"] = dict(tool_hist)
    res["toolCallLines"] = {k: tool_lines[k] for k in tool_lines}

    print("\n--- command_message_* 工具调用明细 ---")
    for row in cm_rows:
        print(f"  line {row['line']} seq={row.get('seq')} name={row.get('name')}")
        print(f"      {row['data'][:800]}")
    res["commandMessageToolCalls"] = cm_rows

    # ---- assistant/message ----
    print("\n--- assistant/message (共 %d 条，列出含消息标识的) ---" % types.get("assistant/message", 0))
    am_rows = []
    for ln, r in recs:
        if r.get("type") != "assistant/message":
            continue
        d = r.get("data") or {}
        txt = text_of(d)
        am_rows.append({"line": ln, "seq": r.get("seq"), "textLen": len(txt), "textHead": txt[:300]})
    for row in am_rows:
        if row["textLen"] > 0:
            print(f"  line {row['line']} seq={row['seq']} len={row['textLen']}: {row['textHead'][:220]}")
    res["assistantMessages"] = am_rows

    # ---- turn 边界 ----
    print("\n--- turn/start & turn/end ---")
    turns = []
    for ln, r in recs:
        if r.get("type") in ("turn/start", "turn/end"):
            turns.append((ln, r.get("type"), r.get("seq")))
    for t in turns:
        print("  ", t)
    res["turnBoundaries"] = [{"line": t[0], "type": t[1], "seq": t[2]} for t in turns]

    return res


def main():
    result = {"generatedAtLocal": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
              "script": "rev_ac2_correlate.py (independent reviewer rewrite)",
              "targetMessageIds": {"msg1_request_beac14bd": MSG1, "msg2_reply_900979d8": MSG2}}
    for tag in ("A", "B"):
        result[tag] = analyze(tag)

    print("\n" + "=" * 78)
    print("### 跨会话交叉判定")
    print("=" * 78)
    A, B = result["A"], result["B"]
    print(f"  MSG1 在 B 会话落地 (agent/inbox/spliced): {B['msg1LandedInThisSession']}")
    print(f"  MSG1 在 B 会话 user/message 落地      : {B['msg1InUserMessage']}")
    print(f"  MSG2 在 A 会话落地 (agent/inbox/spliced): {A['msg2LandedInThisSession']}")
    print(f"  MSG2 在 A 会话 user/message 落地      : {A['msg2InUserMessage']}")
    result["cross"] = {
        "msg1_landed_in_B_inbox": B["msg1LandedInThisSession"],
        "msg1_in_B_user_message": B["msg1InUserMessage"],
        "msg2_landed_in_A_inbox": A["msg2LandedInThisSession"],
        "msg2_in_A_user_message": A["msg2InUserMessage"],
    }

    if OUT is not None:
        OUT.parent.mkdir(parents=True, exist_ok=True)
        with open(OUT, "w", encoding="utf-8") as f:
            json.dump(result, f, ensure_ascii=False, indent=2)
        print("\nJSON written:", OUT)


if __name__ == "__main__":
    main()

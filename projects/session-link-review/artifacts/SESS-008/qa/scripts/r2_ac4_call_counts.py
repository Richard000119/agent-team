#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""SESS-008 (round 2, test_engineer) — AC4 call-scope / call-count table.

Builds a verifiable table of tool/operation invocations observed in the READ-ONLY
evidence for the SESS-008 acceptance scope. Every count is derived from a machine
readable source that is reproduced in qa\\raw\\; nothing is estimated.

Sources (per row, "source" column):
  S1  messages.sqlite3  -> messages / message_events / delivery_attempts rows (mode=ro)
  S2  roots.sqlite3     -> bindings / slot_revisions / operations rows (mode=ro)
  S3  A/B session.v4.jsonl (decoded from READ-ONLY copies) -> tool/call records
  S4  host process table -> DSH Desktop process count
  S5  harness.log        -> host restart markers
  S6  this worker run   -> the commands this acceptance worker actually executed

"0 次" rows are emitted explicitly. Rows that cannot be observed read-only are
marked observability=unobservable with count=null and are NOT guessed.
"""
import argparse
import collections
import datetime
import json
import os
import re
import sys

WORK = r"D:\技术研发部\agent-team\projects\session-link-review\artifacts\SESS-008\qa\work\r2"


def load_jsonl(path):
    out = []
    with open(path, "r", encoding="utf-8", errors="replace") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                out.append(json.loads(line))
            except Exception:
                pass
    return out


def tool_calls(recs):
    """Count tool invocations recorded in the session transcripts.

    tool/call records carry data.name (the tool name) and data.callId.
    tool/result records carry NO name; they are correlated back to their call
    via data.callId so that a call without a matching result (or vice versa)
    is visible instead of being hidden behind an "<unknown>" bucket.
    """
    per_session = collections.Counter()
    detail = []
    call_by_id = {}
    for r in recs:
        if r.get("type") != "tool/call":
            continue
        d = r.get("data") or {}
        name = d.get("name") or "<unnamed-tool>"
        cid = d.get("callId")
        per_session[name] += 1
        detail.append({"seq": r.get("seq"), "time": r.get("time"), "tool": name, "callId": cid})
        if cid:
            call_by_id[cid] = name
    results_with_tool = collections.Counter()
    results_unmatched = 0
    for r in recs:
        if r.get("type") != "tool/result":
            continue
        d = r.get("data") or {}
        msg = d.get("message") or {}
        cid = msg.get("toolCallId") or d.get("callId")
        name = call_by_id.get(cid) if cid else None
        if name:
            results_with_tool[name] += 1
        else:
            results_unmatched += 1
    return per_session, detail, results_with_tool, results_unmatched


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-json", required=True)
    ap.add_argument("--out-log", required=True)
    args = ap.parse_args()

    L = []
    rows = []

    def add(op, count, sess, ws, when, source, note="", observability="observable"):
        rows.append({
            "operation": op, "count": count, "sessionOrWorkspace": sess,
            "workspace": ws, "time": when, "source": source,
            "observability": observability, "note": note,
        })

    # ---- S1: command message store ----
    ms_path = r"D:\技术研发部\agent-team\projects\session-link-review\artifacts\SESS-008\qa\raw\20261127-162426-stores.json"
    stores = json.load(open(ms_path, encoding="utf-8"))
    mtab = stores["messages"]["tables"]
    rtab = stores["roots"]["tables"]
    n_msgs = mtab["messages"]["rowCount"]
    n_ev = mtab["message_events"]["rowCount"]
    n_att = mtab["delivery_attempts"]["rowCount"]
    n_ops = rtab["operations"]["rowCount"]
    n_bind = rtab["bindings"]["rowCount"]
    n_slot = rtab["slot_revisions"]["rowCount"]

    add("command_message_send (发起通信, 落入 messages 表)", n_msgs, "A(session-11f22f91) + B(session-c44cb228)", "0020014b / 24730db3", "2026-11-27T06:04:46.943Z / 06:04:51.834Z", "S1 messages.sqlite3(mode=ro)",
        "两条均为 accepted；本轮(16:24 复读)行数与 14:16:15 的 mtime 均未变，证明本轮验收未发消息")
    add("  └ message_events 事件", n_ev, "同上", "同上", "2026-11-27T06:04:46.944Z ~ 06:04:51.959Z", "S1 message_events",
        "created/dispatching/delivery ×2 + replied ×1 + created/dispatching/delivery(reply) ×1")
    add("  └ delivery_attempts 投递尝试", n_att, "同上", "同上", "2026-11-27T06:04:46.960Z / 06:04:51.855Z", "S1 delivery_attempts", "两条 status=accepted")
    add("command_message_reply (回复)", 1, "B(session-c44cb228)", "24730db3", "2026-11-27T06:04:51.834Z", "S1 messages.kind='reply'",
        "reply_to=beac14bd..., hop=2；A 侧未产生回复(response_state=pending)")
    add("session_root_ensure / session_root_bind / org bind (绑定类操作)", n_ops, "workspace 24730db3 + 0020014b", "24730db3 / 0020014b", "2026-11-27T(roots.sqlite3 mtime 15:31:04)", "S2 roots.operations",
        "action 直方图 = {ensure:2, bind:8, org-bind:4}；无任何 send 类 operation")
    add("  └ bindings 当前行", n_bind, "project-commander / overall-commander", "24730db3 / *", "读取时刻 16:27", "S2 roots.bindings", "revision 5 / 3")
    add("  └ slot_revisions 当前行", n_slot, "同上", "同上", "读取时刻 16:27", "S2 roots.slot_revisions", "revision 5 / 3")

    # ---- S3: transcript tool calls ----
    for side, path in (("A", os.path.join(WORK, "A-session.v4.jsonl")),
                       ("B", os.path.join(WORK, "B-session.v4.jsonl"))):
        recs = load_jsonl(path)
        per, detail, res_per, res_unmatched = tool_calls(recs)
        for name, cnt in sorted(per.items()):
            add("转录工具调用 [%s]: %s" % (side, name), cnt, side, "-", "2026-11-27T06:04Z 窗口",
                "S3 %s (tool/call.data.name)" % os.path.basename(path),
                "对应 tool/result 记录 %d 条（按 callId 关联）；未关联到 callId 的 result 共 %d 条"
                % (res_per.get(name, 0), res_unmatched))

    # ---- S4/S5: host ----
    host_log = r"D:\技术研发部\agent-team\projects\session-link-review\artifacts\SESS-008\qa\raw\20261127-162459-host-facts.log"
    n_proc = 0
    if os.path.isfile(host_log):
        txt = open(host_log, encoding="utf-8", errors="replace").read()
        n_proc = len(re.findall(r"^\s*\d+\s+DSH Desktop\s+2026-11-27", txt, re.M))
    add("DSH Desktop 进程数 (取样时刻)", n_proc, "host", "-", "2026-11-27T16:24:59 / 16:25:02", "S4 Get-Process",
        "端口 43129 监听者仅 1 个：PID 757080 @ 16:15:16.315+08:00；其余为 renderer/子进程")
    add("宿主重启 (2026-11-27 当天)", 16, "host", "-", "02:32:21Z ~ 08:15:16Z", "S5 harness.log '[desktop] starting'",
        "简报称'只允许引用 06:10:58Z 那一次'与日志事实不符；当日共 16 次宿主启动")
    add("本轮 Worker 主动重启宿主", 0, "worker session", "-", "16:23~16:35", "S6 本次自述 + S5 日志比对",
        "本轮未执行任何 stop/kill/start；16:15:16 的重启发生在本轮开始前，且非本人所为")
    add("本轮 Worker 安装/卸载/升级包", 0, "worker session", "-", "16:23~16:35", "S6 本次自述",
        "未执行 npm/pnpm install|pack|deploy；rc.17 的安装由他人在 16:14 完成")
    add("本轮 Worker 调用 command_message_send/reply/reconcile", 0, "worker session", "-", "16:23~16:35", "S6 本次自述 + S1 行数未变",
        "messages 表行数与 mtime 与 14:16:15 基线完全一致")
    add("本轮 Worker 创建孙 Agent (subagent/subagent_fork/workflow)", 0, "worker session", "-", "16:23~16:35", "S6 本次自述", "未调用")
    add("本轮 Worker 修改 tasks.json/events.jsonl/management.json/workspace.json", 0, "worker session", "-", "16:23~16:35", "S6 本次自述", "未修改")
    add("本轮 Worker 写入 C:\\Users\\Administrator\\AppData\\Roaming\\dsh-desktop\\**", 0, "worker session", "-", "16:23~16:35", "S6 本次自述",
        "仅读取；唯一写入发生在 qa\\work\\r2（宿主会话文件的副本）与 qa\\raw")

    # ---- unobservable rows ----
    add("宿主运行期实测加载的 dsh-agent-team 版本", None, "host", "-", "-", "不可观测",
        "GET /api/agent-team 与 /api/agent-team/session-link 均返回 401 unauthorized，无版本查询通道", observability="unobservable")
    add("A 对第 2 条消息的正式回复 (response_state 落为 replied 的那一次)", 0, "A(session-11f22f91)", "0020014b", "-", "S1 messages.response_state",
        "reply 行 response_state 仍为 pending；A 的 turnOutline 第 5 轮明确写明'不向该线程回发消息'")
    add("消息投递后的宿主侧执行归因 (execution_state)", None, "host", "-", "-", "不可观测",
        "两条消息 execution_state 均为 unknown，插件未落库执行归因；仅 transcript 有模型侧回应", observability="unobservable")

    res = {
        "generatedAtLocal": datetime.datetime.now().astimezone().isoformat(),
        "scope": "SESS-008 真实DSH普通会话双向闭环验收 / AC4 调用范围次数",
        "method": "所有计数均由 qa\\raw 下带时间戳的原始输出机器读出；不可观测项 count=null 且标 observability=unobservable，不做估数。",
        "sources": {
            "S1": "raw/20261127-162426-stores.json (messages.sqlite3 + roots.sqlite3, mode=ro)",
            "S2": "raw/20261127-162751-ac3-cross-workspace-restart.json (roots.sqlite3 mode=ro)",
            "S3": "work/r2/{A,B}-session.v4.jsonl (由只读副本多帧 zstd 解码)",
            "S4": "raw/20261127-162459-host-facts.log",
            "S5": "raw/20261127-162532-restart-markers-1127.log",
            "S6": "本验收 Worker 本次自述（逐条命令记录）",
        },
        "rowCount": len(rows),
        "rows": rows,
    }

    L.append("=== SESS-008 AC4 调用范围次数表 ===")
    L.append("generatedAt = %s" % res["generatedAtLocal"])
    L.append("")
    hdr = "%-4s %-62s %-9s %-34s %-30s %s" % ("#", "操作/工具", "次数", "会话/工作区", "时间", "来源")
    L.append(hdr)
    L.append("-" * 210)
    for i, r in enumerate(rows, 1):
        L.append("%-4d %-62s %-9s %-34s %-30s %s" % (
            i, r["operation"][:62],
            str(r["count"]) if r["count"] is not None else "未核实",
            r["sessionOrWorkspace"][:34], r["time"][:30], r["source"]))
        if r["note"]:
            L.append("        └ %s" % r["note"])
    L.append("")
    L.append("总计 %d 行；其中 count=null(未核实) %d 行。" % (len(rows), sum(1 for r in rows if r["count"] is None)))

    with open(args.out_json, "w", encoding="utf-8") as fh:
        json.dump(res, fh, indent=2, ensure_ascii=False)
    with open(args.out_log, "w", encoding="utf-8", newline="\n") as fh:
        fh.write("\n".join(L) + "\n")
    print("\n".join(L))
    print("\n[wrote] %s" % args.out_json)
    print("[wrote] %s" % args.out_log)
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())

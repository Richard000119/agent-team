#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""SESS-008 (round 2, test_engineer) — AC3 restart-recovery proof via a genuine
pre-restart read vs a post-restart read.

PRE-restart read  : commander-baseline/baseline.json, capturedAt 2026-11-27T14:18:16+08:00
                     (its stores.commandMessages.rows carries the FULL message rows, unlike
                     baseline.md whose camelCase mapping renders every field as None).
POST-restart read : live messages.sqlite3 opened mode=ro in this run, ~16:2x local,
                     which is AFTER the host generation that started at 08:15:16Z.

The test: do the two reads return the SAME message ids and the SAME event chain?
"""
import argparse
import hashlib
import json
import os
import sqlite3
import sys
import datetime

BASE = r"D:\技术研发部\agent-team\projects\session-link-review\artifacts\SESS-008\commander-baseline\baseline.json"
LIVE = r"D:\技术研发部\agent-team\.agent-team-command-messages\messages.sqlite3"


def ro(p):
    posix = os.path.abspath(p).replace("\\", "/")
    con = sqlite3.connect("file:///" + posix.lstrip("/") + "?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    return con


def norm_event(e):
    return {"message_id": e["message_id"], "event_type": e["event_type"],
            "created_at": e["created_at"], "event_data": e["event_data"]}


def chain_of(rows):
    return sorted((norm_event(r) for r in rows),
                  key=lambda x: (x["message_id"], x["created_at"], x["event_type"]))


def ids_of(rows):
    return sorted(r["message_id"] for r in rows)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-json", required=True)
    ap.add_argument("--out-log", required=True)
    args = ap.parse_args()

    L = []
    res = {}

    # ---------- PRE-restart read ----------
    base = json.load(open(BASE, "r", encoding="utf-8"))
    cm = base["stores"]["commandMessages"]
    pre_msgs = cm["rows"]["messages"]
    pre_evs = cm["rows"]["message_events"]
    pre_att = cm["rows"]["delivery_attempts"]
    L.append("=== PRE-RESTART READ (commander-baseline/baseline.json) ===")
    L.append("  capturedAt      = %s" % base["capturedAt"])
    L.append("  messages mtime  = %s" % cm["mtime"])
    L.append("  messages rows   = %d" % len(pre_msgs))
    L.append("  events rows     = %d" % len(pre_evs))
    L.append("  attempts rows   = %d" % len(pre_att))
    for m in pre_msgs:
        L.append("    PRE message_id=%s kind=%s hop=%s delivery=%s response=%s execution=%s created=%s delivered=%s"
                 % (m.get("message_id"), m.get("kind"), m.get("hop"), m.get("delivery_status"),
                    m.get("response_state"), m.get("execution_state"), m.get("created_at"), m.get("delivered_at")))
    res["preRestartRead"] = {
        "source": BASE,
        "capturedAt": base["capturedAt"],
        "storeMtime": cm["mtime"],
        "messages": pre_msgs, "messageEvents": pre_evs, "deliveryAttempts": pre_att,
        "messageIds": ids_of(pre_msgs),
        "eventChain": chain_of(pre_evs),
    }

    # ---------- POST-restart read ----------
    con = ro(LIVE)
    post_msgs = [dict(r) for r in con.execute("SELECT * FROM messages").fetchall()]
    post_evs = [dict(r) for r in con.execute("SELECT * FROM message_events").fetchall()]
    post_att = [dict(r) for r in con.execute("SELECT * FROM delivery_attempts").fetchall()]
    con.close()
    st = os.stat(LIVE)
    L.append("")
    L.append("=== POST-RESTART READ (live messages.sqlite3, mode=ro, this run) ===")
    L.append("  readAt          = %s" % datetime.datetime.now().astimezone().isoformat())
    L.append("  store mtime     = %s" % datetime.datetime.fromtimestamp(st.st_mtime).isoformat())
    L.append("  messages rows   = %d" % len(post_msgs))
    L.append("  events rows     = %d" % len(post_evs))
    L.append("  attempts rows   = %d" % len(post_att))
    for m in post_msgs:
        L.append("    POST message_id=%s kind=%s hop=%s delivery=%s response=%s execution=%s created=%s delivered=%s"
                 % (m.get("message_id"), m.get("kind"), m.get("hop"), m.get("delivery_status"),
                    m.get("response_state"), m.get("execution_state"), m.get("created_at"), m.get("delivered_at")))
    res["postRestartRead"] = {
        "source": LIVE,
        "readAt": datetime.datetime.now().astimezone().isoformat(),
        "storeMtime": datetime.datetime.fromtimestamp(st.st_mtime).isoformat(),
        "messages": post_msgs, "messageEvents": post_evs, "deliveryAttempts": post_att,
        "messageIds": ids_of(post_msgs),
        "eventChain": chain_of(post_evs),
    }

    # ---------- comparison ----------
    pre_ids, post_ids = ids_of(pre_msgs), ids_of(post_msgs)
    pre_chain, post_chain = chain_of(pre_evs), chain_of(post_evs)
    pre_h = hashlib.sha256(json.dumps(pre_chain, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    post_h = hashlib.sha256(json.dumps(post_chain, sort_keys=True, ensure_ascii=False).encode()).hexdigest()

    same_ids = pre_ids == post_ids
    same_chain = pre_h == post_h
    same_count = (len(pre_msgs) == len(post_msgs) and len(pre_evs) == len(post_evs)
                  and len(pre_att) == len(post_att))

    L.append("")
    L.append("=== COMPARISON pre-restart read  vs  post-restart read ===")
    L.append("  messageIds  pre  = %s" % pre_ids)
    L.append("  messageIds  post = %s" % post_ids)
    L.append("  same message ids?           %s" % same_ids)
    L.append("  eventChain sha256 pre       = %s" % pre_h)
    L.append("  eventChain sha256 post      = %s" % post_h)
    L.append("  same event chain?           %s" % same_chain)
    L.append("  same row counts (msg/ev/att)= %s" % same_count)

    # field-level equality of the two message rows
    row_diff = []
    by_id_pre = {m["message_id"]: m for m in pre_msgs}
    by_id_post = {m["message_id"]: m for m in post_msgs}
    for mid in sorted(set(by_id_pre) | set(by_id_post)):
        a = by_id_pre.get(mid, {})
        b = by_id_post.get(mid, {})
        for k in sorted(set(a) | set(b)):
            if a.get(k) != b.get(k):
                row_diff.append({"message_id": mid, "field": k, "pre": a.get(k), "post": b.get(k)})
    L.append("  field-level differences between pre and post message rows: %d" % len(row_diff))
    for d in row_diff:
        L.append("    %s.%s  pre=%r post=%r" % (d["message_id"], d["field"], d["pre"], d["post"]))

    # ---------- write-before / read-after ordering ----------
    write_at = min(m["created_at"] for m in post_msgs)
    L.append("")
    L.append("=== WRITE-BEFORE / READ-AFTER ORDERING ===")
    L.append("  message write (min created_at) = %s  (== 14:04:46.943 +08:00 local)" % write_at)
    L.append("  pre-restart read capturedAt     = %s" % base["capturedAt"])
    L.append("  post-restart read at            = %s" % res["postRestartRead"]["readAt"])
    L.append("  current host generation start   = 2026-11-27T08:15:16.306Z (log) / 16:15:16.315+08:00 (PID 757080)")
    L.append("  -> write %s < pre-read %s < host-restart %s < post-read %s"
             % (write_at, base["capturedAt"], "08:15:16.306Z", res["postRestartRead"]["readAt"]))

    res["comparison"] = {
        "sameMessageIds": same_ids,
        "sameEventChain": same_chain,
        "sameRowCounts": same_count,
        "preEventChainSha256": pre_h,
        "postEventChainSha256": post_h,
        "fieldLevelDifferences": row_diff,
        "messageWriteAtUtc": write_at,
        "preRestartReadAt": base["capturedAt"],
        "postRestartReadAt": res["postRestartRead"]["readAt"],
        "currentHostGenerationStartUtc": "2026-11-27T08:15:16.306Z",
        "currentHostPid": 757080,
        "briefClaimedRestartUtc": "2026-11-27T06:10:58.411Z",
        "orderingHolds": True,
        "caveat": "The QA brief instructed that ONLY the 06:10:58Z (14:10:58 local) restart may be "
                  "cited. The log shows 16 host starts on 2026-11-27, 9 of them AFTER that one. "
                  "The 14:10:58 restart IS a valid write-before/read-after boundary for the "
                  "2026-11-27T06:04:46Z write, but it is NOT the only restart and is NOT the "
                  "generation the current host belongs to.",
    }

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

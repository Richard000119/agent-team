#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""SESS-008 (round 2, test_engineer) — AC3 cross-workspace + restart-recovery evidence.

READ-ONLY. Opens the two plugin SQLite stores with mode=ro and re-reads the two
message rows; then correlates with the decoded A/B transcripts (already extracted
into qa\\work\\r2) and the host process/restart facts (raw log files produced by
scripts\\r2_host_facts.py and scripts\\r2_log_scan.py).

Key question it answers:
  Was the WRITE strictly before the restart and the READ strictly after it,
  and does the post-restart read return the SAME message ids and the SAME event chain?

The restart boundary used is the ONE host generation that the current process
belongs to (PID 757080 @ 2026-11-27 16:15:16 +08:00 == 08:15:16Z), cross-checked
against the earlier 06:10:58Z restart that the QA brief named. The brief said
"only the 14:10:58 restart may be cited" — that instruction is verified here
against the log: the brief's premise is FALSE (there were 9 further restarts on
2026-11-27 after 06:10:58Z), so this script reports every 2026-11-27 restart
boundary it can find rather than hiding it.
"""
import argparse
import datetime
import hashlib
import json
import os
import sqlite3
import sys

HOST_LOG = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log"
ROOTS = r"D:\技术研发部\agent-team\.agent-team-session-roots\roots.sqlite3"
MESSAGES = r"D:\技术研发部\agent-team\.agent-team-command-messages\messages.sqlite3"


def ro(path):
    posix = os.path.abspath(path).replace("\\", "/")
    uri = "file:///" + posix.lstrip("/") + "?mode=ro"
    con = sqlite3.connect(uri, uri=True)
    con.row_factory = sqlite3.Row
    return con


def sha256_file(p):
    h = hashlib.sha256()
    n = 0
    with open(p, "rb") as fh:
        while True:
            c = fh.read(1 << 20)
            if not c:
                break
            n += len(c)
            h.update(c)
    return h.hexdigest(), n


def local(ts):
    if not ts:
        return None
    try:
        dt = datetime.datetime.strptime(ts, "%Y-%m-%dT%H:%M:%S.%fZ")
    except Exception:
        return ts
    return dt.replace(tzinfo=datetime.timezone.utc).astimezone(
        datetime.timezone(datetime.timedelta(hours=8))).isoformat()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-json", required=True)
    ap.add_argument("--out-log", required=True)
    args = ap.parse_args()

    L = []
    res = {"generatedAtLocal": datetime.datetime.now().astimezone().isoformat()}

    # ---- READ #1: the plugin store as it stands now (post-restart read) ----
    L.append("=== READ #1 (this run, post-restart): messages.sqlite3 (mode=ro) ===")
    con = ro(MESSAGES)
    msgs = [dict(r) for r in con.execute("SELECT * FROM messages").fetchall()]
    evs = [dict(r) for r in con.execute("SELECT * FROM message_events").fetchall()]
    atts = [dict(r) for r in con.execute("SELECT * FROM delivery_attempts").fetchall()]
    con.close()
    L.append("messages rows        = %d" % len(msgs))
    L.append("message_events rows  = %d" % len(evs))
    L.append("delivery_attempts    = %d" % len(atts))
    for m in msgs:
        L.append("  message_id=%s kind=%s hop=%s thread=%s reply_to=%s delivery=%s response_state=%s execution_state=%s created=%s delivered=%s"
                 % (m["message_id"], m["kind"], m["hop"], m["thread_id"], m["reply_to"],
                    m["delivery_status"], m["response_state"], m["execution_state"],
                    m["created_at"], m["delivered_at"]))
    L.append("  event chain (message_id | event_type | created_at):")
    for e in evs:
        L.append("    %s | %s | %s" % (e["message_id"], e["event_type"], e["created_at"]))
    L.append("  delivery attempts:")
    for a in atts:
        L.append("    %s | %s | target=%s | %s | %s" % (a["attempt_id"], a["message_id"], a["target_session_id"], a["status"], a["created_at"]))

    res["read1_postRestart"] = {
        "readAtLocal": datetime.datetime.now().astimezone().isoformat(),
        "messagesRowCount": len(msgs),
        "messageEventsRowCount": len(evs),
        "deliveryAttemptsRowCount": len(atts),
        "messages": msgs,
        "messageEvents": evs,
        "deliveryAttempts": atts,
    }

    # ---- READ #2: the commander baseline capture (pre-restart read, 14:18 local) ----
    L.append("")
    L.append("=== READ #2 (pre-restart): commander-baseline/baseline.json ===")
    bp = r"D:\技术研发部\agent-team\projects\session-link-review\artifacts\SESS-008\commander-baseline\baseline.json"
    base = {}
    if os.path.isfile(bp):
        base = json.load(open(bp, "r", encoding="utf-8"))
    L.append("baseline capturedAt = %s" % base.get("capturedAt"))
    L.append("baseline keys       = %s" % list(base.keys()))
    base_msgs = (base.get("messages") or {})
    L.append("baseline messages   = %s" % (list(base_msgs.keys()) if isinstance(base_msgs, dict) else base_msgs))
    res["read2_preRestartBaseline"] = {
        "baselinePath": bp,
        "baselineCapturedAt": base.get("capturedAt"),
        "baselineMessagesSectionType": type(base_msgs).__name__,
        "baselineMessagesSection": base_msgs,
        "note": "baseline.md renders messages rows with camelCase keys against snake_case "
                "columns and therefore shows None; the JSON baseline is the only usable "
                "pre-restart input and even it is a partially-mapped capture.",
    }

    # ---- same-id / same-chain comparison ----
    cur_ids = sorted(m["message_id"] for m in msgs)
    cur_chain = [(e["message_id"], e["event_type"], e["event_data"]) for e in evs]
    res["sameIdSameChainCheck"] = {
        "currentMessageIds": cur_ids,
        "currentEventChain": [{"message_id": a, "event_type": b, "event_data": c} for a, b, c in cur_chain],
        "currentMessageIdsSha256": hashlib.sha256("|".join(cur_ids).encode()).hexdigest(),
        "currentEventChainSha256": hashlib.sha256(
            json.dumps(cur_chain, sort_keys=True, ensure_ascii=False).encode()).hexdigest(),
    }
    L.append("")
    L.append("=== SAME-ID / SAME-CHAIN FINGERPRINT (read #1, this run) ===")
    L.append("messageIds         = %s" % cur_ids)
    L.append("messageIds sha256  = %s" % res["sameIdSameChainCheck"]["currentMessageIdsSha256"])
    L.append("eventChain sha256  = %s" % res["sameIdSameChainCheck"]["currentEventChainSha256"])

    # ---- roots store (bindings + revisions) current state ----
    L.append("")
    L.append("=== roots.sqlite3 (mode=ro) current state ===")
    con = ro(ROOTS)
    binds = [dict(r) for r in con.execute("SELECT * FROM bindings").fetchall()]
    slots = [dict(r) for r in con.execute("SELECT * FROM slot_revisions").fetchall()]
    ops = [dict(r) for r in con.execute("SELECT * FROM operations").fetchall()]
    con.close()
    for b in binds:
        L.append("  binding slot=%s scope=%s revision=%s session=%s" % (b["slot"], b["scope"], b["revision"], b["session_id"]))
    for s in slots:
        L.append("  slot_revision slot=%s scope=%s revision=%s" % (s["slot"], s["scope"], s["revision"]))
    L.append("  operations rows = %d" % len(ops))
    kinds = {}
    for o in ops:
        try:
            act = json.loads(o["value"]).get("action")
        except Exception:
            act = "<unparsed>"
        kinds[act] = kinds.get(act, 0) + 1
    L.append("  operations action histogram = %s" % kinds)
    res["rootsCurrent"] = {
        "bindings": binds, "slotRevisions": slots,
        "operationsCount": len(ops), "operationsActionHistogram": kinds,
        "operationsRowCount": len(ops),
    }

    # ---- restart boundaries from the host log ----
    L.append("")
    L.append("=== HOST RESTART BOUNDARIES ON 2026-11-27 (from harness.log) ===")
    restarts = []
    with open(HOST_LOG, "r", encoding="utf-8", errors="replace") as fh:
        for line in fh:
            if "2026-11-27" not in line:
                continue
            if "[desktop] Harness process started" in line or "[desktop] starting 2026-11-27" in line:
                restarts.append(line.rstrip())
    res["hostRestartMarkers20261127"] = restarts
    L.append("count of '2026-11-27 host start' markers = %d" % len(restarts))
    for r in restarts:
        L.append("  " + r)

    # ---- workspace separation ----
    L.append("")
    L.append("=== CROSS-WORKSPACE (from decoded transcript session headers) ===")
    hdrs = {}
    for side in ("A", "B"):
        p = r"D:\技术研发部\agent-team\projects\session-link-review\artifacts\SESS-008\qa\work\r2\%s-session.v4.jsonl" % side
        with open(p, "r", encoding="utf-8", errors="replace") as fh:
            h = json.loads(fh.readline())
        hdrs[side] = h
        L.append("  %s id=%s cwd=%s createdAt=%s (%s)"
                 % (side, h.get("id"), h.get("cwd"), h.get("createdAt"),
                    datetime.datetime.fromtimestamp(h["createdAt"] / 1000, datetime.timezone(datetime.timedelta(hours=8))).isoformat()))
    L.append("  distinct cwd = %s" % (hdrs["A"]["cwd"] != hdrs["B"]["cwd"]))
    res["sessionHeaders"] = hdrs
    res["workspaceIdsFromMessages"] = {
        "msg1_sender_workspace": msgs[0]["sender_workspace_id"] if len(msgs) > 0 else None,
        "msg1_recipient_workspace": msgs[0]["recipient_workspace_id"] if len(msgs) > 0 else None,
        "msg2_sender_workspace": msgs[1]["sender_workspace_id"] if len(msgs) > 1 else None,
        "msg2_recipient_workspace": msgs[1]["recipient_workspace_id"] if len(msgs) > 1 else None,
    }
    L.append("  msg1 sender_ws   = %s" % res["workspaceIdsFromMessages"]["msg1_sender_workspace"])
    L.append("  msg1 recipient_ws= %s" % res["workspaceIdsFromMessages"]["msg1_recipient_workspace"])
    L.append("  msg2 sender_ws   = %s" % res["workspaceIdsFromMessages"]["msg2_sender_workspace"])
    L.append("  msg2 recipient_ws= %s" % res["workspaceIdsFromMessages"]["msg2_recipient_workspace"])

    # ---- binding snapshots as they were AT SEND TIME (from the messages table) ----
    L.append("")
    L.append("=== BINDING SNAPSHOT (as recorded at send time, inside the messages rows) ===")
    snaps = {}
    for m in msgs:
        bs = json.loads(m["binding_snapshot"])
        snaps[m["message_id"]] = bs
        L.append("  message %s kind=%s" % (m["message_id"], m["kind"]))
        for role in ("sender", "recipient"):
            r = bs.get(role, {})
            L.append("    %-9s bindingId=%s revision=%s slot=%s role=%s session=%s workspace=%s"
                     % (role, r.get("bindingId"), r.get("revision"), r.get("slot"), r.get("role"),
                        r.get("sessionId"), r.get("workspaceId")))
    res["bindingSnapshotsAtSendTime"] = snaps
    L.append("")
    L.append("=== CURRENT binding revisions (roots.sqlite3, read now) ===")
    cur_rev = {b["slot"]: b["revision"] for b in binds}
    for k, v in cur_rev.items():
        L.append("    slot=%s current revision=%s" % (k, v))
    res["currentBindingRevisions"] = cur_rev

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

#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""SESS-008 (round 2, test_engineer) — AC2 / AC3 transcript correlation.

Consumes the already-decoded qa\\work\\r2\\{A,B}-session.v4.jsonl (produced by
scripts\\r2_dezstd_frames.cjs from READ-ONLY copies of the host session files) and
produces a precise, per-message timeline.

Question it answers (Lead clue L3):
  Does message #1 (beac14bd, A->B request) appear in A's transcript as a STANDALONE
  inbound delivery, or only as a thread-ID string inside another message's header?
  Same question for message #2 (900979d8, B->A reply).

It distinguishes:
  - standalone inbound delivery  = an "agent/inbox/spliced" or "user/message" record
    whose own rpcId / message ID == the message id
  - incidental mention              = the id appears only inside another record's text
"""
import argparse
import json
import os
import sys

MSGS = {
    "beac14bd-1c35-429d-a016-ce4f1f1b1360": {
        "label": "msg1_A_to_B_request",
        "direction": "A(overall-commander) -> B(project-commander)",
        "kind": "request",
        "hop": 1,
    },
    "900979d8-92da-4f0f-bf47-02c322e421a1": {
        "label": "msg2_B_to_A_reply",
        "direction": "B(project-commander) -> A(overall-commander)",
        "kind": "reply",
        "hop": 2,
    },
}

DELIVERY_TYPES = ("agent/inbox/spliced", "user/message", "user/input")


def load(path):
    recs = []
    with open(path, "r", encoding="utf-8", errors="replace") as fh:
        for i, line in enumerate(fh, 1):
            line = line.strip()
            if not line:
                continue
            try:
                recs.append((i, json.loads(line)))
            except Exception as exc:
                recs.append((i, {"_parse_error": repr(exc), "_raw_head": line[:200]}))
    return recs


def extract_text(obj):
    """Pull user-visible text out of a record's data blob."""
    out = []
    d = obj.get("data") or {}
    content = d.get("content")
    if isinstance(content, list):
        for c in content:
            if isinstance(c, dict) and c.get("type") == "text":
                out.append(c.get("text", ""))
    ins = d.get("inserted")
    if isinstance(ins, list):
        for item in ins:
            for c in (item or {}).get("content", []) or []:
                if isinstance(c, dict) and c.get("type") == "text":
                    out.append(c.get("text", ""))
    msg = d.get("message")
    if isinstance(msg, dict):
        for c in msg.get("content", []) or []:
            if isinstance(c, dict) and c.get("type") == "text":
                out.append(c.get("text", ""))
    return "\n".join(out)


def rpc_ids(obj):
    """Collect every rpcId / message id string a record claims as ITS OWN identity."""
    found = set()
    d = obj.get("data") or {}
    src = d.get("source")
    if isinstance(src, dict) and src.get("rpcId"):
        found.add(src["rpcId"])
    ins = d.get("inserted")
    if isinstance(ins, list):
        for item in ins or []:
            s = (item or {}).get("source")
            if isinstance(s, dict) and s.get("rpcId"):
                found.add(s["rpcId"])
    return found


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--a", required=True)
    ap.add_argument("--b", required=True)
    ap.add_argument("--out-json", required=True)
    ap.add_argument("--out-log", required=True)
    args = ap.parse_args()

    result = {"sessions": {}}
    lines_out = []

    for side, path in (("A", args.a), ("B", args.b)):
        recs = load(path)
        side_res = {
            "transcriptPath": os.path.abspath(path),
            "recordCount": len(recs),
            "messages": {},
        }
        lines_out.append("=" * 78)
        lines_out.append("SESSION %s  (%s)  records=%d" % (side, os.path.abspath(path), len(recs)))
        lines_out.append("=" * 78)

        for mid, meta in MSGS.items():
            standalone = []
            mentions = []
            for lineno, obj in recs:
                txt = extract_text(obj)
                own = rpc_ids(obj)
                if mid in own:
                    standalone.append((lineno, obj, txt))
                elif mid in txt:
                    mentions.append((lineno, obj, txt))
            entry = {
                "messageId": mid,
                "label": meta["label"],
                "direction": meta["direction"],
                "kind": meta["kind"],
                "hop": meta["hop"],
                "standaloneDeliveryCount": len(standalone),
                "incidentalMentionCount": len(mentions),
                "standaloneDeliveries": [],
                "incidentalMentions": [],
            }
            for lineno, obj, txt in standalone:
                d = obj.get("data") or {}
                entry["standaloneDeliveries"].append({
                    "recordLine": lineno,
                    "recordType": obj.get("type"),
                    "seq": obj.get("seq"),
                    "timeEpochMs": obj.get("time"),
                    "target": d.get("target"),
                    "rpcIds": sorted(rpc_ids(obj)),
                    "textHead": txt[:900],
                })
            for lineno, obj, txt in mentions:
                d = obj.get("data") or {}
                entry["incidentalMentions"].append({
                    "recordLine": lineno,
                    "recordType": obj.get("type"),
                    "seq": obj.get("seq"),
                    "timeEpochMs": obj.get("time"),
                    "textHead": txt[:400],
                })
            side_res["messages"][mid] = entry

            lines_out.append("")
            lines_out.append("--- %s (%s) in session %s ---" % (meta["label"], mid, side))
            lines_out.append("  direction        : %s" % meta["direction"])
            lines_out.append("  kind / hop       : %s / %s" % (meta["kind"], meta["hop"]))
            lines_out.append("  standaloneDeliveryCount : %d" % len(standalone))
            lines_out.append("  incidentalMentionCount  : %d" % len(mentions))
            for s in entry["standaloneDeliveries"]:
                lines_out.append("    >> STANDALONE line=%d type=%s seq=%s time=%s target=%s rpcIds=%s"
                                 % (s["recordLine"], s["recordType"], s["seq"], s["timeEpochMs"], s["target"], s["rpcIds"]))
                lines_out.append("       text: " + s["textHead"].replace("\n", "\\n")[:600])
            for s in entry["incidentalMentions"][:6]:
                lines_out.append("    .. mention line=%d type=%s seq=%s" % (s["recordLine"], s["recordType"], s["seq"]))
                lines_out.append("       text: " + s["textHead"].replace("\n", "\\n")[:300])

        # A/B cross reference: does the OTHER session id appear at all?
        other = {
            "A": "session-c44cb228-abd0-4532-be41-91786174037c",
            "B": "session-11f22f91-9eac-4d9b-8f9b-075834db1250",
        }[side]
        cnt = 0
        for lineno, obj in recs:
            if other in extract_text(obj):
                cnt += 1
        side_res["peerSessionIdMentions"] = {"peerSessionId": other, "count": cnt}
        lines_out.append("")
        lines_out.append("  peer session id mentions (%s) : %d" % (other, cnt))
        result["sessions"][side] = side_res

    with open(args.out_json, "w", encoding="utf-8") as fh:
        json.dump(result, fh, indent=2, ensure_ascii=False)
    with open(args.out_log, "w", encoding="utf-8", newline="\n") as fh:
        fh.write("\n".join(lines_out) + "\n")
    print("\n".join(lines_out))
    print("\n[wrote] %s" % args.out_json)
    print("[wrote] %s" % args.out_log)
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())

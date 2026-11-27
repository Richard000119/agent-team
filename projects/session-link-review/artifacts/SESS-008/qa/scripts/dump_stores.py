#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""SESS-008 AC2/AC3/AC4: read-only dump of the plugin stores.

Enforces read-only opens: file:...?mode=ro with uri=True. No PRAGMA writes, no VACUUM.
Usage: python dump_stores.py --roots <roots.sqlite3> --messages <messages.sqlite3> --out <json>
"""
import argparse
import json
import os
import sqlite3
import sys


def ro_connect(path):
    posix = os.path.abspath(path).replace("\\", "/")
    uri = "file:///" + posix.lstrip("/") + "?mode=ro"
    con = sqlite3.connect(uri, uri=True)
    con.row_factory = sqlite3.Row
    return con, uri


def table_names(con):
    cur = con.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
    return [r[0] for r in cur.fetchall()]


def dump_db(path):
    out = {"path": os.path.abspath(path), "exists": os.path.isfile(path)}
    if not out["exists"]:
        return out
    st = os.stat(path)
    import datetime
    out["bytes"] = st.st_size
    out["mtimeLocal"] = datetime.datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]
    out["mtimeUtc"] = datetime.datetime.fromtimestamp(st.st_mtime, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
    con, uri = ro_connect(path)
    try:
        out["openUri"] = uri
        out["journalModeReadOnlyQuery"] = con.execute("PRAGMA journal_mode").fetchone()[0]
        tables = {}
        for t in table_names(con):
            cols = [r[1] for r in con.execute('PRAGMA table_info("%s")' % t).fetchall()]
            rows = [dict(r) for r in con.execute('SELECT * FROM "%s"' % t).fetchall()]
            tables[t] = {"columns": cols, "rowCount": len(rows), "rows": rows}
        out["tables"] = tables
        out["tableRowCounts"] = {k: v["rowCount"] for k, v in tables.items()}
    finally:
        con.close()
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--roots", required=True)
    ap.add_argument("--messages", required=True)
    ap.add_argument("--out", default=None)
    args = ap.parse_args()
    result = {
        "roots": dump_db(args.roots),
        "messages": dump_db(args.messages),
    }
    payload = json.dumps(result, indent=2, ensure_ascii=False)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as fh:
            fh.write(payload)
    for key in ("roots", "messages"):
        d = result[key]
        print("## %s %s exists=%s bytes=%s mtime=%s journal=%s" % (
            key, d["path"], d["exists"], d.get("bytes"), d.get("mtimeLocal"), d.get("journalModeReadOnlyQuery")))
        for t, rec in (d.get("tables") or {}).items():
            print("   table %-20s rows=%-3d cols=%s" % (t, rec["rowCount"], ",".join(rec["columns"])))
    m = result["messages"].get("tables", {}).get("messages", {}).get("rows", [])
    print("## messages full rows (JSON, one per line)")
    for r in m:
        print(json.dumps(r, ensure_ascii=False, sort_keys=True))
    print("## message_events full rows")
    for r in result["messages"].get("tables", {}).get("message_events", {}).get("rows", []):
        print(json.dumps(r, ensure_ascii=False, sort_keys=True))
    print("## delivery_attempts full rows")
    for r in result["messages"].get("tables", {}).get("delivery_attempts", {}).get("rows", []):
        print(json.dumps(r, ensure_ascii=False, sort_keys=True))
    print("## bindings full rows")
    for r in result["roots"].get("tables", {}).get("bindings", {}).get("rows", []):
        print(json.dumps(r, ensure_ascii=False, sort_keys=True))
    print("## operations full rows")
    for r in result["roots"].get("tables", {}).get("operations", {}).get("rows", []):
        print(json.dumps(r, ensure_ascii=False, sort_keys=True))
    print("## slot_revisions full rows")
    for r in result["roots"].get("tables", {}).get("slot_revisions", {}).get("rows", []):
        print(json.dumps(r, ensure_ascii=False, sort_keys=True))


if __name__ == "__main__":
    sys.exit(main())

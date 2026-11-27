#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
rev_stores.py -- SESS-008 独立复核方自写脚本
只读（mode=ro）打开两个 SQLite：
  D:\\技术研发部\\agent-team\\.agent-team-session-roots\\roots.sqlite3
  D:\\技术研发部\\agent-team\\.agent-team-command-messages\\messages.sqlite3
全量导出 bindings / slot_revisions / operations / messages / message_events / delivery_attempts
以及 messages 表逐字段原值（snake_case 列名直接取，不做 camelCase 映射）。
"""
import sys, os, json, time, sqlite3, pathlib

sys.stdout.reconfigure(encoding="utf-8")

ROOTS = r"D:\技术研发部\agent-team\.agent-team-session-roots\roots.sqlite3"
MSGS = r"D:\技术研发部\agent-team\.agent-team-command-messages\messages.sqlite3"

OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None


def ro(path):
    uri = "file:" + path.replace("\\", "/") + "?mode=ro"
    con = sqlite3.connect(uri, uri=True)
    con.row_factory = sqlite3.Row
    return con


def dump_table(con, name):
    cur = con.execute("SELECT * FROM %s" % name)
    rows = [dict(r) for r in cur.fetchall()]
    cols = [d[0] for d in cur.description]
    return cols, rows


def main():
    res = {"generatedAtLocal": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
           "script": "rev_stores.py (independent reviewer rewrite)",
           "mode": "ro"}
    for label, path, tables in (
        ("roots", ROOTS, ["bindings", "slot_revisions", "operations"]),
        ("messages", MSGS, ["messages", "message_events", "delivery_attempts"]),
    ):
        st = os.stat(path)
        info = {"path": path, "fileBytes": st.st_size,
                "mtimeLocal": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(st.st_mtime)),
                "mtimeEpoch": st.st_mtime}
        con = ro(path)
        info["tables"] = {}
        for t in tables:
            cols, rows = dump_table(con, t)
            info["tables"][t] = {"rowCount": len(rows), "columns": cols, "rows": rows}
        con.close()
        res[label] = info

    # 摘要打印
    print("=== 独立重读 SQLite（mode=ro）===")
    for label in ("roots", "messages"):
        info = res[label]
        print(f"[{label}] {info['path']}")
        print(f"  bytes={info['fileBytes']} mtime={info['mtimeLocal']}")
        for t, d in info["tables"].items():
            print(f"  {t}: rows={d['rowCount']}")

    m = res["messages"]["tables"]["messages"]
    print("\n--- messages 逐字段原值 ---")
    for r in m["rows"]:
        for k in m["columns"]:
            v = r[k]
            if k == "content" and isinstance(v, str) and len(v) > 400:
                v = v[:400] + f"...[TRUNC len={len(r[k])}]"
            print(f"  {k} = {v!r}")
        print("  " + "-" * 40)

    print("\n--- message_events ---")
    for r in res["messages"]["tables"]["message_events"]["rows"]:
        print("  ", {k: (str(v)[:160] if isinstance(v, str) else v) for k, v in r.items()})
    print("\n--- delivery_attempts ---")
    for r in res["messages"]["tables"]["delivery_attempts"]["rows"]:
        print("  ", {k: (str(v)[:160] if isinstance(v, str) else v) for k, v in r.items()})
    print("\n--- bindings ---")
    for r in res["roots"]["tables"]["bindings"]["rows"]:
        print("  ", {k: (str(v)[:300] if isinstance(v, str) else v) for k, v in r.items()})
    print("\n--- slot_revisions ---")
    for r in res["roots"]["tables"]["slot_revisions"]["rows"]:
        print("  ", {k: (str(v)[:300] if isinstance(v, str) else v) for k, v in r.items()})
    print("\n--- operations (action histogram) ---")
    ops = res["roots"]["tables"]["operations"]["rows"]
    hist = {}
    for r in ops:
        hist[r.get("action")] = hist.get(r.get("action"), 0) + 1
    print("  total:", len(ops), " histogram:", hist)
    for r in ops:
        print("  ", {k: (str(v)[:120] if isinstance(v, str) else v) for k, v in r.items()})

    if OUT is not None:
        OUT.parent.mkdir(parents=True, exist_ok=True)
        with open(OUT, "w", encoding="utf-8") as f:
            json.dump(res, f, ensure_ascii=False, indent=2, default=str)
        print("\nJSON written:", OUT)


if __name__ == "__main__":
    main()

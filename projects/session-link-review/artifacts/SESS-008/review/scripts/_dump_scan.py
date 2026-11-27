import sys, json, re
sys.stdout.reconfigure(encoding="utf-8")
p = sys.argv[1]
d = json.load(open(p, encoding="utf-8"))
print("COUNTS:", json.dumps(d["counts"], ensure_ascii=False, indent=2))
print("\n--- 请选择主会话 lines (first 30) ---")
for r in d["mainlines"][:30]:
    print("  L%-8d %s %s" % (r[0], r[1], r[2][:220]))
print("\n--- dsh-agent-team log lines (first 40) ---")
for r in d["pluginlines"][:40]:
    print("  L%-8d %s %s" % (r[0], r[1], r[2][:220]))
print("\n--- launch requested (first 25) ---")
for r in d["launches"][:25]:
    print("  L%-8d %s %s" % (r[0], r[1], r[2][:220]))
print("\n--- profile maintenance (first 25) ---")
for r in d["maintenance"][:25]:
    print("  L%-8d %s %s" % (r[0], r[1], r[2][:220]))
print("\n--- processStarted after 06:20Z ---")
for r in d["started_after_0620Z"]:
    print("  L%-8d %s %s" % (r[0], r[1], r[2][:220]))
print("\n--- ESM 2026-11-27 lines ---")
for r in d["esm_2026_11_27"][:20]:
    print("  L%-8d %s %s" % (r[0], r[1], r[2][:220]))

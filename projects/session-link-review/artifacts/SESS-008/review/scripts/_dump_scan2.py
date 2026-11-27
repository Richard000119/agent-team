import sys, json
sys.stdout.reconfigure(encoding="utf-8")
d = json.load(open(sys.argv[1], encoding="utf-8"))

def day(r):
    return (r[1] or "")[:10]

print("=== 请选择主会话 (dsh-agent-team) 按日统计 ===")
from collections import Counter
c = Counter(day(r) for r in d["mainlines"])
for k in sorted(c):
    print("  ", k, c[k])
print("\n--- 2026-11-27 的 请选择主会话 行 ---")
for r in d["mainlines"]:
    if day(r) == "2026-11-27":
        print("  L%-8d %s %s" % (r[0], r[1], r[2][:220]))

print("\n=== dsh-agent-team 行 按日统计 ===")
c2 = Counter(day(r) for r in d["pluginlines"])
for k in sorted(c2):
    print("  ", k, c2[k])
print("\n--- 2026-11-27 的 dsh-agent-team 行 (前 30) ---")
n = 0
for r in d["pluginlines"]:
    if day(r) == "2026-11-27":
        print("  L%-8d %s %s" % (r[0], r[1], r[2][:220]))
        n += 1
        if n >= 30:
            break

print("\n=== 2026-11-27 'Harness process started' 全 16 次 ===")
for r in d["processStarted_2026_11_27"]:
    print("  L%-8d %s %s" % (r[0], r[1], r[2][:200]))

print("\n=== 2026-11-27 'Harness process exited (signal ...)' 全 16 次 ===")
for r in d["exits_2026_11_27"]:
    print("  L%-8d %s %s" % (r[0], r[1], r[2][:200]))

print("\n=== ESM 错误行按日统计 ===")
import re
all_esm = d["esm_2026_11_27"]
print("  2026-11-27 ESM 行数:", len(all_esm))
for r in all_esm[:8]:
    print("  L%-8d %s" % (r[0], r[1]))

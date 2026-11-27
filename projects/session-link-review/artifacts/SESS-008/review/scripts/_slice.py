import sys
sys.stdout.reconfigure(encoding="utf-8")
p = sys.argv[1]
marker = sys.argv[2]
n = int(sys.argv[3]) if len(sys.argv) > 3 else 8000
data = open(p, "rb").read()
# 去掉可能的 UTF-16 BOM / UTF-8 BOM
for enc in ("utf-8-sig", "utf-16", "utf-8"):
    try:
        t = data.decode(enc)
        break
    except Exception:
        continue
else:
    t = data.decode("utf-8", "replace")
i = t.find(marker)
if i < 0:
    print("MARKER NOT FOUND:", marker)
    print(t[:2000])
else:
    print(t[i:i + n])

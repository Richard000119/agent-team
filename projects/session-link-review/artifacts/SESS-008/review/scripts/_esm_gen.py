import sys, json, re, os, time
sys.stdout.reconfigure(encoding="utf-8")
LOG = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log"

# 1) ESM 错误行：提取完整上下文，看是否提及 0.1.15 / generation
lines = []
with open(LOG, "r", encoding="utf-8", errors="replace") as f:
    for i, ln in enumerate(f, 1):
        if "ERR_UNSUPPORTED_ESM_URL_SCHEME" in ln:
            lines.append((i, ln.rstrip()))
print("total ESM lines:", len(lines))
print("\n=== 第一条 ESM 错误（完整）===")
print(lines[0][1][:1200])
print("\n=== 2026-11-27 14:10-14:15 本地 = 06:10-06:15Z 窗口内的 ESM 行 ===")
ts_re = re.compile(r"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)")
inwin = []
for i, ln in lines:
    m = ts_re.search(ln)
    if m and "2026-11-27T06:1" in m.group(1):
        inwin.append((i, m.group(1), ln))
print("count:", len(inwin))
for i, t, ln in inwin[:6]:
    print(f"  L{i} {t}")
    print("     ", ln[:1000])
    print()

# 2) 找 0.1.15 generation 提及
print("\n=== 含 '0.1.15' 的行 (最后 12) ===")
with open(LOG, "r", encoding="utf-8", errors="replace") as f:
    hits = [(i, ln.rstrip()) for i, ln in enumerate(f, 1) if "0.1.15" in ln]
print("count:", len(hits))
for i, ln in hits[-12:]:
    print(f"  L{i}: {ln[:500]}")

# 3) live generation 目录
GEN = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\.generations\live"
print("\n=== live generation 目录 ===")
if os.path.isdir(GEN):
    for d in sorted(os.listdir(GEN)):
        print("  ", d)
else:
    print("  NOT FOUND:", GEN)

# 4) 16:15:16Z 代际（08:15:16Z 之后）的所有 plugin 相关行
print("\n=== 08:15:16Z 之后的行中含 dsh-agent / agent-team / nanmicoder 的（最多 40）===")
ts_re2 = re.compile(r"(2026-11-27T(?:08:1[5-9]|08:[2-5]\d|09)\d*:\d{2}\.\d{3}Z)")
cnt = 0
with open(LOG, "r", encoding="utf-8", errors="replace") as f:
    for i, ln in enumerate(f, 1):
        if not ts_re2.search(ln):
            continue
        if "dsh-agent" in ln or "agent-team" in ln or "nanmicoder" in ln:
            print(f"  L{i}: {ln.rstrip()[:400]}")
            cnt += 1
            if cnt >= 40:
                break
print("  (shown", cnt, ")")

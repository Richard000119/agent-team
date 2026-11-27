import sys, re, os
sys.stdout.reconfigure(encoding="utf-8")
LOG = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log"

# 取 06:11:05Z 那组 ESM 错误的完整上下文（前后各 40 行）
target = 199894
buf = []
with open(LOG, "r", encoding="utf-8", errors="replace") as f:
    for i, ln in enumerate(f, 1):
        if target - 40 <= i <= target + 45:
            buf.append((i, ln.rstrip()))
        if i > target + 45:
            break
print("=== 06:11:05Z ESM 错误上下文 (L%d 附近) ===" % target)
for i, ln in buf:
    print(f"L{i}: {ln[:700]}")

import sys, os, json, time, subprocess
sys.stdout.reconfigure(encoding="utf-8")
QA = r"D:\技术研发部\agent-team\projects\session-link-review\artifacts\SESS-008\qa"
acc = json.load(open(os.path.join(QA, "ac4-call-counts.json"), encoding="utf-8"))
rows = acc.get("rows", [])
print("rows[0] =", json.dumps(rows[0], ensure_ascii=False, indent=2))
print("\nrows[24] (DSH 进程数行) =", json.dumps(rows[24], ensure_ascii=False, indent=2))
print("\nrows[25] (重启行) =", json.dumps(rows[25], ensure_ascii=False, indent=2))
print("\nrows[32] (未核实行) =", json.dumps(rows[32], ensure_ascii=False, indent=2))
print("\n所有 row 的 key 集合:", sorted({k for r in rows for k in r}))
print("\n各行 label/id 预览:")
for r in rows:
    print("  ", {k: r.get(k) for k in ("id", "label", "count", "observability", "session") if k in r})

print("\n=== 进程数差异核查 ===")
for i in range(3):
    ps = subprocess.run(["powershell", "-NoProfile", "-Command",
        "Get-Process -Name 'DSH Desktop' -ErrorAction SilentlyContinue | Select-Object Id,StartTime | Sort-Object StartTime | Format-Table -AutoSize | Out-String -Width 120"],
        capture_output=True, text=True, timeout=120)
    print(f"--- 取样 {i+1} @ {time.strftime('%H:%M:%S')} ---")
    print(ps.stdout.strip())
    time.sleep(2)

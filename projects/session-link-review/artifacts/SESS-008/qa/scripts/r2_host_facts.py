#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""SESS-008 (round 2, test_engineer) — host process / port facts via PowerShell.

READ-ONLY: queries Get-NetTCPConnection and Get-Process only. Never stops/kills/starts
any process, never changes the profile.

Usage: python r2_host_facts.py --out-log <path>
"""
import argparse
import datetime
import json
import subprocess
import sys

PS = r"""
$ErrorActionPreference='Continue'
Write-Output "=== NOW (local) ==="
Write-Output ((Get-Date).ToString('yyyy-MM-ddTHH:mm:ss.fffK'))
Write-Output ""
Write-Output "=== LISTENERS ON PORT 43129 ==="
$c = Get-NetTCPConnection -LocalPort 43129 -State Listen -ErrorAction SilentlyContinue
if ($c) { $c | Select-Object LocalAddress,LocalPort,OwningProcess,State | Format-Table -AutoSize | Out-String -Width 200 }
else { Write-Output "(no listener found)" }
Write-Output ""
Write-Output "=== PROCESS DETAIL FOR EACH LISTENER ==="
foreach ($l in $c) {
  Write-Output ("--- PID {0} ---" -f $l.OwningProcess)
  $p = Get-Process -Id $l.OwningProcess -ErrorAction SilentlyContinue
  if ($p) {
    Write-Output ("Id           = {0}" -f $p.Id)
    Write-Output ("ProcessName  = {0}" -f $p.ProcessName)
    Write-Output ("StartTime    = {0}" -f $p.StartTime.ToString('yyyy-MM-ddTHH:mm:ss.fffK'))
    Write-Output ("StartTimeUtc = {0}" -f $p.StartTime.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ'))
    Write-Output ("Path         = {0}" -f $p.Path)
  } else { Write-Output "(process not found)" }
}
Write-Output ""
Write-Output "=== ALL 'DSH Desktop' PROCESSES (sorted by StartTime) ==="
Get-Process -Name 'DSH Desktop' -ErrorAction SilentlyContinue |
  Select-Object Id,ProcessName,@{n='StartTime';e={$_.StartTime.ToString('yyyy-MM-ddTHH:mm:ss.fff')}} |
  Sort-Object StartTime | Format-Table -AutoSize | Out-String -Width 200
"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-log", required=True)
    args = ap.parse_args()
    ps = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", PS],
                        capture_output=True, text=True, encoding="utf-8", errors="replace")
    out = ps.stdout or ""
    if ps.stderr:
        out += "\n=== STDERR ===\n" + ps.stderr
    out += "\n=== exit code: %d ===\n" % ps.returncode
    with open(args.out_log, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(out)
    print(out)
    print("[wrote] %s" % args.out_log)
    return 0


if __name__ == "__main__":
    sys.exit(main())

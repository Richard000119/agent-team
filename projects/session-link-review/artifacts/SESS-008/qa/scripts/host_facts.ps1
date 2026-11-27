# SESS-008 AC1: load recipe + host facts (read-only)
# Usage: powershell -File host_facts.ps1
$ErrorActionPreference = 'Continue'

function Section($t) { Write-Output ""; Write-Output ("=== " + $t + " ===") }

Section "clock"
Write-Output ("now_local=" + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss.fff zzz'))
Write-Output ("now_utc=" + (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ'))

$prof = Join-Path $env:APPDATA 'dsh-desktop\harness\profiles\web'
Section "profile package.json dependency line for dsh-agent-team"
$pj = Join-Path $prof 'package.json'
Write-Output ("path=" + $pj)
if (Test-Path $pj) {
  $txt = Get-Content $pj -Raw -Encoding UTF8
  $txt -split "`n" | Select-String -Pattern 'dsh-agent-team' -SimpleMatch | ForEach-Object { Write-Output ("  " + $_.Line.Trim()) }
  Write-Output ("packageJsonSha256=" + (Get-FileHash $pj -Algorithm SHA256).Hash.ToLower())
  Write-Output ("packageJsonBytes=" + (Get-Item $pj).Length)
  Write-Output ("packageJsonMtime=" + (Get-Item $pj).LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss.fff'))
} else { Write-Output "MISSING" }

Section "profile cordis.patch.yml (dsh-agent-team fragment)"
$cy = Join-Path $prof 'cordis.patch.yml'
Write-Output ("path=" + $cy)
if (Test-Path $cy) {
  $c = Get-Content $cy -Encoding UTF8
  Write-Output ("lines=" + $c.Count + " bytes=" + (Get-Item $cy).Length + " sha256=" + (Get-FileHash $cy -Algorithm SHA256).Hash.ToLower() + " mtime=" + (Get-Item $cy).LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss.fff'))
  Write-Output "--- grep -n dsh-agent-team and the following 6 lines ---"
  for ($i = 0; $i -lt $c.Count; $i++) {
    if ($c[$i] -match 'dsh-agent-team') {
      $start = [Math]::Max(0, $i - 2)
      $end = [Math]::Min($c.Count - 1, $i + 6)
      for ($j = $start; $j -le $end; $j++) { Write-Output ("{0,4}: {1}" -f ($j + 1), $c[$j]) }
      Write-Output "      ---"
    }
  }
} else { Write-Output "MISSING" }

Section "installed package dir stat"
$inst = Join-Path $prof 'node_modules\dsh-agent-team'
if (Test-Path $inst) {
  $d = Get-Item $inst
  Write-Output ("installedPath=" + $d.FullName)
  Write-Output ("dirMtime=" + $d.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss.fff'))
  Write-Output ("dirCreationTime=" + $d.CreationTime.ToString('yyyy-MM-dd HH:mm:ss.fff'))
}

Section "host process / port"
$conns = Get-NetTCPConnection -LocalPort 43129 -State Listen -ErrorAction SilentlyContinue
foreach ($c in $conns) {
  Write-Output ("listen=" + $c.LocalAddress + ":" + $c.LocalPort + " pid=" + $c.OwningProcess + " state=" + $c.State + " creationTime=" + $c.CreationTime.ToString('yyyy-MM-dd HH:mm:ss.fff'))
  $p = Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue
  if ($p) {
    Write-Output ("pid=" + $p.Id + " name=" + $p.ProcessName + " startTime=" + $p.StartTime.ToString('yyyy-MM-dd HH:mm:ss.fff') + " path=" + $p.Path)
    try {
      $cim = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $p.Id)
      Write-Output ("cmdline=" + $cim.CommandLine)
      Write-Output ("parentPid=" + $cim.ParentProcessId + " creationDate=" + $cim.CreationDate)
    } catch { Write-Output ("cim_error=" + $_.Exception.Message) }
  }
}

Section "all 'DSH Desktop' processes (NOT all are the host)"
Get-Process -Name 'DSH Desktop' -ErrorAction SilentlyContinue | Sort-Object StartTime | ForEach-Object {
  Write-Output ("pid=" + $_.Id + " start=" + $_.StartTime.ToString('yyyy-MM-dd HH:mm:ss.fff') + " memMB=" + [Math]::Round($_.WorkingSet64/1MB,1))
}

Section "harness.log stat"
$log = Join-Path $env:APPDATA 'dsh-desktop\logs\harness.log'
if (Test-Path $log) {
  $li = Get-Item $log
  Write-Output ("path=" + $li.FullName + " bytes=" + $li.Length + " mtime=" + $li.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss.fff'))
} else { Write-Output "MISSING" }

Section "done"

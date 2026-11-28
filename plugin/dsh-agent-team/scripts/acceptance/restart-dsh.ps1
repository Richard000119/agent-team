# 重启 DSH Desktop，让已安装的 dsh-agent-team@0.7.0-rc.59 世代生效。
# 用法（普通 PowerShell 窗口，不要在自己的会话里跑）：
#   pwsh -File scripts/acceptance/restart-dsh.ps1
#
# 只重启桌面进程，不动任何工作区数据；会话记录与账本都在磁盘上。
$ErrorActionPreference = 'Stop'
$exe = Join-Path $env:LOCALAPPDATA 'Programs\DSH Desktop\DSH Desktop.exe'
if (-not (Test-Path $exe)) { throw "找不到 DSH Desktop 可执行文件：$exe" }

$running = Get-Process -Name 'DSH Desktop' -ErrorAction SilentlyContinue
if ($running) {
  Write-Host "停止 DSH Desktop（$($running.Count) 个进程）…"
  $running | Stop-Process -Force
  Start-Sleep -Seconds 3
}
Write-Host "重新启动 $exe"
Start-Process -FilePath $exe
Write-Host '已启动。等界面出来后，在 plugin/dsh-agent-team 下执行：'
Write-Host '  node scripts/acceptance/field-acceptance.mjs --phase preflight'
Write-Host '  node scripts/acceptance/field-acceptance.mjs --phase run'

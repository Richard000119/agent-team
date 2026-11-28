# 重启 DSH Desktop，让已安装的 dsh-agent-team@0.7.0-rc.59 世代生效，并自动跑现场验收。
#
# 为什么必须重启：插件模块在宿主进程内已加载，安装新世代只改磁盘，
# 运行中的进程仍答旧版本（实测重启前 /api/agent-team 仍报 0.7.0-rc.54）。
#
# 用法（独立 PowerShell 窗口，或由别的进程拉起；不要在 DSH 自己的会话里前台跑，
# 因为它会把当前会话一起结束）：
#   pwsh -File scripts/acceptance/restart-dsh.ps1
#   pwsh -File scripts/acceptance/restart-dsh.ps1 -DelaySeconds 8      # 稍后动手
#   pwsh -File scripts/acceptance/restart-dsh.ps1 -SkipAcceptance      # 只重启
#
# 只重启桌面进程，不动任何工作区数据；会话记录与账本都在磁盘上。
param(
  [int] $DelaySeconds = 0,
  [int] $WaitSeconds = 180,
  [switch] $SkipAcceptance
)

$ErrorActionPreference = 'Stop'
# acceptance -> scripts -> dsh-agent-team -> plugin -> 仓库根
$repo = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)))
$evidence = Join-Path $repo 'projects\batch-traceability\artifacts\BT-ACCEPT-01\evidence'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$log = Join-Path $evidence "restart-$stamp.log"
New-Item -ItemType Directory -Force -Path $evidence | Out-Null

function Write-Log([string] $message) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $message
  Write-Host $line
  Add-Content -Path $log -Value $line -Encoding utf8
}

Write-Log "restart-dsh.ps1 start (delay=$DelaySeconds wait=$WaitSeconds skipAcceptance=$($SkipAcceptance.IsPresent))"
if ($DelaySeconds -gt 0) {
  Write-Log "等待 $DelaySeconds 秒，让前台会话把当前轮收尾…"
  Start-Sleep -Seconds $DelaySeconds
}

$exe = Join-Path $env:LOCALAPPDATA 'Programs\DSH Desktop\DSH Desktop.exe'
if (-not (Test-Path $exe)) { throw "找不到 DSH Desktop 可执行文件：$exe" }

$running = Get-Process -Name 'DSH Desktop' -ErrorAction SilentlyContinue
if ($running) {
  Write-Log "停止 DSH Desktop（$($running.Count) 个进程，pid $($running.Id -join ','))"
  $running | Stop-Process -Force
  Start-Sleep -Seconds 3
} else {
  Write-Log 'DSH Desktop 未在运行，直接启动'
}

Write-Log "启动 $exe"
Start-Process -FilePath $exe

# 端口由宿主自己选，等它起来后从监听表里找出答得通的 HTTP 端口。
$base = $null
$deadline = (Get-Date).AddSeconds($WaitSeconds)
while (-not $base -and (Get-Date) -lt $deadline) {
  Start-Sleep -Seconds 2
  $pids = (Get-Process -Name 'DSH Desktop' -ErrorAction SilentlyContinue).Id
  if (-not $pids) { continue }
  $ports = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
    Where-Object { $pids -contains $_.OwningProcess } |
    Select-Object -ExpandProperty LocalPort -Unique
  foreach ($port in $ports) {
    if ($port -lt 1024) { continue }
    try {
      $probe = Invoke-WebRequest -Uri "http://127.0.0.1:$port/" -UseBasicParsing -TimeoutSec 3
      if ($probe.StatusCode -ge 200 -and $probe.StatusCode -lt 500) {
        $base = "http://127.0.0.1:$port"
        break
      }
    } catch { }
  }
}
if (-not $base) {
  Write-Log "在 $WaitSeconds 秒内没找到可用的界面端口；请手动打开界面后运行 field-acceptance.mjs"
  exit 2
}
Write-Log "界面端口：$base"

if ($SkipAcceptance) {
  Write-Log '按 -SkipAcceptance 跳过验收驱动'
  exit 0
}

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw '找不到 node' }
$acceptance = Join-Path $repo 'plugin\dsh-agent-team\scripts\acceptance\field-acceptance.mjs'
$pluginDir = Join-Path $repo 'plugin\dsh-agent-team'

Push-Location $pluginDir
try {
  foreach ($phase in @('preflight', 'run')) {
    Write-Log "phase $phase"
    $output = & $node $acceptance --phase $phase --base $base 2>&1
    $code = $LASTEXITCODE
    $output | ForEach-Object { Write-Log "  $_" }
    Write-Log "phase $phase exit=$code"
    if ($phase -eq 'preflight' -and $code -ne 0) {
      Write-Log '前置检查未通过：宿主仍是旧世代或动作缺失，验收不继续'
      exit $code
    }
  }
  Write-Log '验收驱动完成；重启后核对请再跑：node scripts/acceptance/field-acceptance.mjs --phase verify'
} finally {
  Pop-Location
}

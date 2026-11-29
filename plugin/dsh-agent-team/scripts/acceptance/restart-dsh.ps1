# 重启 DSH Desktop，让已安装的 dsh-agent-team@0.7.0-rc.59 世代生效，并自动跑现场验收。
#
# 为什么必须重启：插件模块在宿主进程内已加载，安装新世代只改磁盘，
# 运行中的进程仍答旧版本（实测重启前 /api/agent-team 仍报 0.7.0-rc.54）。
#
# 用法：本脚本必须由「不会被 DSH 进程树连坐」的父进程拉起，推荐 WMI：
#   Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
#     CommandLine = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<脚本路径>" -DelaySeconds 12'
#   }
# 直接在前台或作为 DSH 工具子进程跑会连坐自杀（2026-11-29 02:21 实测：停到一半脚本自己没了）。
#
# 只重启桌面进程，不动任何工作区数据；会话记录与账本都在磁盘上。
param(
  [int] $DelaySeconds = 0,
  [int] $WaitSeconds = 240,
  [switch] $SkipAcceptance
)

$ErrorActionPreference = 'Stop'
# acceptance -> scripts -> dsh-agent-team -> plugin -> 仓库根
$repo = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)))
$evidence = Join-Path $repo 'projects\batch-traceability\artifacts\BT-ACCEPT-01\evidence'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$log = Join-Path $evidence "restart-$stamp.log"
$marker = Join-Path $evidence 'restart-done.json'
New-Item -ItemType Directory -Force -Path $evidence | Out-Null

function Write-Log([string] $message) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $message
  Write-Host $line
  Add-Content -Path $log -Value $line -Encoding utf8
}

function Get-DshProcesses {
  @(Get-Process -Name 'DSH Desktop' -ErrorAction SilentlyContinue)
}

Write-Log "restart-dsh.ps1 start (delay=$DelaySeconds wait=$WaitSeconds skipAcceptance=$($SkipAcceptance.IsPresent)) self=$PID parent=$((Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId)"
if ($DelaySeconds -gt 0) {
  Write-Log "等待 $DelaySeconds 秒，让前台会话把当前轮收尾…"
  Start-Sleep -Seconds $DelaySeconds
}

$exe = Join-Path $env:LOCALAPPDATA 'Programs\DSH Desktop\DSH Desktop.exe'
if (-not (Test-Path $exe)) { throw "找不到 DSH Desktop 可执行文件：$exe" }

$running = Get-DshProcesses
if ($running.Count -gt 0) {
  Write-Log "停止 DSH Desktop（$($running.Count) 个进程，pid $(($running.Id) -join ',')）"
  foreach ($process in $running) {
    try {
      Stop-Process -Id $process.Id -Force -ErrorAction Stop
    } catch {
      Write-Log "  Stop-Process pid $($process.Id) 失败：$($_.Exception.Message)；改用 taskkill"
      & taskkill.exe /F /PID $process.Id *> $null
    }
  }
  Start-Sleep -Seconds 4
  $left = Get-DshProcesses
  if ($left.Count -gt 0) {
    Write-Log "仍有 $($left.Count) 个进程未退出：pid $(($left.Id) -join ',')；再等 4 秒"
    Start-Sleep -Seconds 4
    $left = Get-DshProcesses
  }
  Write-Log "停止后仍在运行：$(if ($left.Count -gt 0) { ($left.Id) -join ',' } else { '无' })"
} else {
  Write-Log 'DSH Desktop 未在运行，直接启动'
}

Write-Log "启动 $exe"
Start-Process -FilePath $exe
$startedAt = Get-Date

# 端口由宿主自己选，等它起来后从监听表里找出答得通的 HTTP 端口。
$base = $null
$deadline = (Get-Date).AddSeconds($WaitSeconds)
while (-not $base -and (Get-Date) -lt $deadline) {
  Start-Sleep -Seconds 3
  $pids = @((Get-DshProcesses).Id)
  if ($pids.Count -eq 0) { continue }
  $ports = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
    Where-Object { $pids -contains $_.OwningProcess } |
    Select-Object -ExpandProperty LocalPort -Unique)
  foreach ($port in $ports) {
    if ($port -lt 1024) { continue }
    try {
      $probe = Invoke-WebRequest -Uri "http://127.0.0.1:$port/" -UseBasicParsing -TimeoutSec 3
      # 401 的监听是同进程的裸 API 端口，不是可用界面；只有 200 才算。
      if ($probe.StatusCode -eq 200) {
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
Write-Log "界面端口：$base（新进程起于 $($startedAt.ToString('HH:mm:ss'))，可用端口：$($ports -join ',')）"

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
  # 刚起来时插件加载可能还没完，preflight 允许重试几次。
  $preflightCode = 1
  for ($attempt = 1; $attempt -le 5; $attempt++) {
    Write-Log "phase preflight（第 $attempt 次）"
    $output = & $node $acceptance --phase preflight --base $base 2>&1
    $preflightCode = $LASTEXITCODE
    $output | ForEach-Object { Write-Log "  $_" }
    if ($preflightCode -eq 0) { break }
    Start-Sleep -Seconds 5
  }
  Write-Log "phase preflight exit=$preflightCode"
  if ($preflightCode -ne 0) {
    Write-Log '前置检查未通过：宿主仍是旧世代或动作缺失，验收不继续'
    exit $preflightCode
  }

  foreach ($phase in @('run', 'verify')) {
    Write-Log "phase $phase"
    $output = & $node $acceptance --phase $phase --base $base 2>&1
    $code = $LASTEXITCODE
    $output | ForEach-Object { Write-Log "  $_" }
    Write-Log "phase $phase exit=$code"
  }
  Write-Log '验收驱动完成；证据见同目录 field-run.json 与本日志'
} finally {
  Pop-Location
  $summary = [ordered]@{
    finishedAt = (Get-Date).ToString('o')
    base = $base
    preflightExit = $preflightCode
    log = $log
  }
  $summary | ConvertTo-Json -Depth 4 | Set-Content -Path $marker -Encoding utf8
}

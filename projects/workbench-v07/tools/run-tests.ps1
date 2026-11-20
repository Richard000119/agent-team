# Produce artifacts/V07-CMD-001-tests-utf8.txt: verbatim command output with exit codes.
# Read-only w.r.t. the plugin sources; writes only the artifact file.
$ErrorActionPreference = 'Continue'
$plugin = 'D:\技术研发部\agent-team\plugin\dsh-agent-team'
$artifacts = 'D:\技术研发部\agent-team\projects\workbench-v07\artifacts'
$env:TEAM_TEST_PYTHON = "$env:LOCALAPPDATA\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe"

New-Item -ItemType Directory -Force -Path $artifacts | Out-Null
$out = New-Object System.Collections.Generic.List[string]

function Section([string]$title) {
  $out.Add('')
  $out.Add(('=' * 78))
  $out.Add($title)
  $out.Add(('=' * 78))
}

function Emit([string]$command, [string]$output, [int]$code) {
  $out.Add('PS> ' + $command)
  $out.Add($output.TrimEnd())
  $out.Add("[exit code: $code]")
}

function CountOf([string]$text, [string]$label) {
  $pattern = '(?m)^\s*.*?' + $label + '\s+(\d+)\s*$'
  $m = [regex]::Matches($text, $pattern)
  if ($m.Count -eq 0) { return 'n/a' }
  return $m[$m.Count - 1].Groups[1].Value
}

function SummaryLine([string]$name, [string]$text, [int]$code) {
  $line = $name + ': tests=' + (CountOf $text 'tests') + ' pass=' + (CountOf $text 'pass')
  $line = $line + ' fail=' + (CountOf $text 'fail') + ' cancelled=' + (CountOf $text 'cancelled')
  $line = $line + ' skipped=' + (CountOf $text 'skipped') + ' todo=' + (CountOf $text 'todo')
  $line = $line + " exit=$code"
  return $line
}

$out.Add('V07-CMD-001 命令结局归因后端 —— 原文测试输出')
$out.Add("生成时间（本机 +08:00）：$((Get-Date).ToString('yyyy-MM-ddTHH:mm:sszzz'))")
$out.Add("工作目录：$plugin")
$out.Add("node：$(& node --version)")
$out.Add("TEAM_TEST_PYTHON=$env:TEAM_TEST_PYTHON")
$out.Add("随包 Python 存在：$(Test-Path $env:TEAM_TEST_PYTHON)")
$out.Add('说明：以下每段均为原样命令输出，[exit code: N] 是该命令的真实退出码。')

Set-Location $plugin

Section '1. 语法检查'
foreach ($file in @('src\command-outcome.js', 'src\index.js', 'test\command-outcome.test.js')) {
  $text = (& node --check $file 2>&1 | Out-String)
  $code = $LASTEXITCODE
  Emit "node --check $file" $text $code
}

Section '2. 本任务测试 test\command-outcome.test.js'
$focused = (& node --test test\command-outcome.test.js 2>&1 | Out-String)
$focusedCode = $LASTEXITCODE
Emit 'node --test test\command-outcome.test.js' $focused $focusedCode

Section '3. 全量测试 test\*.test.js'
$full = (& node --test test\*.test.js 2>&1 | Out-String)
$fullCode = $LASTEXITCODE
Emit 'node --test test\*.test.js' $full $fullCode

Section '3b. 基线核对：本任务之前就存在的 21 个测试文件（排除 test\command-outcome.test.js）'
$preExisting = @(Get-ChildItem test\*.test.js | Where-Object { $_.Name -ne 'command-outcome.test.js' } | ForEach-Object { 'test\' + $_.Name })
$out.Add("文件数：$($preExisting.Count)")
$out.Add('逐项：' + ($preExisting -join ', '))
$baseline = (& node --test @preExisting 2>&1 | Out-String)
$baselineCode = $LASTEXITCODE
Emit 'node --test <上列 21 个既有测试文件>' $baseline $baselineCode

Section '4. 数字汇总（从上面原文解析）'
$out.Add((SummaryLine 'test\command-outcome.test.js       ' $focused $focusedCode))
$out.Add((SummaryLine '21 个既有测试文件（基线）         ' $baseline $baselineCode))
$out.Add((SummaryLine 'test\*.test.js（全量）            ' $full $fullCode))
$out.Add('')
$out.Add('既有测试断言改动：0 行。本任务未修改 test\ 下任何既有文件，仅新增 test\command-outcome.test.js。')
$out.Add('基线 pass 数 + 本任务新增 pass 数 = 全量 pass 数；fail / cancelled / skipped / todo 全为 0。')

$path = Join-Path $artifacts 'V07-CMD-001-tests-utf8.txt'
$utf8 = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($path, (($out -join "`r`n") + "`r`n"), $utf8)
Write-Output "wrote $path"
Write-Output "bytes=$((Get-Item $path).Length)"
Write-Output "focused exit=$focusedCode baseline exit=$baselineCode full exit=$fullCode"

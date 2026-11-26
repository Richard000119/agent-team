param([string]$Reason = '按CLI执行账本同步')
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$boardPath = Join-Path $taskRoot '.Codex/tasks/board.json'
$ledgerPath = Join-Path $taskRoot 'projects/session-link-review/tasks.json'
$board = Get-Content -LiteralPath $boardPath -Raw | ConvertFrom-Json
$ledger = Get-Content -LiteralPath $ledgerPath -Raw | ConvertFrom-Json
$stamp = [DateTimeOffset]::Now.ToString('o')
foreach ($task in $board.tasks) {
    $row = $ledger.tasks | Where-Object id -eq $task.id
    if (-not $row) { throw "Missing execution task: $($task.id)" }
    $state = switch ($row.status) {
        'completed' { 'Released' }
        'review' { 'Reviewing' }
        'in_progress' { if ($task.id -eq 'SESS-002') { 'Designing' } elseif ($task.id -in @('SESS-001','SESS-007','SESS-008')) { 'Testing' } else { 'Coding' } }
        'blocked' { if ($row.review -and $row.review.approved -eq $false) { 'Coding' } else { 'Failed' } }
        default { 'Backlog' }
    }
    $changed = $task.state -ne $state -or $task.execution_status -ne $row.status
    $task.state = $state
    $task.execution_status = $row.status
    $reviewRework = $row.status -eq 'blocked' -and $row.review -and $row.review.approved -eq $false
    $task.auto_trigger = $task.id -like 'SESS-*' -and $task.id -ne 'SESS-008' -and ($row.status -notin @('completed','blocked') -or $reviewRework)
    if ($reviewRework) { $task.next_agent = 'coder' }
    if ($row.status -eq 'review') { $task.next_agent = 'code-reviewer' }
    if ($row.status -eq 'completed') { $task.next_agent = $null }
    if ($changed) {
        $task.comments += @{ author='codex-commander'; at=$stamp; body="$Reason; CLI=$($row.status), assignee=$($row.assignee)" }
        $task.updated_at = $stamp
    }
}
$board.updated_at = $stamp
$board.objective = '在Codex普通会话完成DSH普通主会话创建、绑定与双向通信候选实现，后续到DSH真实验收'
$board.scheduling_policy = '用户已授权Codex普通会话实施SESS-001至007；自动接续并独立审查。SESS-008留待DSH真实验收，不以Codex结果替代。状态转换以CLI账本为执行入口。'
$board | ConvertTo-Json -Depth 14 | Set-Content -LiteralPath $boardPath -Encoding utf8
$board.tasks | Select-Object id,state,auto_trigger

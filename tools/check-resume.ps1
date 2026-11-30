[CmdletBinding()]
param(
    [Parameter(Mandatory, Position = 0)]
    [ValidatePattern('^[a-z0-9][a-z0-9_-]*$')]
    [string]$Slug
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$ledgerPath = "projects/$Slug/tasks.json"
$boardPath = '.Codex/tasks/board.json'
$ledgerFile = Join-Path $root $ledgerPath
$boardFile = Join-Path $root $boardPath
if (-not (Test-Path -LiteralPath $ledgerFile -PathType Leaf)) {
    throw "Ledger file not found: $ledgerPath"
}
if (-not (Test-Path -LiteralPath $boardFile -PathType Leaf)) {
    throw "Board file not found: $boardPath"
}
$ledger = Get-Content -LiteralPath $ledgerFile -Encoding UTF8 -Raw | ConvertFrom-Json
$board = Get-Content -LiteralPath $boardFile -Encoding UTF8 -Raw | ConvertFrom-Json
$byId = @{}
foreach ($task in $ledger.tasks) {
    $byId[$task.id] = $task
}

"Project: $Slug"
"Evidence: $boardPath, $ledgerPath, projects/$Slug/events.jsonl"
''
'Status differences'
$differences = @(
    foreach ($item in $board.tasks) {
        if (($item.execution_ledger -replace '\\', '/') -ne $ledgerPath) { continue }
        $id = $item.execution_task_id
        if (-not $id) { $id = $item.id }
        if (-not $byId.ContainsKey($id)) {
            "$($item.id): mapped task $id is missing. Check the board mapping."
            continue
        }
        $task = $byId[$id]
        if ($item.execution_status -eq $task.status) { continue }
        $action = switch ($task.status) {
            completed { 'Synchronize the recorded approval. Check release gates separately.' }
            in_progress { "Check the original session for assignee '$($task.assignee)' before resuming." }
            review { 'Route the submitted revision to an independent reviewer.' }
            blocked { 'Resolve the blocker before dispatch.' }
            pending { 'Check dependency readiness before dispatch.' }
            default { 'Inspect the ledger and event history.' }
        }
        "$id [board: $($item.state)/$($item.execution_status); ledger: $($task.status)] $action"
    }
)
if ($differences.Count) { $differences } else { 'None' }

''
'Awaiting independent review'
$review = @($ledger.tasks | Where-Object status -eq 'review')
if ($review.Count) { $review | ForEach-Object { "$($_.id) $($_.title)" } } else { 'None' }

''
'Ready to dispatch'
$ready = @(
    foreach ($task in $ledger.tasks) {
        if ($task.status -ne 'pending') { continue }
        $waiting = @($task.depends_on | Where-Object { -not $byId.ContainsKey($_) -or $byId[$_].status -ne 'completed' })
        if ($waiting.Count -eq 0) { "$($task.id) $($task.title)" }
    }
)
if ($ready.Count) { $ready } else { 'None' }

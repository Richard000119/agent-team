param(
    [string]$Reason = '按CLI执行账本同步',
    [string]$Root = (Split-Path -Parent $PSScriptRoot)
)
$ErrorActionPreference = 'Stop'
& node (Join-Path $PSScriptRoot 'session-link-sync-board.mjs') --root $Root --reason $Reason
if ($LASTEXITCODE -ne 0) { throw "Board synchronization failed ($LASTEXITCODE)" }

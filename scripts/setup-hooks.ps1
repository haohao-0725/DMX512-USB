# Point git at the versioned hooks in .githooks/.
# Run once after cloning / re-creating the repo:
#   powershell -ExecutionPolicy Bypass -File scripts\setup-hooks.ps1
$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot
try {
    git config core.hooksPath .githooks
    git config pull.rebase false
    git config merge.ff false
    Write-Host "core.hooksPath -> $(git config core.hooksPath)"
    Write-Host "merge.ff       -> $(git config merge.ff)"
} finally {
    Pop-Location
}

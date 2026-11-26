$ErrorActionPreference = 'Stop'
try {
    . (Join-Path $PSScriptRoot 'ProjectActions.ps1')
    exit (Test-ProjectEnvironment)
} catch {
    Write-Error $_ -ErrorAction Continue
    exit 1
}

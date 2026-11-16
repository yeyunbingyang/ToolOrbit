param([string]$HostAddress = '127.0.0.1', [int]$Port = 8765)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
try {
    . (Join-Path $PSScriptRoot 'ProjectActions.ps1')
    $check = Join-Path $PSScriptRoot 'check-env.ps1'
    $install = Join-Path $PSScriptRoot 'install-env.ps1'
    $installed = $false
    & $check
    $checkCode = $LASTEXITCODE
    while ($true) {
        if ($checkCode -eq 10 -and -not $installed) {
            & $install
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
            $installed = $true
            & $check
            $checkCode = $LASTEXITCODE
        }
        if ($checkCode -ne 0) { exit $checkCode }
        try {
            $appCode = Start-ProjectApplication -HostAddress $HostAddress -Port $Port
        } catch {
            Write-Error $_ -ErrorAction Continue
            $appCode = 1
        }
        if ($appCode -eq 0 -or $installed) { exit $appCode }
        & $check
        $checkCode = $LASTEXITCODE
        if ($checkCode -ne 10) { exit $appCode }
    }
} catch {
    Write-Error $_ -ErrorAction Continue
    exit 1
}

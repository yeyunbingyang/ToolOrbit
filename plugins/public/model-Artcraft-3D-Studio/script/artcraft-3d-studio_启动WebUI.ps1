param([ValidateSet('127.0.0.1')][string]$HostAddress = '127.0.0.1', [int]$Port = 28701)

$ErrorActionPreference = 'Stop'
try {
    . (Join-Path $PSScriptRoot 'ProjectActions.ps1')
    . (Join-Path $PSScriptRoot 'PluginWebPort.ps1')
    $fixedPort = $PSBoundParameters.ContainsKey('Port')
    $plannedPort = Show-PluginWebPort -PreferredPort $Port -Fixed:$fixedPort
    if ($null -eq $plannedPort) { exit 98 }
    $id = $MyInvocation.MyCommand.Name.Split('_')[0]
    $check = Join-Path $PSScriptRoot "${id}_环境检查.ps1"
    $install = Join-Path $PSScriptRoot "${id}_环境安装.ps1"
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
            $appCode = Invoke-PluginWebStart -PreferredPort $Port -PlannedPort $plannedPort -Fixed:$fixedPort -Start {
                param($selectedPort)
                Start-ProjectApplication -HostAddress $HostAddress -Port $selectedPort
            }
        } catch {
            Write-Error $_ -ErrorAction Continue
            $appCode = 1
        }
        if ($appCode -eq 98) { exit $appCode }
        if ($appCode -eq 0 -or $installed) { exit $appCode }
        & $check
        $checkCode = $LASTEXITCODE
        if ($checkCode -ne 10) { exit $appCode }
    }
} catch {
    Write-Error $_ -ErrorAction Continue
    exit 1
}

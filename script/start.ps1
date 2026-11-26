param([switch]$Web)

if (-not $env:TOOLORBIT_OPERATION_LOGGED) {
    . (Join-Path $PSScriptRoot 'OperationLog.ps1')
    $root = Split-Path -Parent $PSScriptRoot
    $name = if ($Web) { '启动网页' } else { '启动桌面' }
    exit (Invoke-LoggedPluginOperation -Name $name -Entry $PSCommandPath -ProjectRoot $root -Web:$Web)
}

$ErrorActionPreference = 'Stop'
try {
    . (Join-Path $PSScriptRoot 'OperationLog.ps1')
    Set-PluginOutputEncoding
    . (Join-Path $PSScriptRoot 'ProjectActions.ps1')
    if (-not (Test-ProjectStartupAvailable)) { exit 1 }
    $id = Split-Path -Leaf $projectRoot
    if ($Web) {
        . (Join-Path $PSScriptRoot 'PluginPortJob.ps1')
        Initialize-PluginPortJobType
        [ToolOrbitPluginPortJob]::Attach((Get-PluginPortJobName))
        Write-Host "[启动] $id · WebUI · 工作目录 $projectRoot · 计划监听 127.0.0.1:1421"
    } else {
        Write-Host "[启动] $id · 本机应用 · 工作目录 $projectRoot"
    }
    $appCode = Start-ProjectApplication -Web:$Web
    switch ($appCode) {
        0 { Write-Host '[退出] 应用正常退出，退出码 0。' }
        -1073741510 { Write-Host '[退出] 应用已中断。' }
        default { Write-Host "[退出] 应用执行失败，退出码 $appCode。" }
    }
    exit $appCode
} catch {
    Write-Error $_ -ErrorAction Continue
    exit (Get-PluginFailureCode -Failure $_)
}





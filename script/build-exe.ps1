if (-not $env:TOOLORBIT_OPERATION_LOGGED) {
    . (Join-Path $PSScriptRoot 'OperationLog.ps1')
    $root = Split-Path -Parent $PSScriptRoot
    exit (Invoke-LoggedPluginOperation -Name '打包EXE' -Entry $PSCommandPath -ProjectRoot $root)
}

$ErrorActionPreference = 'Stop'
try {
    . (Join-Path $PSScriptRoot 'OperationLog.ps1')
    Set-PluginOutputEncoding
    . (Join-Path $PSScriptRoot 'ProjectActions.ps1')
    Write-Host "[构建] 正在打包 Windows EXE · 工作目录 $projectRoot"
    $artifact = Build-ProjectExe
    if ([IO.Path]::GetExtension($artifact) -ne '.exe' -or
        -not (Test-Path -LiteralPath $artifact -PathType Leaf)) {
        throw '构建未返回有效的 EXE 文件。'
    }
    Write-Host "EXE 产物 $((Get-Item -LiteralPath $artifact).FullName)" -ForegroundColor Green
    exit 0
} catch {
    Write-Error $_ -ErrorAction Continue
    exit (Get-PluginFailureCode -Failure $_)
}

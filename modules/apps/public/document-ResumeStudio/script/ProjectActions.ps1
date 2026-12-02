$projectRoot = Split-Path -Parent $PSScriptRoot

function Test-ProjectEnvironment {
    foreach ($tool in @('node.exe')) {
        if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
            Write-Host "缺少 $tool，请先安装项目所需工具。"
            return 1
        }
    }
    foreach ($file in @('server.mjs')) {
        if (-not (Test-Path -LiteralPath (Join-Path $projectRoot $file))) {
            Write-Host "项目文件缺失：$file"
            return 1
        }
    }
    return 0
}
function Install-ProjectEnvironment {
    Push-Location -LiteralPath $projectRoot
    try {
        throw '请先补齐环境检查报告中的条件。'
    } finally { Pop-Location }
}
function Start-ProjectApplication {
    param([string]$HostAddress, [int]$Port, [switch]$OpenBrowser)
    Push-Location -LiteralPath $projectRoot
    try {
        
        if ($HostAddress -ne '127.0.0.1') { throw '仅支持 127.0.0.1。' }
        $env:PORT = [string]$Port
        $env:OPEN_BROWSER = if ($OpenBrowser -and $env:TOOLORBIT_MANAGED_PLUGIN -ne '1') { '1' } else { '0' }
        & node.exe server.mjs | Out-Host
        return $LASTEXITCODE
    } finally { Pop-Location }
}

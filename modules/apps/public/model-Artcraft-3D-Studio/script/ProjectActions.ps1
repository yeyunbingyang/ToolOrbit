$projectRoot = Split-Path -Parent $PSScriptRoot

function Test-ProjectEnvironment {
    foreach ($tool in @('node.exe', 'npm.cmd')) {
        if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
            Write-Host "缺少 $tool，请先安装项目所需工具。"
            return 1
        }
    }
    foreach ($file in @('./package.json')) {
        if (-not (Test-Path -LiteralPath (Join-Path $projectRoot $file))) {
            Write-Host "项目文件缺失：$file"
            return 1
        }
    }
    foreach ($file in @('./node_modules')) {
        if (-not (Test-Path -LiteralPath (Join-Path $projectRoot $file))) {
            Write-Host "运行环境缺项：$file"
            return 10
        }
    }
    return 0
}
function Install-ProjectEnvironment {
    Push-Location -LiteralPath $projectRoot
    try {
        & npm.cmd --prefix '.' ci | Out-Host
        if ($LASTEXITCODE -ne 0) { throw "环境安装失败，退出码 $LASTEXITCODE。" }
    } finally { Pop-Location }
}
function Start-ProjectApplication {
    param([string]$HostAddress, [int]$Port)
    Push-Location -LiteralPath $projectRoot
    try {
        
        $env:PORT = [string]$Port
        $env:ARTCRAFT_HOST = $HostAddress
        if ($HostAddress -ne '127.0.0.1') { throw '仅支持 127.0.0.1。' }
        & (Join-Path $projectRoot 'script/Start.ps1') -Action run | Out-Host
        return $LASTEXITCODE
    } finally { Pop-Location }
}

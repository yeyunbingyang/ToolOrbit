$projectRoot = Split-Path -Parent $PSScriptRoot

$projectPython = Join-Path $projectRoot 'venv-workbench/Scripts/python.exe'
function Test-ProjectEnvironment {
    if (-not (Test-Path -LiteralPath (Join-Path $projectRoot 'BaiduPanFilesTransfers.py') -PathType Leaf)) {
        Write-Host '应用入口缺失。'
        return 1
    }
    if (-not (Test-Path -LiteralPath $projectPython -PathType Leaf)) {
        if (-not (Get-Command python.exe -ErrorAction SilentlyContinue)) {
            Write-Host '请先安装项目所需的 Python。'
            return 1
        }
        return 10
    }
    & $projectPython -c 'import requests, retrying, ttkbootstrap, flask, playwright, keyring' 2>$null
    if ($LASTEXITCODE -ne 0) { return 10 }
    return 0
}
function Install-ProjectEnvironment {
    Push-Location -LiteralPath $projectRoot
    try {
        if (-not (Test-Path -LiteralPath $projectPython -PathType Leaf)) {
            & python.exe -m venv 'venv-workbench' | Out-Host
            if ($LASTEXITCODE -ne 0) { throw '创建虚拟环境失败。' }
        }
        & $projectPython -m pip install -r requirements.txt | Out-Host
        if ($LASTEXITCODE -ne 0) { throw '安装 Python 依赖失败。' }
    } finally { Pop-Location }
}
function Start-ProjectApplication {
    param([string]$HostAddress, [int]$Port)
    $env:PYTHONUTF8 = '1'
    $env:PYTHONIOENCODING = 'utf-8'
    if ($HostAddress -ne '127.0.0.1') { throw '此服务仅支持 127.0.0.1。' }
    Push-Location -LiteralPath $projectRoot
    try {
        & $projectPython -u 'BaiduPanFilesTransfers.py' --web --port $Port --no-browser | Out-Host
        return $LASTEXITCODE
    } finally { Pop-Location }
}

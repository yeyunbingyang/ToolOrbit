$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $(Split-Path -Parent $PSScriptRoot)
$pluginPython = Join-Path $(Split-Path -Parent $PSScriptRoot) 'venv-workbench/Scripts/python.exe'

function Test-Dependencies {
    if (-not (Test-Path -LiteralPath $pluginPython)) { return $false }
    & $pluginPython -c 'import requests, retrying, ttkbootstrap, flask, playwright, keyring' 2>$null
    return $LASTEXITCODE -eq 0
}

function Install-Dependencies {
    if (Test-Dependencies) { return }
    if (-not (Test-Path -LiteralPath $pluginPython)) {
        & python -m venv venv-workbench
        if ($LASTEXITCODE -ne 0) { throw '无法创建插件专用 Python 环境。' }
    }
    & $pluginPython -m pip install -r requirements.txt
    if ($LASTEXITCODE -ne 0) { throw '安装插件依赖失败。' }
}

do {
    Write-Host '[1] 启动 WebUI  [2] 环境检查  [3] 环境安装  [0] 退出' -ForegroundColor Cyan
    $choice = Read-Host '选择'
    try {
        switch ($choice) {
            '1' { Install-Dependencies; & $pluginPython BaiduPanFilesTransfers.py --web }
            '2' { if (Test-Dependencies) { Write-Host '环境可用' } else { Write-Host '环境有缺项' } }
            '3' { Install-Dependencies }
        }
    } catch { Write-Host $_ -ForegroundColor Red }
} while ($choice -ne '0')

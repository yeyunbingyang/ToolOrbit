$projectRoot = Split-Path -Parent $PSScriptRoot
$localPython = Join-Path $projectRoot '.runtime/venv/Scripts/python.exe'

function Test-ProjectEnvironment {
    $systemPython = Get-Command python.exe -ErrorAction SilentlyContinue
    if (!(Test-Path -LiteralPath $localPython) -and !$systemPython) {
        Write-Host '[检查] 未找到 Python。'
        return 1
    }
    $python = if (Test-Path -LiteralPath $localPython) { $localPython } else { $systemPython.Source }
    Push-Location -LiteralPath $projectRoot
    try {
        & $python -X utf8 -c 'import fastapi, uvicorn, multipart' 2>$null
        if ($LASTEXITCODE -eq 0) { return 0 }
        Write-Host '[检查] Python 依赖缺失。'
        if ($systemPython) { return 10 }
        return 1
    } finally { Pop-Location }
}

function Install-ProjectEnvironment {
    Push-Location -LiteralPath $projectRoot
    try {
        if (!(Test-Path -LiteralPath $localPython)) {
            & python.exe -m venv .runtime/venv | Out-Host
            Assert-PluginCommandSucceeded -ExitCode $LASTEXITCODE -Stage '创建项目环境'
        }
        & $localPython -m pip install -r .software-manager/app/requirements.txt | Out-Host
        Assert-PluginCommandSucceeded -ExitCode $LASTEXITCODE -Stage '安装项目依赖'
    } finally { Pop-Location }
}

function Start-ProjectApplication {
    param([string]$HostAddress, [int]$Port)
    $python = if (Test-Path -LiteralPath $localPython) { $localPython } else { (Get-Command python.exe).Source }
    Push-Location -LiteralPath $projectRoot
    try {
        & $python -X utf8 -u ".software-manager/app/main.py" --host $HostAddress --port $Port | Out-Host
        return $LASTEXITCODE
    } finally { Pop-Location }
}

$projectRoot = Split-Path -Parent $PSScriptRoot

function Test-ProjectEnvironment {
    if (-not (Get-Command python.exe -ErrorAction SilentlyContinue)) {
        Write-Host '[检查] WebUI 需要 Windows 上可用的 Python 3。'
        return 1
    }
    & python.exe -c 'import http.server, sys; sys.exit(sys.version_info < (3, 8))'
    if ($LASTEXITCODE -ne 0) { Write-Host '[检查] WebUI 需要 Python 3.8 或更新版本。'; return 1 }
    foreach ($file in @('script/backup-full-env.bat', 'script/restore-full-env.bat', 'web/server.py', 'web/index.html')) {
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
    param([string]$HostAddress, [int]$Port)
    & python.exe -X utf8 -u (Join-Path $projectRoot 'web/server.py') $HostAddress $Port | Out-Host
    return $LASTEXITCODE
}

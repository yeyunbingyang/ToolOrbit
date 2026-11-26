param(
    [ValidateSet('run', 'check', 'setup', 'build')]
    [string]$Action = 'run',
    [string]$ConfirmAction = ''
)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $(Split-Path -Parent $PSScriptRoot)

function Test-Environment {
    $node = Get-Command node -ErrorAction SilentlyContinue
    $npm = Get-Command npm -ErrorAction SilentlyContinue
    if (-not $node -or -not $npm) {
        Write-Host '缺少 Node.js 或 npm。请先安装 Node.js 20.19+ 或 22.12+。' -ForegroundColor Red
        return $false
    }
    $version = (& node --version).Trim()
    Write-Host "Node.js: $version"
    Write-Host "npm: $((& npm --version).Trim())"
    if ($version -notmatch '^v(?<major>\d+)\.(?<minor>\d+)\.') {
        Write-Host '无法解析 Node.js 版本，请安装受支持的 Node.js。' -ForegroundColor Red
        return $false
    }
    $major = [int]$Matches.major
    $minor = [int]$Matches.minor
    $supported = ($major -ge 24) -or ($major -eq 22 -and $minor -ge 12) -or ($major -eq 20 -and $minor -ge 19)
    if (-not $supported) {
        Write-Host '需要 Node.js 20.19+、22.12+ 或 24+。' -ForegroundColor Red
        return $false
    }
    if (-not (Test-Path -LiteralPath (Join-Path $(Split-Path -Parent $PSScriptRoot) 'public\models\avery-human-base.glb'))) {
        Write-Host '缺少随项目提供的人物 GLB 模型。' -ForegroundColor Red
        return $false
    }
    Write-Host "依赖: $(if (Test-Path -LiteralPath (Join-Path $(Split-Path -Parent $PSScriptRoot) 'node_modules')) { '已安装' } else { '未安装' })"
    Write-Host "本机配置: $(if (Test-Path -LiteralPath (Join-Path $(Split-Path -Parent $PSScriptRoot) '.env.local')) { '已找到' } else { '未配置；场景编辑仍可使用' })"
    return $true
}

if (-not (Test-Environment)) { exit 1 }

switch ($Action) {
    'check' { exit 0 }
    'setup' {
        if ($ConfirmAction -ne 'INSTALL') {
            $ConfirmAction = Read-Host '输入 INSTALL 确认安装 npm 依赖'
        }
        if ($ConfirmAction -ne 'INSTALL') { Write-Host '已取消安装。'; exit 1 }
        & npm install
        exit $LASTEXITCODE
    }
    'build' {
        if (-not (Test-Path -LiteralPath (Join-Path $(Split-Path -Parent $PSScriptRoot) 'node_modules'))) { Write-Host '请先运行 start.bat setup。' -ForegroundColor Red; exit 1 }
        & npm run build
        exit $LASTEXITCODE
    }
    'run' {
        if (-not (Test-Path -LiteralPath (Join-Path $(Split-Path -Parent $PSScriptRoot) 'node_modules'))) { Write-Host '请先运行 start.bat setup。' -ForegroundColor Red; exit 1 }
        if (-not $env:PORT) {
            & (Join-Path $PSScriptRoot 'start-webui.ps1')
            exit $LASTEXITCODE
        }
        Write-Host "正在启动：http://127.0.0.1:$env:PORT"
        & npm run dev
        exit $LASTEXITCODE
    }
}

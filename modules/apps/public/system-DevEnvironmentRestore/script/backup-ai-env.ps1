[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

try {
    $Utf8 = New-Object System.Text.UTF8Encoding($false)
    [Console]::OutputEncoding = $Utf8
    $OutputEncoding = $Utf8
}
catch {}

$ScriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackupDir = Join-Path $ScriptRoot 'dev-env-backup'
$LogFile = Join-Path $BackupDir 'backup-ai-env.log'
$ExitCode = 0

New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null

function Test-Command {
    param([Parameter(Mandatory=$true)][string]$Name)
    return $null -ne (Get-Command $Name -ErrorAction SilentlyContinue)
}

function Invoke-Capture {
    param([string]$Name,[string[]]$Arguments=@())
    if (-not (Test-Command $Name)) { return "[未安装] $Name" }
    try { return ((& $Name @Arguments 2>&1) | Out-String).Trim() }
    catch { return "[执行失败] $Name : $($_.Exception.Message)" }
}

try {
    Start-Transcript -Path $LogFile -Force | Out-Null

    Write-Host '============================================================'
    Write-Host '              Windows AI 环境备份'
    Write-Host '============================================================'
    Write-Host '只备份配置与清单，不复制任何大型模型权重。'

    Write-Host "`n==> 1/4 保存 AI 运行时与 GPU 信息" -ForegroundColor Cyan
    @(
        '==== 备份时间 ====',
        (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'),
        '',
        '==== Python 3.11 ====',
        (Invoke-Capture 'py' @('-3.11','--version')),
        '',
        '==== NVIDIA ====',
        (Invoke-Capture 'nvidia-smi' @()),
        '',
        '==== FFmpeg ====',
        (Invoke-Capture 'ffmpeg' @('-version')),
        '',
        '==== Ollama ====',
        (Invoke-Capture 'ollama' @('--version')),
        '',
        '==== AI 环境变量 ====',
        "OLLAMA_MODELS(User)=$([Environment]::GetEnvironmentVariable('OLLAMA_MODELS','User'))",
        "OLLAMA_MODELS(Machine)=$([Environment]::GetEnvironmentVariable('OLLAMA_MODELS','Machine'))",
        "HF_HOME(User)=$([Environment]::GetEnvironmentVariable('HF_HOME','User'))",
        "HUGGINGFACE_HUB_CACHE(User)=$([Environment]::GetEnvironmentVariable('HUGGINGFACE_HUB_CACHE','User'))",
        "TRANSFORMERS_CACHE(User)=$([Environment]::GetEnvironmentVariable('TRANSFORMERS_CACHE','User'))",
        "CUDA_PATH(Process)=$env:CUDA_PATH"
    ) | Set-Content -Path (Join-Path $BackupDir 'ai-environment.txt') -Encoding UTF8

    Write-Host "`n==> 2/4 导出 Python 3.11 包清单" -ForegroundColor Cyan
    $Py311File = Join-Path $BackupDir 'pip-requirements-py311.txt'
    if (Test-Command 'py') {
        & py -3.11 -m pip freeze 2>&1 | Set-Content -Path $Py311File -Encoding UTF8
    }
    else {
        '# 未检测到 Python Launcher / Python 3.11' | Set-Content -Path $Py311File -Encoding UTF8
    }

    Write-Host "`n==> 3/4 导出 Ollama 模型清单" -ForegroundColor Cyan
    $OllamaFile = Join-Path $BackupDir 'ollama-models.txt'
    if (Test-Command 'ollama') {
        & ollama list 2>&1 | Set-Content -Path $OllamaFile -Encoding UTF8
    }
    else {
        '# 未检测到 Ollama' | Set-Content -Path $OllamaFile -Encoding UTF8
    }

    Write-Host "`n==> 4/4 保存磁盘空间快照" -ForegroundColor Cyan
    Get-PSDrive -PSProvider FileSystem |
        Where-Object { $_.Root } |
        ForEach-Object {
            $Free = if ($null -ne $_.Free) { [math]::Round($_.Free / 1GB) } else { 0 }
            $Used = if ($null -ne $_.Used) { [math]::Round($_.Used / 1GB) } else { 0 }
            "{0}: free={1}GB used={2}GB root={3}" -f $_.Name,$Free,$Used,$_.Root
        } | Set-Content -Path (Join-Path $BackupDir 'ai-disk-snapshot.txt') -Encoding UTF8

    Write-Host "`n[完成] AI 环境清单已写入：$BackupDir" -ForegroundColor Green
    Write-Host '注意：ollama-models.txt 只记录模型名称，不备份模型权重；TB/GB级权重应单独管理。' -ForegroundColor Yellow
}
catch {
    $ExitCode = 1
    Write-Host "`n[错误] AI 环境备份失败：$($_.Exception.Message)" -ForegroundColor Red
}
finally {
    try { Stop-Transcript | Out-Null } catch {}
    if ($env:DEV_ENV_FROM_BAT -ne '1') {
        [void](Read-Host '按 Enter 键退出')
    }
}

exit $ExitCode

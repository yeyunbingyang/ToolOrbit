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
$RepoRoot = Split-Path -Parent $ScriptRoot
$LogFile = Join-Path $ScriptRoot 'restore-ai-env.log'
$ExitCode = 0

$GitPackage = 'Git.Git'
$PythonAIPackage = 'Python.Python.3.11'
$FFmpegPackage = 'Gyan.FFmpeg'
$OllamaPackage = 'Ollama.Ollama'

function Test-Command {
    param([Parameter(Mandatory=$true)][string]$Name)
    return $null -ne (Get-Command $Name -ErrorAction SilentlyContinue)
}

function Write-Step {
    param([string]$Text)
    Write-Host "`n==> $Text" -ForegroundColor Cyan
}

function Write-Ok {
    param([string]$Text)
    Write-Host "    [成功] $Text" -ForegroundColor Green
}

function Refresh-ProcessPath {
    $MachinePath = [Environment]::GetEnvironmentVariable('Path','Machine')
    $UserPath = [Environment]::GetEnvironmentVariable('Path','User')
    $env:Path = "$MachinePath;$UserPath"
}

function Install-WingetPackage {
    param(
        [Parameter(Mandatory=$true)][string]$Id,
        [Parameter(Mandatory=$true)][string]$Name
    )

    Write-Host "    [安装/更新] $Name ($Id)"
    & winget install --id $Id --exact --source winget --accept-source-agreements --accept-package-agreements --silent --disable-interactivity
    if ($LASTEXITCODE -ne 0) {
        Write-Warning "$Name 返回退出码 $LASTEXITCODE。它可能已经安装，或需要手动检查。"
    }
}

function Get-RamGB {
    try {
        $Computer = Get-CimInstance Win32_ComputerSystem
        return [math]::Round($Computer.TotalPhysicalMemory / 1GB, 1)
    }
    catch { return 0 }
}

function Get-GpuInfo {
    $Result = [ordered]@{
        Name = '未检测到 NVIDIA GPU'
        VramGB = 0
        Driver = '未知'
        Cuda = '未知'
    }

    if (-not (Test-Command 'nvidia-smi')) { return $Result }

    try {
        $Line = (& nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader,nounits 2>$null | Select-Object -First 1)
        if ($Line) {
            $Parts = @($Line -split ',' | ForEach-Object { $_.Trim() })
            if ($Parts.Count -ge 3) {
                $Result.Name = $Parts[0]
                $Result.VramGB = [math]::Round(([double]$Parts[1]) / 1024, 1)
                $Result.Driver = $Parts[2]
            }
        }
        $Header = (& nvidia-smi 2>$null | Select-Object -First 3 | Out-String)
        if ($Header -match 'CUDA Version:\s*([0-9\.]+)') {
            $Result.Cuda = $Matches[1]
        }
    }
    catch {}
    return $Result
}

function Show-DriveSpace {
    Write-Host "`n[磁盘空间]"
    Get-PSDrive -PSProvider FileSystem |
        Where-Object { $_.Root } |
        Sort-Object Name |
        ForEach-Object {
            $Free = if ($null -ne $_.Free) { [math]::Round($_.Free / 1GB) } else { 0 }
            $Used = if ($null -ne $_.Used) { [math]::Round($_.Used / 1GB) } else { 0 }
            Write-Host ("  {0}:  空闲 {1} GB / 已用 {2} GB" -f $_.Name,$Free,$Used)
        }
}

function Show-Version {
    param([string]$Name,[string]$Command,[string[]]$Arguments=@())
    Write-Host "`n[$Name]"
    if (Test-Command $Command) {
        & $Command @Arguments 2>&1 | Select-Object -First 4 | Out-Host
    }
    else {
        Write-Host '未安装或当前 PATH 中不可用' -ForegroundColor Yellow
    }
}

function Show-ModelAdvice {
    param([double]$VramGB,[double]$RamGB)

    Write-Host "`n============================================================" -ForegroundColor Green
    Write-Host '              本机 AI 模型建议' -ForegroundColor Green
    Write-Host '============================================================' -ForegroundColor Green

    if ($VramGB -ge 8 -and $RamGB -ge 32) {
        Write-Host '★ 日常主力     : Qwen3.5 9B（4bit/Q4，优先普通本地引擎）'
        Write-Host '★ 视频理解     : Gemma 4 12B IT（量化 + RAM Offload，视频先抽帧）'
        Write-Host '★ Agent        : gpt-oss-20b（GPU + RAM）'
        Write-Host 'A 高能力 MoE   : Qwen3.6 35B-A3B（4bit + GPU/RAM）'
        Write-Host 'A Dense 极限   : Qwen3.6 27B（更重、更慢）'
        Write-Host 'LAB AirLLM     : Qwen3-32B 起步，再逐级测试 235B 等大模型'
    }
    elseif ($VramGB -ge 6 -and $RamGB -ge 16) {
        Write-Host '★ 日常主力     : 7B~10B 4bit 模型'
        Write-Host 'A Reasoning     : DeepSeek-R1-Distill-Qwen-7B'
        Write-Host '△ 20B+         : 需要更多 RAM / Offload，建议逐个实测'
    }
    else {
        Write-Host '建议优先 2B~7B 量化模型，并先确认 GPU 驱动与可用 RAM。'
    }

    Write-Host "`n注意：本脚本只安装运行环境，不自动拉取几十GB/几百GB模型。" -ForegroundColor Yellow
    Write-Host '      模型文件应单独规划到大容量 SSD，避免占满系统盘。' -ForegroundColor Yellow
}

try {
    Start-Transcript -Path $LogFile -Force | Out-Null

    Write-Host '============================================================'
    Write-Host '            Windows AI / 视频开发环境恢复'
    Write-Host '============================================================'
    Write-Host '目标：本地 LLM + AirLLM + 视频 AI 的基础运行环境'
    Write-Host "日志文件：$LogFile"

    if (-not (Test-Command 'winget')) {
        throw '未检测到 winget。请先安装或更新 Microsoft App Installer。'
    }

    Write-Step '1/7 更新 WinGet 软件源'
    & winget source update | Out-Host

    Write-Step '2/7 安装 AI / 视频基础工具'
    Install-WingetPackage $GitPackage 'Git'
    Install-WingetPackage $PythonAIPackage 'Python 3.11（AI兼容运行时）'
    Install-WingetPackage $FFmpegPackage 'FFmpeg / ffprobe / ffplay'
    Install-WingetPackage $OllamaPackage 'Ollama 本地模型运行时'
    Refresh-ProcessPath

    Write-Step '3/7 初始化 Git LFS'
    if (Test-Command 'git') {
        & git lfs version 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) {
            & git lfs install | Out-Host
            Write-Ok 'Git LFS 已初始化'
        }
        else {
            Write-Warning '当前 Git 未检测到 git-lfs；大型 Hugging Face 仓库可改用 huggingface_hub 下载。'
        }
    }

    Write-Step '4/7 检查 NVIDIA GPU / 驱动 / CUDA 能力'
    $Gpu = Get-GpuInfo
    $RamGB = Get-RamGB
    Write-Host "    GPU       : $($Gpu.Name)"
    Write-Host "    VRAM      : $($Gpu.VramGB) GB"
    Write-Host "    NVIDIA驱动: $($Gpu.Driver)"
    Write-Host "    nvidia-smi CUDA能力: $($Gpu.Cuda)"
    Write-Host "    系统RAM   : $RamGB GB"
    if ($Gpu.VramGB -eq 0) {
        Write-Warning '没有检测到 NVIDIA GPU。Ollama 可回退到 CPU，但 AirLLM GPU 实验会受限。'
    }

    Write-Step '5/7 检查磁盘与模型缓存规划'
    Show-DriveSpace
    $OllamaModels = [Environment]::GetEnvironmentVariable('OLLAMA_MODELS','User')
    if ($OllamaModels) {
        Write-Host "`n    OLLAMA_MODELS=$OllamaModels"
    }
    else {
        Write-Host "`n    [建议] 尚未设置 OLLAMA_MODELS。大量模型建议放到非系统盘的大容量 SSD。" -ForegroundColor Yellow
        Write-Host '    本脚本不会擅自替你修改模型目录。'
    }

    Write-Step '6/7 检查关键工具版本'
    Write-Host "`n[Python 3.11]"
    if (Test-Command 'py') {
        & py -3.11 --version 2>&1 | Out-Host
    }
    else {
        Write-Warning 'Python Launcher 尚未进入 PATH；重新打开终端后再检查 py -3.11。'
    }
    Show-Version 'FFmpeg' 'ffmpeg' @('-version')
    Show-Version 'Ollama' 'ollama' @('--version')
    Show-Version 'Git' 'git' @('--version')

    Write-Step '7/7 输出项目入口与模型建议'
    $AirLLMOneClick = Join-Path $RepoRoot 'airllm-oneclick'
    $AirLLMLab = Join-Path $RepoRoot 'AirLLM-Lab'
    if (Test-Path $AirLLMOneClick) {
        Write-Host "    AirLLM 一键部署：$AirLLMOneClick\一键部署.bat"
        Write-Host "    本机模型推荐：$AirLLMOneClick\本机模型推荐.bat"
    }
    if (Test-Path $AirLLMLab) {
        Write-Host "    AirLLM 实验笔记：$AirLLMLab"
    }

    Show-ModelAdvice -VramGB $Gpu.VramGB -RamGB $RamGB

    Write-Host "`n[视频 AI 本地基础]" -ForegroundColor Cyan
    Write-Host 'FFmpeg -> 场景检测/自适应抽帧 -> Gemma/Qwen 多模态模型 -> 摘要/标签/时间线/语义索引'
    Write-Host 'Gemini / Qwen Studio / TwelveLabs / Azure Video Indexer 属于在线服务，不在本脚本中“安装”。'

    Write-Host "`n[CUDA说明]" -ForegroundColor Cyan
    Write-Host '本脚本不会自动安装完整 CUDA Toolkit。多数 PyTorch / AirLLM 项目应在各自虚拟环境中安装匹配的 PyTorch/CUDA 包。'
    Write-Host '先保证 NVIDIA 驱动正常，再按具体项目要求选择 CUDA 版本，避免全局 CUDA 冲突。'

    Write-Host "`n============================================================" -ForegroundColor Green
    Write-Host '              AI / 视频环境恢复完成' -ForegroundColor Green
    Write-Host '============================================================' -ForegroundColor Green
}
catch {
    $ExitCode = 1
    Write-Host "`n[错误] AI 环境恢复失败：$($_.Exception.Message)" -ForegroundColor Red
    Write-Host "日志文件：$LogFile"
}
finally {
    try { Stop-Transcript | Out-Null } catch {}
    if ($env:DEV_ENV_FROM_BAT -ne '1') {
        [void](Read-Host '按 Enter 键退出')
    }
}

exit $ExitCode

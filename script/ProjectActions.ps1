$projectRoot = Split-Path -Parent $PSScriptRoot
$frontendRoot = Join-Path $projectRoot 'app/frontend'

function Get-ProjectStartupBlockers {
    $processes = @(Get-Process -Name toolorbit, baigong, toolorbit-dev-backend -ErrorAction SilentlyContinue)
    if ($processes.Count -eq 0) { return }
    Get-CimInstance Win32_Process -Filter "Name='toolorbit.exe' OR Name='baigong.exe' OR Name='toolorbit-dev-backend.exe'" |
        Where-Object { $_.CommandLine -notmatch '^\s*(?:"[^"]+"|\S+)\s+--supervise(?:\s|$)' }
}

function Test-ProjectStartupAvailable {
    $running = @(Get-ProjectStartupBlockers)
    if ($running.Count -eq 0) { return $true }

    foreach ($instance in $running) {
        Write-Host "[启动] 检测到正在运行的实例：$($instance.ExecutablePath)（PID $($instance.ProcessId)）。"
    }
    Write-Host '[启动] 请关闭桌面窗口、退出网页服务，或在开发终端按 Ctrl+C，然后重试。'
    Write-Host '[启动] 当前仓库的实例也可从综合菜单 [7] 快速结束。'
    return $false
}

function Stop-ProjectStartupBlockers {
    $prefix = [IO.Path]::GetFullPath($projectRoot).TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
    $running = @(Get-ProjectStartupBlockers)
    $failed = $false
    foreach ($instance in $running) {
        if (-not $instance.ExecutablePath -or -not $instance.CommandLine -or
            -not $instance.ExecutablePath.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) {
            Write-Host "[结束实例] 请从原入口关闭 $($instance.Name)（PID $($instance.ProcessId)）。"
            $failed = $true
            continue
        }
        $process = Get-Process -Id $instance.ProcessId -ErrorAction SilentlyContinue
        if (-not $process) { continue }
        try {
            # 先取得进程句柄，再核对身份，避免误结束复用同一 PID 的进程。
            $null = $process.Handle
            $current = Get-CimInstance Win32_Process -Filter "ProcessId=$($instance.ProcessId)"
            if (-not $current -or $process.HasExited) { continue }
            if ($current.CreationDate -ne $instance.CreationDate -or
                $current.ExecutablePath -ne $instance.ExecutablePath -or $current.CommandLine -ne $instance.CommandLine) {
                throw '进程身份已变化，请重新检查。'
            }
            $process.Kill()
            if (-not $process.WaitForExit(5000)) { throw '等待进程退出超时。' }
            Write-Host "[结束实例] 已结束 $($instance.ExecutablePath)（PID $($instance.ProcessId)）。"
        } catch {
            Write-Host "[结束实例] PID $($instance.ProcessId) 处理失败：$($_.Exception.Message)"
            $failed = $true
        } finally { $process.Dispose() }
    }
    if ($running.Count -eq 0) { Write-Host '[结束实例] 当前没有阻塞启动的实例。' }
    if ($failed) { return 1 }
    return 0
}

function Test-ProjectEnvironment {
    $missing = $false
    foreach ($tool in @('node.exe', 'npm.cmd', 'cargo.exe', 'rustc.exe')) {
        $command = Get-Command $tool -ErrorAction SilentlyContinue
        if (-not $command) { Write-Host "[检查] 缺少 $tool，请先安装并配置 PATH。"; $missing = $true }
        else { Write-Host "[检查] $tool：$($command.Source)" }
    }
    if ($missing) { return 1 }
    if (-not (Test-Path -LiteralPath (Join-Path $frontendRoot 'package-lock.json') -PathType Leaf)) { Write-Host '[检查] 缺少 package-lock.json。'; return 1 }
    if (-not (Test-Path -LiteralPath (Join-Path $frontendRoot 'node_modules') -PathType Container)) { Write-Host '[检查] 前端依赖缺失，可通过 npm ci 安装。'; return 10 }
    Push-Location $frontendRoot
    try {
        $previousErrorPreference = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        & npm.cmd ls --depth=0 2>&1 | ForEach-Object { Write-Host "$_" }
        $ErrorActionPreference = $previousErrorPreference
        if ($LASTEXITCODE -ne 0) { Write-Host '[检查] 前端依赖不完整，可通过 npm ci 修复。'; return 10 }
    } finally { Pop-Location }
    return 0
}

function Install-ProjectEnvironment {
    Push-Location $frontendRoot
    try {
        Write-Host '[安装] 按 package-lock.json 安装项目依赖。'
        & npm.cmd ci | Out-Host
        Assert-PluginCommandSucceeded -ExitCode $LASTEXITCODE -Stage '依赖安装'
    } finally { Pop-Location }
}

function Start-ProjectApplication {
    param([switch]$Web)
    Push-Location $projectRoot
    try {
        if (-not (Test-ProjectStartupAvailable)) { return 1 }
        $exePath = Join-Path $projectRoot '.runtime/dist/toolorbit.exe'
        $artifact = Get-Item -LiteralPath $exePath -ErrorAction SilentlyContinue
        if (-not $artifact -or $artifact.PSIsContainer) {
            Write-Host "[启动] 未找到 ToolOrbit EXE：$exePath。请先选择 [4] 打包 EXE。"
            return 1
        }

        Write-Host ("[启动] 使用 EXE：{0} · 修改时间 {1:o}" -f $artifact.FullName, $artifact.LastWriteTime)
        $arguments = @()
        if ($Web) {
            $arguments += '--web'
        } else {
            $env:TOOLORBIT_REPORT_READY = '1'
        }
        & $artifact.FullName @arguments | Out-Host
        return $LASTEXITCODE
    } finally { Pop-Location }
}

function Build-ProjectExe {
    Push-Location $frontendRoot
    try {
        Write-Host '[构建] 执行 Tauri 发布版构建。'
        & npm.cmd run tauri build -- --no-bundle | Out-Host
        Assert-PluginCommandSucceeded -ExitCode $LASTEXITCODE -Stage 'EXE 构建'
        $source = Join-Path $projectRoot 'app/backend/target/release/toolorbit.exe'
        $cli = Join-Path $projectRoot 'app/backend/target/release/toolorbit-cli.exe'
        if (-not (Test-Path -LiteralPath $source -PathType Leaf) -or -not (Test-Path -LiteralPath $cli -PathType Leaf)) {
            throw '构建完成后未找到 ToolOrbit 或 CLI 的 EXE。'
        }
        $destination = Join-Path $projectRoot '.runtime/dist'
        [void][IO.Directory]::CreateDirectory($destination)
        Copy-Item -LiteralPath $source, $cli -Destination $destination -Force
        Write-Host "[构建] CLI 产物 $(Join-Path $destination 'toolorbit-cli.exe')"
        return (Join-Path $destination 'toolorbit.exe')
    } finally { Pop-Location }
}







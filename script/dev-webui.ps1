if (-not $env:TOOLORBIT_OPERATION_LOGGED) {
    . (Join-Path $PSScriptRoot 'OperationLog.ps1')
    exit (Invoke-LoggedPluginOperation -Name 'WebUI 开发模式' -Entry $PSCommandPath -ProjectRoot (Split-Path -Parent $PSScriptRoot))
}

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'OperationLog.ps1')
. (Join-Path $PSScriptRoot 'ProjectActions.ps1')
Set-PluginOutputEncoding
$frontend = $null
$backend = $null
$sessionLock = $null
try {
    $lockPath = Join-Path $projectRoot '.runtime/webui-dev.lock'
    try {
        $sessionLock = [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None')
    } catch [IO.IOException] {
        if (($_.Exception.HResult -band 0xffff) -notin 32, 33) { throw }
        throw '已有一次 WebUI 开发模式正在启动或运行。请回到原终端查看进度，或按 Ctrl+C 结束后再启动。'
    }
    if (-not (Test-ProjectStartupAvailable)) { exit 1 }
    if (-not (Test-Path -LiteralPath (Join-Path $frontendRoot 'node_modules/vite/bin/vite.js'))) {
        throw '请先选择 [3] 环境安装。'
    }
    $node = (Get-Command node.exe).Source
    $cargo = (Get-Command cargo.exe).Source
    $target = Join-Path $projectRoot '.runtime/build/webui-dev'
    $targetConfig = Join-Path $projectRoot '.runtime/webui-dev-target.txt'
    if (Test-Path -LiteralPath $targetConfig) {
        $configuredTarget = ([IO.File]::ReadAllText($targetConfig)).Trim()
        if (-not [IO.Path]::IsPathRooted($configuredTarget) -or $configuredTarget -notmatch '^[A-Za-z]:[\\/]') {
            throw "开发缓存配置必须是本机绝对路径：$targetConfig"
        }
        $target = [IO.Path]::GetFullPath($configuredTarget)
    }
    Push-Location $projectRoot
    try {
        Write-Host "[开发] 编译缓存：$target"
        Write-Host '[开发] 正在增量编译独立 Rust 后端。'
        $buildTimer = [Diagnostics.Stopwatch]::StartNew()
        & $cargo build --locked --manifest-path app/backend/Cargo.toml -p toolorbit-core --bin toolorbit-dev-backend --target-dir $target | Out-Host
        Assert-PluginCommandSucceeded -ExitCode $LASTEXITCODE -Stage '开发后端编译'
        Write-Host ('[开发] 后端编译完成，耗时 {0:0.##} 秒。' -f $buildTimer.Elapsed.TotalSeconds)
    } finally { Pop-Location }
    # 插件监督进程可能继续使用旧 EXE。按内容分开运行副本，并保留仓库归属。
    $runtimeDirectory = Join-Path $projectRoot '.runtime/build/webui-dev-run'
    $builtExe = Get-Item -LiteralPath (Join-Path $target 'debug/toolorbit-dev-backend.exe')
    $buildHash = (Get-FileHash -LiteralPath $builtExe.FullName -Algorithm SHA256).Hash
    $buildDirectory = Join-Path $runtimeDirectory $buildHash
    [void][IO.Directory]::CreateDirectory($buildDirectory)
    $runtimeExe = Join-Path $buildDirectory $builtExe.Name
    if (-not [IO.File]::Exists($runtimeExe)) {
        $stagedExe = "$runtimeExe.tmp"
        Copy-Item -LiteralPath $builtExe.FullName -Destination $stagedExe -Force
        [IO.File]::Move($stagedExe, $runtimeExe)
    }
    foreach ($previousBuild in (Get-ChildItem -LiteralPath $runtimeDirectory -Directory)) {
        if ($previousBuild.Name -eq $buildHash -or $previousBuild.Name -notmatch '^[0-9A-F]{64}$') { continue }
        try {
            [IO.File]::Delete((Join-Path $previousBuild.FullName $builtExe.Name))
            [IO.Directory]::Delete($previousBuild.FullName)
        } catch [IO.IOException], [UnauthorizedAccessException] {
            # Windows 会阻止删除正在使用的 EXE，留到下次启动再清理。
        }
    }
    . (Join-Path $PSScriptRoot 'PluginPortJob.ps1')
    Initialize-PluginPortJobType
    [ToolOrbitPluginPortJob]::Attach((Get-PluginPortJobName))
    $start = New-Object Diagnostics.ProcessStartInfo
    $start.FileName = $runtimeExe
    $start.WorkingDirectory = $projectRoot
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardOutput = $true
    $backend = [Diagnostics.Process]::Start($start)
    $ready = $backend.StandardOutput.ReadLineAsync()
    $deadline = [DateTime]::UtcNow.AddSeconds(30)
    while (-not $ready.IsCompleted -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 100 }
    if (-not $ready.IsCompleted) { throw '开发后端启动超时。' }
    if ($ready.GetAwaiter().GetResult() -notmatch '^TOOLORBIT_DEV_READY (\d+) (\d+)$' -or
        [int]$Matches[1] -ne $backend.Id -or [int]$Matches[2] -lt 1 -or [int]$Matches[2] -gt 65535) {
        throw '开发后端启动失败，请查看上方日志。'
    }
    $env:TOOLORBIT_DEV_BACKEND_PORT = $Matches[2]
    $frontend = Start-Process -FilePath $node -ArgumentList 'node_modules/vite/bin/vite.js --mode webui --host 127.0.0.1 --port 1422' -WorkingDirectory $frontendRoot -NoNewWindow -PassThru
    Write-Host '[开发] 请打开 Vite 输出的 Local 地址。按 Ctrl+C 结束。'
    while (-not $frontend.HasExited -and -not $backend.HasExited) { Start-Sleep -Milliseconds 200 }
    if ($frontend.HasExited) { exit $frontend.ExitCode }
    if ($backend.ExitCode -eq 0) {
        # 给 Vite 留出时间把退出响应转发给浏览器，再由 finally 清理进程。
        [void]$frontend.WaitForExit(1000)
    }
    exit $backend.ExitCode
} catch {
    Write-Error $_ -ErrorAction Continue
    exit 1
} finally {
    if ($frontend) {
        if (-not $frontend.HasExited) {
            & (Join-Path $env:SystemRoot 'System32/taskkill.exe') /PID $frontend.Id /T /F *> $null
        }
        $frontend.Dispose()
    }
    if ($backend) {
        if (-not $backend.HasExited) { $backend.Kill(); $backend.WaitForExit() }
        $backend.Dispose()
    }
    if ($sessionLock) { $sessionLock.Dispose() }
}

param([switch]$Check, [switch]$PauseOnError)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$executable = Join-Path $projectRoot 'src-tauri\target\release\baigong.exe'
$plugin = Join-Path $projectRoot 'plugins\BaiduPanFilesTransfers\BaiduPanFilesTransfers.py'
$localData = $env:LOCALAPPDATA
if (-not $localData -or -not [IO.Path]::IsPathRooted($localData)) {
    $localData = [Environment]::GetFolderPath('LocalApplicationData')
}
$appData = Join-Path $localData 'local.mytools.baigong'
$logDirectory = Join-Path $appData 'logs'
$logPath = Join-Path $logDirectory 'launcher.log'

function Write-LauncherLog([string]$Message) {
    $null = New-Item -ItemType Directory -Path $logDirectory -Force
    Add-Content -LiteralPath $logPath -Value "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $Message" -Encoding UTF8
}

function Wait-BaigongWindow($LaunchedProcess, $StartupErrors) {
    $deadline = [DateTime]::UtcNow.AddSeconds(20)
    $expected = "BAIGONG_UI_READY:$($LaunchedProcess.Id)"
    $line = $LaunchedProcess.StandardOutput.ReadLineAsync()
    $ready = $false
    do {
        $LaunchedProcess.Refresh()
        if ($LaunchedProcess.HasExited -and $LaunchedProcess.ExitCode -ne 0) {
            $detail = if ($StartupErrors.Wait(1000)) { $StartupErrors.Result.Trim() }
            $message = "百工台启动后退出，退出码 $($LaunchedProcess.ExitCode)。"
            if ($detail) { $message += [Environment]::NewLine + $detail }
            throw $message
        }
        if ($line -and $line.Wait(0)) {
            $output = $line.Result
            if ($output -eq $expected) { $ready = $true }
            $line = if ($null -ne $output) { $LaunchedProcess.StandardOutput.ReadLineAsync() }
        }
        $window = Get-Process -Name baigong -ErrorAction SilentlyContinue |
            Where-Object { $_.Path -eq $executable -and $_.MainWindowTitle -eq '百工台' } |
            Select-Object -First 1
        if ($window) {
            if ($ready -and $window.Id -eq $LaunchedProcess.Id) { return $window.Id }
            if ($LaunchedProcess.HasExited -and $window.Id -ne $LaunchedProcess.Id) { return $window.Id }
        }
        Start-Sleep -Milliseconds 400
    } while ([DateTime]::UtcNow -lt $deadline)

    throw '百工台界面未在限定时间内加载。若已打开其他目录的百工台，请退出该实例后重试。'
}
$process = $null
try {
    if (-not (Test-Path -LiteralPath $plugin -PathType Leaf)) {
        throw "未找到百工台内的百度网盘插件源码：$plugin"
    }
    if (-not (Test-Path -LiteralPath $executable -PathType Leaf)) {
        throw '未找到发布版 EXE。请在项目目录运行 npm run tauri build -- --no-bundle。'
    }
    if ($Check) {
        Write-Output '百工台发布版和插件源码已就绪。'
        Write-Output $executable
        Write-Output $plugin
    } else {
        Write-LauncherLog "启动 $executable"
        # 在启动进程中准备目录，避免首次打开时无法创建 WebView2 配置。
        $profile = Join-Path $projectRoot '.runtime\webview'
        $null = New-Item -ItemType Directory -Path $profile -Force
        $launch = New-Object System.Diagnostics.ProcessStartInfo
        $launch.FileName = $executable
        $launch.WorkingDirectory = $projectRoot
        $launch.UseShellExecute = $false
        $launch.RedirectStandardError = $true
        $launch.RedirectStandardOutput = $true
        $launch.EnvironmentVariables['BAIGONG_REPORT_READY'] = '1'
        if (-not $launch.EnvironmentVariables['WEBVIEW2_USER_DATA_FOLDER']) {
            $launch.EnvironmentVariables['WEBVIEW2_USER_DATA_FOLDER'] = $profile
        }
        $process = [System.Diagnostics.Process]::Start($launch)
        $errors = $process.StandardError.ReadToEndAsync()
        $windowId = Wait-BaigongWindow $process $errors
        Write-LauncherLog "主窗口已就绪（PID $windowId）"
    }
    exit 0
} catch {
    $message = $_.Exception.Message
    if (-not $Check) {
        try {
            Write-LauncherLog $message
            Write-Host "启动日志：$logPath"
        } catch {
            Write-Host "无法写入启动日志：$($_.Exception.Message)"
        }
    }
    Write-Error -ErrorAction Continue $message
    if ($PauseOnError -and -not $Check) { $null = Read-Host '按回车键关闭此窗口' }
    exit 1
} finally {
    if ($process) { $process.Dispose() }
}

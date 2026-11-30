param([ValidateRange(0, 65535)][int]$Port = 0)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'PluginPortJob.ps1')
Initialize-PluginPortJobType
$jobName = Get-PluginPortJobName
$listener = Get-PluginJobListener -JobName $jobName -Port $Port
if ($Port -and -not $listener) {
    Write-Host "[停止] 当前仓库的 WebUI 未监听端口 $Port。"
    exit 1
}
if ($listener) {
    $address = "http://127.0.0.1:$($listener.LocalPort)"
    try {
        $reply = Invoke-RestMethod -Uri "$address/api/command" -Method Post -Headers @{ Origin = $address } -ContentType 'application/json' -Body '{"command":"stop_web"}' -TimeoutSec 2
        $deadline = [DateTime]::UtcNow.AddSeconds(3)
        while ((Get-PluginJobListener -JobName $jobName -Port $listener.LocalPort) -and [DateTime]::UtcNow -lt $deadline) {
            Start-Sleep -Milliseconds 150
        }
        if (-not (Get-PluginJobListener -JobName $jobName -Port $listener.LocalPort)) {
            Write-Host '[停止] ToolOrbit 网页服务已退出。'
            exit 0
        }
    } catch {
        Write-Host '[停止] 正常退出未完成，正在结束当前仓库的 WebUI 作业。'
    }
}
if ([ToolOrbitPluginPortJob]::Stop($jobName)) {
    Write-Host '[停止] 当前仓库的 WebUI 进程已结束。'
} else {
    Write-Host '[停止] 当前仓库没有运行中的 WebUI。'
}
exit 0

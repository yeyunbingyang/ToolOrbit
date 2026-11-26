param([ValidateRange(0, 65535)][int]$Port = 0)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'PluginPortJob.ps1')
Initialize-PluginPortJobType
$jobName = Get-PluginPortJobName
$listener = Get-PluginJobListener -JobName $jobName -Port $Port
if ($Port -and -not $listener) {
    Write-Host "[停止] 本插件独立实例未监听端口 $Port。"
    exit 1
}
if ($listener) {
    $address = "http://127.0.0.1:$($listener.LocalPort)"
    try {
        $message = Invoke-RestMethod -Uri "$address/api/shutdown" -Method Post -Headers @{ Origin = $address } -TimeoutSec 2
        $deadline = [DateTime]::UtcNow.AddSeconds(5)
        do {
            Start-Sleep -Milliseconds 150
            $remaining = Get-PluginJobListener -JobName $jobName -Port $listener.LocalPort
        } while ($remaining -and [DateTime]::UtcNow -lt $deadline)
        if (-not $remaining) { Write-Host $message; exit 0 }
    } catch {
        Write-Host '[停止] 优雅退出未完成，正在结束本插件作业。'
    }
}
if ([ToolOrbitPluginPortJob]::Stop($jobName)) {
    Write-Host '[停止] 本插件的独立 WebUI 进程已结束。'
} else {
    Write-Host '[停止] 本插件没有运行中的独立 WebUI 实例。'
}
exit 0

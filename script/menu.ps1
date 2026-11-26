$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $utf8
[Console]::OutputEncoding = $utf8
$OutputEncoding = $utf8
. (Join-Path $PSScriptRoot 'OperationLog.ps1')
$scriptDirectory = $PSScriptRoot
$projectRoot = Split-Path -Parent $scriptDirectory
$projectName = Split-Path -Leaf $projectRoot
$start = Join-Path $scriptDirectory 'start.ps1'
$actions = @{
    '1' = $start
    '2' = Join-Path $scriptDirectory 'check-env.ps1'
    '3' = Join-Path $scriptDirectory 'install-env.ps1'
}
$actionNames = @{ '1' = '启动桌面'; '2' = '环境检查'; '3' = '环境安装'; '4' = '打包EXE' }
$build = Join-Path $scriptDirectory 'build-exe.ps1'
if (Test-Path -LiteralPath $build -PathType Leaf) { $actions['4'] = $build }

$actions['5'] = $start
$actionNames['5'] = '启动网页'
$actions['6'] = Join-Path $scriptDirectory 'dev-webui.ps1'
$actionNames['6'] = 'WebUI 开发模式'
$actions['7'] = Join-Path $scriptDirectory 'stop-blockers.ps1'
$actionNames['7'] = '结束阻塞实例'
$actions['8'] = Join-Path $scriptDirectory 'stop-webui.ps1'
$actionNames['8'] = '停止 WebUI'

while ($true) {
    Write-Host "`n$projectName 综合菜单" -ForegroundColor Cyan
    Write-Host '[1] 启动桌面（运行已打包的 EXE，打开桌面窗口）' -ForegroundColor Green
    Write-Host '[2] 环境检查' -ForegroundColor Cyan
    Write-Host '[3] 环境安装' -ForegroundColor Yellow
    if ($actions.ContainsKey('4')) { Write-Host '[4] 打包 EXE' -ForegroundColor Magenta }
    Write-Host '[5] 启动 WebUI（运行打包版，就绪后在浏览器打开 http://127.0.0.1:1421/）' -ForegroundColor Green
    Write-Host '[6] WebUI 开发模式（从源码启动前后端，支持前端热更新，打开终端显示的 Local 地址）' -ForegroundColor Green
    Write-Host '[7] 快速结束当前仓库的阻塞实例' -ForegroundColor Yellow
    Write-Host '[8] 停止当前仓库的 WebUI' -ForegroundColor Yellow
    Write-Host '[0] 退出'
    $choice = Read-Host '请选择'
    if ($null -eq $choice -or $choice.Trim() -eq '0') { exit 0 }
    $choice = $choice.Trim()
    if (-not $actions.ContainsKey($choice)) {
        Write-Host '无效选项，请重新选择。' -ForegroundColor Yellow
        continue
    }
    try {
        if ($choice -eq '7' -and (Read-Host '将强制结束当前仓库的阻塞实例，未保存的操作可能丢失。输入 Y 确认') -ne 'y') { continue }
        [void](Invoke-LoggedPluginOperation -Name $actionNames[$choice] -Entry $actions[$choice] -ProjectRoot $projectRoot -Web:($choice -eq '5'))
    } catch {
        Write-Host $_.Exception.Message -ForegroundColor Red
    }
}






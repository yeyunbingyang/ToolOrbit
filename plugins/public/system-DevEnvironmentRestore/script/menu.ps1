$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $utf8
[Console]::OutputEncoding = $utf8
$OutputEncoding = $utf8
$id = 'dev-environment-restore'
$scriptDirectory = $PSScriptRoot
$projectRoot = Split-Path -Parent $scriptDirectory
. (Join-Path $scriptDirectory 'OperationLog.ps1')
. (Join-Path $scriptDirectory 'PluginWebPort.ps1')
$start = Join-Path $scriptDirectory 'start-webui.ps1'
$actions = @{
    '5' = Join-Path $scriptDirectory 'backup-full-env.bat'
    '6' = Join-Path $scriptDirectory 'restore-full-env.bat'
    '7' = Join-Path $scriptDirectory 'backup-dev-env.bat'
    '8' = Join-Path $scriptDirectory 'backup-ai-env.bat'
    '9' = Join-Path $scriptDirectory 'restore-dev-env.bat'
    'R' = Join-Path $scriptDirectory 'restore-ai-env.bat' 
    'S' = Join-Path $scriptDirectory 'stop-webui.ps1'
    '1' = $start
    '2' = Join-Path $scriptDirectory 'check-env.ps1'
    '3' = Join-Path $scriptDirectory 'install-env.ps1'
}
$build = Join-Path $scriptDirectory "${id}_打包EXE.ps1"
if (Test-Path -LiteralPath $build -PathType Leaf) { $actions['4'] = $build }

while ($true) {
    Write-Host "`n$id 综合菜单" -ForegroundColor Cyan
    $menuPort = Show-PluginWebPort -PreferredPort 28715
    Write-Host '[1] 启动 WebUI' -ForegroundColor Green
    Write-Host '[2] 环境检查' -ForegroundColor Cyan
    Write-Host '[3] 环境安装' -ForegroundColor Yellow
    if ($actions.ContainsKey('4')) { Write-Host '[4] 打包 EXE' -ForegroundColor Magenta }
    Write-Host '[5] 完整备份  [6] 完整恢复' -ForegroundColor Yellow
    Write-Host '[7] 开发环境备份  [8] AI 环境备份' -ForegroundColor Yellow
    Write-Host '[9] 开发环境恢复  [R] AI 环境恢复' -ForegroundColor Yellow
    Write-Host '[S] 停止服务'
    Write-Host '[0] 退出'
    $choice = Read-Host '请选择'
    if ($null -eq $choice -or $choice.Trim() -eq '0') { exit 0 }
    $choice = $choice.Trim()
    if (-not $actions.ContainsKey($choice)) {
        Write-Host '无效选项，请重新选择。' -ForegroundColor Yellow
        continue
    }
    try {
        if ($choice -in '6', '9', 'R' -and (Read-Host '输入 RESTORE 确认修改系统环境') -cne 'RESTORE') { continue }
        if ($choice -in '1','2','3','S') {
            $names = @{ '1' = '启动 WebUI'; '2' = '环境检查'; '3' = '环境安装'; 'S' = '停止服务' }
            $previousPort = $env:TOOLORBIT_PLANNED_PLUGIN_PORT
            try {
                if ($choice -eq '1') { $env:TOOLORBIT_PLANNED_PLUGIN_PORT = $menuPort }
                $code = Invoke-LoggedPluginOperation -Name $names[$choice] -Entry $actions[$choice] -ProjectRoot $projectRoot
            } finally { $env:TOOLORBIT_PLANNED_PLUGIN_PORT = $previousPort }
        } else {
            & $actions[$choice]
            $code = $LASTEXITCODE
        }
        switch ($code) {
            0 { Write-Host '操作完成。' -ForegroundColor Green }
            10 { Write-Host '环境仍有缺项。' -ForegroundColor Yellow }
            default { Write-Host "操作失败，退出码 $code。" -ForegroundColor Red }
        }
    } catch {
        Write-Host $_.Exception.Message -ForegroundColor Red
    }
}

$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $utf8
[Console]::OutputEncoding = $utf8
$OutputEncoding = $utf8
$id = $MyInvocation.MyCommand.Name.Split('_')[0]
$scriptDirectory = $PSScriptRoot
$start = Join-Path $scriptDirectory "${id}_启动.ps1"
if (-not (Test-Path -LiteralPath $start)) {
    $start = Join-Path $scriptDirectory "${id}_启动WebUI.ps1"
}
$actions = @{
    '1' = $start
    '2' = Join-Path $scriptDirectory "${id}_环境检查.ps1"
    '3' = Join-Path $scriptDirectory "${id}_环境安装.ps1"
}
$build = Join-Path $scriptDirectory "${id}_打包EXE.ps1"
if (Test-Path -LiteralPath $build -PathType Leaf) { $actions['4'] = $build }

while ($true) {
    Write-Host "`n$id 综合菜单" -ForegroundColor Cyan
    Write-Host '[1] 启动' -ForegroundColor Green
    Write-Host '[2] 环境检查' -ForegroundColor Cyan
    Write-Host '[3] 环境安装' -ForegroundColor Yellow
    if ($actions.ContainsKey('4')) { Write-Host '[4] 打包 EXE' -ForegroundColor Magenta }
    Write-Host '[0] 退出'
    $choice = Read-Host '请选择'
    if ($null -eq $choice -or $choice.Trim() -eq '0') { exit 0 }
    $choice = $choice.Trim()
    if (-not $actions.ContainsKey($choice)) {
        Write-Host '无效选项，请重新选择。' -ForegroundColor Yellow
        continue
    }
    try {
        & $actions[$choice]
        $code = $LASTEXITCODE
        switch ($code) {
            0 { Write-Host '操作完成。' -ForegroundColor Green }
            10 { Write-Host '环境仍有缺项。' -ForegroundColor Yellow }
            default { Write-Host "操作失败，退出码 $code。" -ForegroundColor Red }
        }
    } catch {
        Write-Host $_.Exception.Message -ForegroundColor Red
    }
}

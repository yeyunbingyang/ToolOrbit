# 快速启动脚本：自动检查 Python 与依赖，然后启动 BaiduPanFilesTransfers
# 用法：双击 start.bat（桌面端）；或双击 start-web.bat / 命令行 start.bat --web（仅 WebUI，启动后自动打开浏览器）
# 由 start.bat 调用；本文件须保持 UTF-8（带 BOM）编码以正确显示中文
Set-Location -LiteralPath $(Split-Path -Parent $PSScriptRoot)

# 优先使用 py 启动器，其次用 PATH 中的 python
$useLauncher = $true
py -3 --version 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
    $useLauncher = $false
    python --version 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Host '[错误] 未找到 Python，请先安装 Python 3.10 或更新版本：https://www.python.org/downloads/'
        exit 1
    }
}

# 统一的 Python 调用入口
function Invoke-Py {
    if ($useLauncher) { py -3 @args } else { python @args }
}

# 依赖缺失时自动安装（requirements.txt 含开发依赖，安装一次即可）
Invoke-Py -c "import requests, retrying, ttkbootstrap, flask, playwright, keyring" 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
    Write-Host '首次运行，正在安装依赖，请稍候……'
    Invoke-Py -m pip install -r requirements.txt
    if ($LASTEXITCODE -ne 0) {
        Write-Host '[错误] 依赖安装失败，请检查网络或手动执行：python -m pip install -r requirements.txt'
        exit 1
    }
}

Invoke-Py BaiduPanFilesTransfers.py @args
exit $LASTEXITCODE

$projectRoot = Split-Path -Parent $PSScriptRoot

function Test-ProjectEnvironment {
    Write-Host '请接入项目的只读环境检查。'
    return 1
}

function Install-ProjectEnvironment {
    throw '请接入项目的依赖安装命令。'
}

function Start-ProjectApplication {
    param([string]$HostAddress, [int]$Port)
    throw '请接入项目的前台启动命令。'
}

function Build-ProjectExe {
    throw '请接入项目的 EXE 打包命令并返回本次产物路径。'
}

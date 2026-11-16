@echo off
rem 快速启动入口：核心逻辑在 start.ps1（Python 检查、依赖安装、中文提示）
cd /d "%~dp0..\"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
if errorlevel 1 pause
exit /b %errorlevel%

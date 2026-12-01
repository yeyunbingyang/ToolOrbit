@echo off
setlocal
chcp 65001 >nul

set "PYTHON_CMD=python"
python -c "import sys; sys.exit(sys.version_info < (3, 10))" >nul 2>&1
if not errorlevel 1 goto check_dependencies
set "PYTHON_CMD=py -3"
py -3 -c "import sys; sys.exit(sys.version_info < (3, 10))" >nul 2>&1
if not errorlevel 1 goto check_dependencies
echo 未找到 Python 3.10 或更高版本。
pause
exit /b 1

:check_dependencies
%PYTHON_CMD% -c "import tkinter, pywinauto, websocket" >nul 2>&1
if not errorlevel 1 goto launch
echo 无法加载工具依赖。请确认 Python 包含 Tkinter，并运行：
echo %PYTHON_CMD% -m pip install -r "%~dp0requirements.txt"
pause
exit /b 1

:launch
%PYTHON_CMD% "%~dp0pikpak_cloud_download.py" %*
set "EXIT_CODE=%ERRORLEVEL%"
if not "%EXIT_CODE%"=="0" pause
exit /b %EXIT_CODE%

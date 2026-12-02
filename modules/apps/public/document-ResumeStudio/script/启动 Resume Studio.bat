@echo off
setlocal
chcp 65001 >nul
if defined PORT (
  call "%~dp0start-webui.bat" -OpenBrowser -Port "%PORT%"
) else (
  call "%~dp0start-webui.bat" -OpenBrowser
)
set "RESULT=%errorlevel%"
if not "%RESULT%"=="0" pause
exit /b %RESULT%

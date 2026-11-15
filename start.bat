@echo off
where pwsh.exe >nul 2>&1
if errorlevel 1 goto windows_powershell
pwsh.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\Start.ps1" -PauseOnError %*
exit /b %errorlevel%

:windows_powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\Start.ps1" -PauseOnError %*
exit /b %errorlevel%

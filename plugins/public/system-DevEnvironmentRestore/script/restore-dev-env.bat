@echo off
setlocal EnableExtensions DisableDelayedExpansion

set "SCRIPT=%~dp0restore-dev-env.ps1"
set "DEV_ENV_FROM_BAT=1"

if not exist "%SCRIPT%" goto :missing

where pwsh.exe >nul 2>&1
if not errorlevel 1 goto :run_pwsh

powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT%"
set "EXIT_CODE=%ERRORLEVEL%"
goto :pause_exit

:run_pwsh
pwsh.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT%"
set "EXIT_CODE=%ERRORLEVEL%"
goto :pause_exit

:missing
echo [ERROR] PowerShell script not found: %SCRIPT%
set "EXIT_CODE=1"

:pause_exit
echo.
pause
exit /b %EXIT_CODE%

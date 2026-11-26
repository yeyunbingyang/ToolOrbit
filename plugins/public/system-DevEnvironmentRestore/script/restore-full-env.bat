@echo off
setlocal EnableExtensions DisableDelayedExpansion

set "DEV_SCRIPT=%~dp0restore-dev-env.ps1"
set "AI_SCRIPT=%~dp0restore-ai-env.ps1"
set "DEV_ENV_FROM_BAT=1"
set "PS_EXE=powershell.exe"
set "PS_ARGS=-NoLogo -NoProfile -ExecutionPolicy Bypass"

where pwsh.exe >nul 2>&1
if not errorlevel 1 (
  set "PS_EXE=pwsh.exe"
  set "PS_ARGS=-NoLogo -NoProfile -ExecutionPolicy Bypass"
)

if not exist "%DEV_SCRIPT%" goto :missing_dev
if not exist "%AI_SCRIPT%" goto :missing_ai

"%PS_EXE%" %PS_ARGS% -File "%DEV_SCRIPT%"
if errorlevel 1 goto :dev_failed

"%PS_EXE%" %PS_ARGS% -File "%AI_SCRIPT%"
set "EXIT_CODE=%ERRORLEVEL%"
goto :pause_exit

:missing_dev
echo [ERROR] PowerShell script not found: %DEV_SCRIPT%
set "EXIT_CODE=1"
goto :pause_exit

:missing_ai
echo [ERROR] PowerShell script not found: %AI_SCRIPT%
set "EXIT_CODE=1"
goto :pause_exit

:dev_failed
echo [ERROR] Base developer environment restore failed. AI stage was skipped.
set "EXIT_CODE=1"

:pause_exit
echo.
pause
exit /b %EXIT_CODE%

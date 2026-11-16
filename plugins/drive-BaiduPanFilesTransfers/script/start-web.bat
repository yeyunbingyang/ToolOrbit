@echo off
rem Start WebUI only. Reuses start.ps1 for environment checks and dependency install.
cd /d "%~dp0..\"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" --web
if errorlevel 1 pause
exit /b %errorlevel%

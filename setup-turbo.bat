@echo off
setlocal
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-turbo.ps1"
if errorlevel 1 (
  echo Turbo setup failed. Read the messages above.
  pause
  exit /b 1
)
pause

@echo off
setlocal
cd /d "%~dp0"
rem Options: -Model small, -Gpu, -Voice en_US-amy-medium
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-voice.ps1" %*
if errorlevel 1 (
  echo Voice setup failed. Read the messages above.
  pause
  exit /b 1
)
pause

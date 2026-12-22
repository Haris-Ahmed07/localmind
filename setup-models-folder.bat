@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"

set "NEW=%~dp0models"
if "!NEW:~-1!"=="\" set "NEW=!NEW:~0,-1!"

if /i "%~1"=="--reset" goto :reset

echo Ollama will keep its models in "%NEW%".
if not exist "%NEW%" mkdir "%NEW%"
if not exist "%NEW%" (
  echo Cannot make the folder "%NEW%".
  pause
  exit /b 1
)

rem The old folder is the current OLLAMA_MODELS, or the Ollama default.
set "OLD=%OLLAMA_MODELS%"
if "!OLD!"=="" set "OLD=%USERPROFILE%\.ollama\models"
if "!OLD:~-1!"=="\" set "OLD=!OLD:~0,-1!"

echo Stopping Ollama...
taskkill /IM "ollama app.exe" /F >nul 2>&1
taskkill /IM "ollama.exe" /F >nul 2>&1
timeout /t 2 /nobreak >nul

if /i "!OLD!"=="!NEW!" (
  echo The models folder is already set. No files are moved.
  goto :setvar
)
if not exist "!OLD!\manifests" (
  echo No models found in "!OLD!". No files are moved.
  goto :setvar
)

echo Models were found in "!OLD!".
choice /C YN /M "Copy them to the new folder"
if errorlevel 2 (
  echo Models stay in "!OLD!". Pull them again, or run this script again to move them.
  goto :setvar
)
robocopy "!OLD!" "!NEW!" /E /R:2 /W:2
rem Values below 8 mean success.
if errorlevel 8 (
  echo The copy failed. The old folder "!OLD!" is untouched and nothing was deleted.
  echo The variable is not changed.
  goto :restart
)
echo The models were copied to "!NEW!".
echo.
echo The old folder is "!OLD!".
choice /C YN /M "Delete the old folder now"
if errorlevel 2 (
  echo The old folder "!OLD!" stays. You can delete it by hand later.
  goto :setvar
)
rmdir /s /q "!OLD!"
if exist "!OLD!" (
  echo Cannot delete "!OLD!" fully. The models are safe in "!NEW!". Delete the old folder by hand.
) else (
  echo The old folder was deleted.
)

:setvar
setx OLLAMA_MODELS "%NEW%" >nul
if errorlevel 1 (
  echo Cannot save OLLAMA_MODELS with setx. The variable is not changed.
  goto :restart
)
rem setx does not change this window, so set the value here for the Ollama that starts below.
set "OLLAMA_MODELS=%NEW%"
echo OLLAMA_MODELS=%NEW%
goto :restart

:reset
echo Removing OLLAMA_MODELS.
reg delete "HKCU\Environment" /v OLLAMA_MODELS /f >nul 2>&1
set "OLLAMA_MODELS="
echo Files are not moved back. To move them back, run:
echo   robocopy "%NEW%" "%USERPROFILE%\.ollama\models" /E /MOVE
taskkill /IM "ollama app.exe" /F >nul 2>&1
taskkill /IM "ollama.exe" /F >nul 2>&1
timeout /t 2 /nobreak >nul

:restart
echo.
echo Restarting Ollama...
set "OLLAMA_APP=%LOCALAPPDATA%\Programs\Ollama\ollama app.exe"
if exist "!OLLAMA_APP!" (
  start "" "!OLLAMA_APP!"
  echo Ollama was started again.
) else (
  echo Ollama was not found at "!OLLAMA_APP!". Start Ollama by hand.
)
echo.
echo Done. The value is active in the Ollama that was just restarted and in new logons.
echo You can run this script again. It is safe.
pause
exit /b 0

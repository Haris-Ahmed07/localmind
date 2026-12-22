@echo off
setlocal
cd /d "%~dp0"

if /i "%~1"=="--reset" goto :reset

echo Setting Ollama variables for an 8 GB GPU.
echo.
call :set OLLAMA_FLASH_ATTENTION 1 "uses less VRAM for the context"
call :set OLLAMA_KV_CACHE_TYPE q8_0 "KV cache uses about half the VRAM (needs flash attention)"
call :set OLLAMA_NUM_PARALLEL 1 "no extra KV cache copies"
rem Two models stay loaded: the chat model on the GPU and the small embedding model on the CPU.
rem With 1, every embedding call would unload the chat model and the next chat would reload it.
call :set OLLAMA_MAX_LOADED_MODELS 2 "chat model on the GPU and the embedding model on the CPU"
call :set OLLAMA_CONTEXT_LENGTH 8192 "a sensible default context"
echo.
echo OLLAMA_HOST is not changed. Ollama stays on localhost.
goto :restart

:reset
echo Removing the Ollama tuning variables.
for %%v in (OLLAMA_FLASH_ATTENTION OLLAMA_KV_CACHE_TYPE OLLAMA_NUM_PARALLEL OLLAMA_MAX_LOADED_MODELS OLLAMA_CONTEXT_LENGTH) do (
  reg delete "HKCU\Environment" /v %%v /f >nul 2>&1
  rem setx does not change this window, so clear the value here for the Ollama that starts below.
  set "%%v="
  echo   removed %%v
)

:restart
echo.
echo Restarting Ollama...
taskkill /IM "ollama app.exe" /F >nul 2>&1
taskkill /IM "ollama.exe" /F >nul 2>&1
timeout /t 2 /nobreak >nul
set "OLLAMA_APP=%LOCALAPPDATA%\Programs\Ollama\ollama app.exe"
if exist "%OLLAMA_APP%" (
  start "" "%OLLAMA_APP%"
  echo Ollama was started again.
) else (
  echo Ollama was not found at "%OLLAMA_APP%". Start Ollama by hand.
)
echo.
echo Done. The values are active in the Ollama that was just restarted and in new logons.
echo Other programs that are already open keep the old values until you restart them.
pause
exit /b 0

:set
setx %~1 "%~2" >nul
rem setx does not change this window, so set the value here for the Ollama that starts below.
set "%~1=%~2"
echo   %~1=%~2  (%~3)
exit /b 0

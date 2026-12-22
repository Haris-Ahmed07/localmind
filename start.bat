@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo Node.js was not found. Install Node.js LTS from https://nodejs.org and run start.bat again.
  pause
  exit /b 1
)

rem Removes old source files, installs packages and builds when this copy changed.
node scripts\prepare.mjs
if errorlevel 1 goto :failed

rem Chromium is for web search and page reading. The server also runs without it.
set "BROWSERS=%LOCALAPPDATA%\ms-playwright"
if defined PLAYWRIGHT_BROWSERS_PATH set "BROWSERS=%PLAYWRIGHT_BROWSERS_PATH%"
rem The value 0 means the browsers are inside the Playwright package.
if "%BROWSERS%"=="0" set "BROWSERS=%~dp0node_modules\playwright-core\.local-browsers"
if not exist "%BROWSERS%\chromium-*" (
  echo Installing the search browser ^(Chromium, one time^)...
  call npm run setup:browser
  if errorlevel 1 echo WARNING: Chromium was not installed. Web search uses HTTP only. Run "npm run setup:browser" later.
)

:firewall
set "PORT=3000"
if exist .env (
  for /f "usebackq tokens=1,* delims==" %%a in (`findstr /b /c:"PORT=" .env`) do set "PORT=%%b"
)
rem Remove quotes and spaces from the value. An empty value means the default port.
set "PORT=%PORT:"=%"
set "PORT=%PORT: =%"
if "%PORT%"=="" set "PORT=3000"
echo %PORT%| findstr /r "^[0-9][0-9]*$" >nul
if errorlevel 1 goto :badport
if not "%PORT:~5,1%"=="" goto :badport
if %PORT% lss 1 goto :badport
if %PORT% gtr 65535 goto :badport
set "RULE=LocalMind (TCP %PORT%)"
netsh advfirewall firewall show rule name="%RULE%" >nul 2>&1
if errorlevel 1 (
  echo.
  echo WARNING: The firewall rule "%RULE%" does not exist.
  echo Other devices cannot connect until you run setup-firewall.bat once.
  echo.
)

:run
rem Exit code 75 means a restore needs a restart. Any other code ends the loop.
node server\dist\index.js
set "CODE=%errorlevel%"
if "%CODE%"=="75" (
  echo Restarting the server...
  goto :run
)
if not "%CODE%"=="0" (
  echo Server stopped with error code %CODE%
  pause
)
exit /b %CODE%

:failed
echo The command failed. Read the messages above.
pause
exit /b 1

:badport
echo PORT in .env must be a whole number from 1 to 65535. Fix .env and run start.bat again.
pause
exit /b 1

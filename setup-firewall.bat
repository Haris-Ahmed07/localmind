@echo off
setlocal
cd /d "%~dp0"

net session >nul 2>&1
if errorlevel 1 (
  echo This script needs administrator rights. Asking Windows for them...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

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

rem Delete first, so a changed port is applied and no duplicate rule stays.
rem Remove the rule of the old name, if it exists.
netsh advfirewall firewall delete rule name="AI Server (TCP %PORT%)" >nul 2>&1
rem Old rules of any port: the old name has a port that may have changed since.
powershell -NoProfile -Command "Get-NetFirewallRule -DisplayName 'AI Server*' -ErrorAction SilentlyContinue | Remove-NetFirewallRule" >nul 2>&1
netsh advfirewall firewall delete rule name="%RULE%" >nul 2>&1
netsh advfirewall firewall add rule name="%RULE%" dir=in action=allow protocol=TCP localport=%PORT% remoteip=localsubnet profile=private,domain
if errorlevel 1 (
  echo The firewall rule could not be added.
  pause
  exit /b 1
)

rem HTTPS port (needed for the live mic on a phone). An empty value means 3443. The value off skips the rule.
set "HTTPS_PORT="
if exist .env (
  for /f "usebackq tokens=1,* delims==" %%a in (`findstr /b /c:"HTTPS_PORT=" .env`) do set "HTTPS_PORT=%%b"
)
set "HTTPS_PORT=%HTTPS_PORT:"=%"
set "HTTPS_PORT=%HTTPS_PORT: =%"
if "%HTTPS_PORT%"=="" set "HTTPS_PORT=3443"
if /i "%HTTPS_PORT%"=="off" goto :httpsdone
if "%HTTPS_PORT%"=="0" goto :httpsdone
echo %HTTPS_PORT%| findstr /r "^[0-9][0-9]*$" >nul
if errorlevel 1 goto :badhttps
if not "%HTTPS_PORT:~5,1%"=="" goto :badhttps
if %HTTPS_PORT% lss 1 goto :badhttps
if %HTTPS_PORT% gtr 65535 goto :badhttps
set "HTTPS_RULE=LocalMind HTTPS (TCP %HTTPS_PORT%)"
netsh advfirewall firewall delete rule name="AI Server HTTPS (TCP %HTTPS_PORT%)" >nul 2>&1
netsh advfirewall firewall delete rule name="%HTTPS_RULE%" >nul 2>&1
netsh advfirewall firewall add rule name="%HTTPS_RULE%" dir=in action=allow protocol=TCP localport=%HTTPS_PORT% remoteip=localsubnet profile=private,domain
if errorlevel 1 (
  echo The HTTPS firewall rule could not be added.
  pause
  exit /b 1
)
echo The firewall rule "%HTTPS_RULE%" is ready.
:httpsdone

echo.
echo The firewall rule "%RULE%" is ready for Private and Domain networks. Only the local subnet can connect.
echo Use one of these addresses on other devices:
powershell -NoProfile -Command "Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | ForEach-Object { '  http://' + $_.IPAddress + ':%PORT%' }"
echo.
echo NOTE: If your Wi-Fi or Ethernet network is set to "Public", change it to "Private":
echo Windows Settings, Network and Internet, your network, Network profile type, Private.
echo The rule does not open the port on Public networks.
echo.
pause
exit /b 0

:badport
echo PORT in .env must be a whole number from 1 to 65535. Fix .env and run this script again.
pause
exit /b 1

:badhttps
echo HTTPS_PORT in .env must be empty, off, or a whole number from 1 to 65535. Fix .env and run this script again.
pause
exit /b 1

@echo off
setlocal
title Bravest - Local AI Setup
set "BRAVEST_PS1=%~dp0setup-windows.ps1"
if exist "%BRAVEST_PS1%" (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%BRAVEST_PS1%" %*
) else (
  echo setup-windows.ps1 was not found next to this file.
  echo Downloading the official copy from github.com/wweverma1/bravest ...
  powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor 3072; irm https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-windows.ps1 | iex"
)
set "BRAVEST_CODE=%ERRORLEVEL%"
echo.
echo Press any key to close this window.
pause >nul
exit /b %BRAVEST_CODE%

@echo off
rem Canvas — Windows installer. Double-click this file, or run it from cmd.
rem It is a thin wrapper: the installer itself is setup.mjs (the same file macOS uses).
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Canvas needs Node.js 20 or newer, and "node" is not on your PATH.
  echo.
  echo   Install it with:   winget install OpenJS.NodeJS.LTS
  echo   then close this window, open a new one and double-click this file again.
  echo.
  pause
  exit /b 1
)

node setup.mjs --windows %*
set "code=%errorlevel%"

if not "%code%"=="0" (
  echo.
  echo   Setup stopped with code %code%. The messages above say why.
  pause
  exit /b %code%
)

echo.
echo   The server has stopped. Double-click this file to start it again.
pause

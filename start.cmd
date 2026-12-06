@echo off
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo Node.js not found. Install Node.js 22.13+ and try again.
  pause
  exit /b 1
)

if exist "%~dp0project-os.vbs" (
  start "" wscript.exe "%~dp0project-os.vbs"
  exit /b 0
)

call "%~dp0syncthing-start.cmd" >nul 2>&1
node --no-warnings server.mjs
pause

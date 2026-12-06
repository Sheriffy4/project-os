@echo off
chcp 65001 >nul
title Project OS
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo Node.js not found. Install Node.js 22.13+ and try again.
  pause
  exit /b 1
)

call "%~dp0syncthing-start.cmd" >nul 2>&1

node --no-warnings server.mjs
pause

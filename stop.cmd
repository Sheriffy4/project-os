@echo off
chcp 65001 >nul
title Project OS - stop
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo Node.js not found. Install Node.js 22.13+ and try again.
  pause
  exit /b 1
)

node --no-warnings scripts\stop-server.mjs
pause

@echo off
chcp 65001 >nul
cd /d "%~dp0"
choice /M "Add Syncthing to Windows startup for this user"
if errorlevel 2 exit /b 0
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0syncthing-service-install.ps1"
pause

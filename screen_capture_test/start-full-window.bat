@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0full-interview-window.ps1"
if errorlevel 1 (echo Full window could not start. & pause)
endlocal

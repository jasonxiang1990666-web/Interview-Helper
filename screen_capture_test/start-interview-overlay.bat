@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0interview-overlay.ps1"
if errorlevel 1 (echo The interview window could not start. & pause)
endlocal

@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0capture-test.ps1"
if errorlevel 1 (echo The test window could not start. & pause)
endlocal

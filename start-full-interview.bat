@echo off
setlocal
set "PROJECT_DIR=C:\Users\work\.gemini\antigravity\scratch\interview-helper"
set "SDK_DIR=%PROJECT_DIR%\screen_capture_test\webview2-sdk"
if not exist "%SDK_DIR%\Microsoft.Web.WebView2.Core.dll" goto missing_sdk
if not exist "%SDK_DIR%\Microsoft.Web.WebView2.WinForms.dll" goto missing_sdk
if not exist "%SDK_DIR%\WebView2Loader.dll" goto missing_sdk
if not exist "%PROJECT_DIR%\start-interview-helper.bat" (
  echo Interview Helper project was not found.
  pause
  exit /b 1
)
call "%PROJECT_DIR%\start-interview-helper.bat" --no-browser
if errorlevel 1 (
  echo Failed to start services. See the error above.
  pause
  exit /b 1
)
echo Opening the full Interview Helper window...
powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File "%PROJECT_DIR%\screen_capture_test\full-interview-window.ps1"
if errorlevel 1 (
  echo Full window could not start. See the error above.
  pause
  exit /b 1
)
endlocal
exit /b 0

:missing_sdk
echo WebView2 SDK is missing. Run this command in PowerShell:
echo powershell -NoProfile -ExecutionPolicy Bypass -File "%PROJECT_DIR%\screen_capture_test\install-webview2.ps1"
pause
exit /b 1

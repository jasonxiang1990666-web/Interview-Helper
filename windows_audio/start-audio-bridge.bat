@echo off
setlocal
set "PROJECT_DIR=C:\Users\work\.gemini\antigravity\scratch\interview-helper"
set "PYTHON=C:\Users\work\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
set "PYTHONPATH=%PROJECT_DIR%\.audio-test-deps"
cd /d "%PROJECT_DIR%" || (echo Project folder not found. & pause & exit /b 1)
if not exist "%PYTHON%" (echo Python not found. & pause & exit /b 1)
"%PYTHON%" -c "import soundcard,numpy" || (echo Audio dependencies not available. & pause & exit /b 1)
"%PYTHON%" -u "%PROJECT_DIR%\windows_audio\bridge.py"
echo Audio bridge stopped.
pause

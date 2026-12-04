@echo off
setlocal
set "PROJECT_DIR=C:\Users\work\.gemini\antigravity\scratch\interview-helper"
cd /d "%PROJECT_DIR%" || (echo Project folder not found: %PROJECT_DIR% & pause & exit /b 1)
where docker >nul 2>&1 || (echo Docker command not found. Please install Docker Desktop. & pause & exit /b 1)
docker info >nul 2>&1
if errorlevel 1 (
  echo Starting Docker Desktop...
  if not exist "%ProgramFiles%\Docker\Docker\Docker Desktop.exe" (
    echo Docker Desktop was not found. Please start it manually and try again.
    pause
    exit /b 1
  )
  start "" "%ProgramFiles%\Docker\Docker\Docker Desktop.exe"
  echo Waiting for Docker to become ready...
  powershell -NoProfile -Command "$ok=$false; for($i=0;$i -lt 90;$i++){ docker info *> $null; if($LASTEXITCODE -eq 0){$ok=$true;break}; Start-Sleep -Seconds 2 }; if(-not $ok){exit 1}"
  if errorlevel 1 (echo Docker did not become ready. Open Docker Desktop and try again. & pause & exit /b 1)
)
echo Starting Interview Helper...
docker compose -f docker-compose.full.yml up -d
if errorlevel 1 (echo Startup failed. Review the error above. & pause & exit /b 1)
echo Starting Windows audio bridge...
powershell -NoProfile -ExecutionPolicy Bypass -File "%PROJECT_DIR%\windows_audio\ensure-bridge.ps1"
if errorlevel 1 (echo Audio bridge startup failed. Review the message above. & pause & exit /b 1)
echo Waiting for the web page...
powershell -NoProfile -Command "$ok=$false; for($i=0;$i -lt 45;$i++){ try { $r=Invoke-WebRequest 'http://localhost:5173/' -UseBasicParsing -TimeoutSec 2; if($r.StatusCode -eq 200){$ok=$true;break} } catch {}; Start-Sleep -Seconds 2 }; if(-not $ok){exit 1}"
if errorlevel 1 (echo The web page did not become ready. Check Docker Desktop and container logs. & pause & exit /b 1)
if /I not "%~1"=="--no-browser" start "" "http://localhost:5173"
echo Interview Helper started successfully.
if /I not "%~1"=="--no-browser" timeout /t 3 >nul
endlocal
exit /b 0

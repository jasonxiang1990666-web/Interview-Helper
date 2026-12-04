$ErrorActionPreference = 'Stop'
$projectDir = 'C:\Users\work\.gemini\antigravity\scratch\interview-helper'
$pythonPath = 'C:\Users\work\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe'
$bridgePath = Join-Path $projectDir 'windows_audio\bridge.py'
$env:PYTHONPATH = Join-Path $projectDir '.audio-test-deps'
$healthUrl = 'http://127.0.0.1:18765/health'

function Test-Bridge {
    try {
        $reply = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 2
        return ($reply.service -eq 'interview-helper-audio-bridge' -and $reply.status -eq 'ready' -and $reply.version -eq 2)
    } catch {
        return $false
    }
}

if (Test-Bridge) {
    Write-Host 'Audio bridge is already running.'
    exit 0
}
if (-not (Test-Path -LiteralPath $pythonPath -PathType Leaf) -or -not (Test-Path -LiteralPath $bridgePath -PathType Leaf)) {
    Write-Host 'Python or audio bridge file not found.'
    exit 1
}
& $pythonPath -c 'import soundcard,numpy' 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host 'Audio dependencies not found. Install soundcard in .audio-test-deps first.'
    exit 1
}
try {
    $process = Start-Process -FilePath $pythonPath -ArgumentList @('-u', ('"' + $bridgePath + '"')) -WorkingDirectory $projectDir -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $projectDir 'windows_audio\bridge-stdout.log') -RedirectStandardError (Join-Path $projectDir 'windows_audio\bridge-stderr.log')
    for ($i = 0; $i -lt 20; $i++) {
        Start-Sleep -Milliseconds 500
        if (Test-Bridge) {
            Write-Host 'Audio bridge started.'
            exit 0
        }
        $process.Refresh()
        if ($process.HasExited) { break }
    }
    Write-Host 'Audio bridge could not start. Port 18765 may be occupied, or an older bridge may still be running.'
    Write-Host 'Close the older audio bridge window if open, then retry. Details: windows_audio\bridge-stderr.log'
    exit 1
} catch {
    Write-Host ("Audio bridge launch failed: " + $_.Exception.Message)
    exit 1
}

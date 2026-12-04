$ErrorActionPreference = 'Stop'
$target = Join-Path $PSScriptRoot 'webview2-sdk'
$zip = Join-Path $env:TEMP ('interview-webview-' + [guid]::NewGuid().ToString('N') + '.zip')
$unpack = Join-Path $env:TEMP ('interview-webview-' + [guid]::NewGuid().ToString('N'))
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Write-Host 'Downloading Microsoft WebView2 SDK from nuget.org...'
    Invoke-WebRequest -UseBasicParsing -Uri 'https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2/1.0.2903.40' -OutFile $zip
    Expand-Archive -LiteralPath $zip -DestinationPath $unpack
    $source = Join-Path $unpack 'lib\net462'
    $files = @((Join-Path $source 'Microsoft.Web.WebView2.Core.dll'), (Join-Path $source 'Microsoft.Web.WebView2.WinForms.dll'), (Join-Path $unpack 'runtimes\win-x64\native\WebView2Loader.dll'))
    foreach ($file in $files) { if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing SDK component: $file" } }
    New-Item -ItemType Directory -Force -Path $target | Out-Null
    foreach ($file in $files) { Copy-Item -LiteralPath $file -Destination $target -Force }
    Write-Host 'WebView2 SDK components installed.'
} catch { Write-Host ("Installation failed: " + $_.Exception.Message); exit 1 }
finally {
    if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
    if (Test-Path -LiteralPath $unpack) { Remove-Item -LiteralPath $unpack -Recurse -Force }
}

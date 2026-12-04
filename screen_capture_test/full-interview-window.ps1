$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class FullInterviewWindowNative {
    [DllImport("user32.dll", SetLastError=true)] [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool SetWindowDisplayAffinity(IntPtr hwnd, uint affinity);
    [DllImport("user32.dll", SetLastError=true)] [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool GetWindowDisplayAffinity(IntPtr hwnd, out uint affinity);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool SetDllDirectory(string path);
}
'@
$sdk = Join-Path $PSScriptRoot 'webview2-sdk'
$core = Join-Path $sdk 'Microsoft.Web.WebView2.Core.dll'
$winforms = Join-Path $sdk 'Microsoft.Web.WebView2.WinForms.dll'
$loader = Join-Path $sdk 'WebView2Loader.dll'
foreach ($file in @($core, $winforms, $loader)) { if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw 'Missing WebView2 SDK components. Run install-webview2.ps1 first.' } }
if (-not [Environment]::Is64BitProcess) { throw '64-bit PowerShell is required.' }
if (-not [FullInterviewWindowNative]::SetDllDirectory($sdk)) { throw 'Unable to set WebView2 loader directory.' }
[void][Reflection.Assembly]::LoadFrom($core)
[void][Reflection.Assembly]::LoadFrom($winforms)
[System.Windows.Forms.Application]::EnableVisualStyles()
$form = New-Object System.Windows.Forms.Form
$form.Text = 'Interview Helper 完整窗口'
$form.Size = New-Object System.Drawing.Size(1200, 800)
$form.MinimumSize = New-Object System.Drawing.Size(720, 480)
$form.StartPosition = 'CenterScreen'
$form.ShowInTaskbar = $true
$status = New-Object System.Windows.Forms.Label
$status.Text = '正在检查屏幕采集设置…'
$status.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 10)
$status.ForeColor = [System.Drawing.Color]::DarkRed
$status.Dock = [System.Windows.Forms.DockStyle]::Top
$status.Height = 40
$status.TextAlign = [System.Drawing.ContentAlignment]::MiddleLeft
$view = New-Object Microsoft.Web.WebView2.WinForms.WebView2
$view.Dock = [System.Windows.Forms.DockStyle]::Fill
$view.CreationProperties = New-Object Microsoft.Web.WebView2.WinForms.CoreWebView2CreationProperties
$view.CreationProperties.UserDataFolder = Join-Path $PSScriptRoot 'webview2-profile'
$form.Controls.Add($view)
$form.Controls.Add($status)
$view.Add_CoreWebView2InitializationCompleted({
    param($sender, $eventArgs)
    if ($eventArgs.IsSuccess) {
        $status.Text = '系统接受了排除采集请求。请用第二台设备测试完整窗口。'
        $status.ForeColor = [System.Drawing.Color]::DarkGreen
        $sender.Source = [Uri]'http://localhost:5173/interview/new'
    } else {
        $status.Text = '浏览器内核启动失败，请检查 WebView2 Runtime 和应用服务。'
        $status.ForeColor = [System.Drawing.Color]::DarkRed
    }
})
$form.Add_Shown({
    $affinity = [uint32]0
    $ok = [FullInterviewWindowNative]::SetWindowDisplayAffinity($form.Handle, 0x11)
    $verified = [FullInterviewWindowNative]::GetWindowDisplayAffinity($form.Handle, [ref]$affinity)
    if ([Environment]::OSVersion.Version.Build -lt 19041 -or -not $ok -or -not $verified -or $affinity -ne 0x11) {
        $status.Text = '无法确认排除采集，已停止加载。请按窗口可见处理。'
        $status.ForeColor = [System.Drawing.Color]::DarkRed
        return
    }
    try { [void]$view.EnsureCoreWebView2Async($null) }
    catch { $status.Text = '浏览器内核启动失败：' + $_.Exception.Message; $status.ForeColor = [System.Drawing.Color]::DarkRed }
})
$form.Add_FormClosed({ $view.Dispose() })
[void]$form.ShowDialog()
$form.Dispose()

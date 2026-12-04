Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class CaptureTestNative {
    [DllImport("user32.dll", SetLastError=true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool SetWindowDisplayAffinity(IntPtr hwnd, uint affinity);
    [DllImport("user32.dll", SetLastError=true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool GetWindowDisplayAffinity(IntPtr hwnd, out uint affinity);
}
'@

[System.Windows.Forms.Application]::EnableVisualStyles()
$form = New-Object System.Windows.Forms.Form
$form.Text = '屏幕共享排除测试'
$form.Size = New-Object System.Drawing.Size(480, 260)
$form.StartPosition = 'CenterScreen'
$form.TopMost = $true
$form.ShowInTaskbar = $true

$title = New-Object System.Windows.Forms.Label
$title.Text = '测试内容'
$title.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 28, [System.Drawing.FontStyle]::Bold)
$title.TextAlign = [System.Drawing.ContentAlignment]::MiddleCenter
$title.Dock = [System.Windows.Forms.DockStyle]::Top
$title.Height = 100

$status = New-Object System.Windows.Forms.Label
$status.Text = '正在检查屏幕采集设置…'
$status.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 11)
$status.TextAlign = [System.Drawing.ContentAlignment]::MiddleCenter
$status.Dock = [System.Windows.Forms.DockStyle]::Fill

$footer = New-Object System.Windows.Forms.Label
$footer.Text = '请用另一个设备查看腾讯会议共享画面。关闭窗口即可结束测试。'
$footer.TextAlign = [System.Drawing.ContentAlignment]::MiddleCenter
$footer.Dock = [System.Windows.Forms.DockStyle]::Bottom
$footer.Height = 55
$form.Controls.Add($status)
$form.Controls.Add($footer)
$form.Controls.Add($title)

$form.Add_Shown({
    $build = [Environment]::OSVersion.Version.Build
    $result = [CaptureTestNative]::SetWindowDisplayAffinity($form.Handle, 0x11)
    $nativeError = [System.Runtime.InteropServices.Marshal]::GetLastWin32Error()
    $affinity = [uint32]0
    $verified = [CaptureTestNative]::GetWindowDisplayAffinity($form.Handle, [ref]$affinity)
    if ($build -ge 19041 -and $result -and $verified -and $affinity -eq 0x11) {
        $status.Text = '系统已接受排除采集设置；腾讯会议效果仍需实测。'
        $status.ForeColor = [System.Drawing.Color]::DarkGreen
    } else {
        $status.Text = "设置未能确认。系统版本：$build；错误码：$nativeError。请勿假设窗口已隐藏。"
        $status.ForeColor = [System.Drawing.Color]::DarkRed
    }
})
[void]$form.ShowDialog()
$form.Dispose()

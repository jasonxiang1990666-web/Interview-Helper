Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class InterviewOverlayNative {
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
$form.Text = 'Interview Helper 独立窗口'
$form.Size = New-Object System.Drawing.Size(620, 720)
$form.MinimumSize = New-Object System.Drawing.Size(380, 420)
$form.StartPosition = 'CenterScreen'
$form.TopMost = $true
$form.ShowInTaskbar = $true

$layout = New-Object System.Windows.Forms.TableLayoutPanel
$layout.Dock = 'Fill'
$layout.ColumnCount = 1
$layout.RowCount = 5
$layout.Padding = New-Object System.Windows.Forms.Padding(10)
$layout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::Absolute, 45))) | Out-Null
$layout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::Absolute, 36))) | Out-Null
$layout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::Percent, 22))) | Out-Null
$layout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::Percent, 53))) | Out-Null
$layout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::Percent, 25))) | Out-Null

$privacy = New-Object System.Windows.Forms.Label
$privacy.Text = '正在检查屏幕采集设置…'
$privacy.Dock = 'Fill'
$privacy.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 10)
$privacy.ForeColor = [System.Drawing.Color]::DarkRed

$connection = New-Object System.Windows.Forms.Label
$connection.Text = '等待网页连接；请保持面试页面打开。'
$connection.Dock = 'Fill'
$connection.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 10)

function New-DisplayBox([string]$caption) {
    $group = New-Object System.Windows.Forms.GroupBox
    $group.Text = $caption
    $group.Dock = 'Fill'
    $group.Padding = New-Object System.Windows.Forms.Padding(8)
    $box = New-Object System.Windows.Forms.TextBox
    $box.Multiline = $true
    $box.ReadOnly = $true
    $box.ScrollBars = 'Vertical'
    $box.Dock = 'Fill'
    $box.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 11)
    $group.Controls.Add($box)
    return @($group, $box)
}
$question = New-DisplayBox '当前问题'
$answer = New-DisplayBox '最新回答'
$transcript = New-DisplayBox '实时转写'
$layout.Controls.Add($privacy, 0, 0)
$layout.Controls.Add($connection, 0, 1)
$layout.Controls.Add($question[0], 0, 2)
$layout.Controls.Add($answer[0], 0, 3)
$layout.Controls.Add($transcript[0], 0, 4)
$form.Controls.Add($layout)

$form.Add_Shown({
    $affinity = [uint32]0
    $ok = [InterviewOverlayNative]::SetWindowDisplayAffinity($form.Handle, 0x11)
    $verified = [InterviewOverlayNative]::GetWindowDisplayAffinity($form.Handle, [ref]$affinity)
    if ([Environment]::OSVersion.Version.Build -ge 19041 -and $ok -and $verified -and $affinity -eq 0x11) {
        $privacy.Text = '已请求排除屏幕采集；请在腾讯会议中重新验证。'
        $privacy.ForeColor = [System.Drawing.Color]::DarkGreen
    } else {
        $privacy.Text = '无法确认排除采集！请按窗口可见处理。'
        $privacy.ForeColor = [System.Drawing.Color]::DarkRed
    }
})

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 800
$timer.Add_Tick({
    $timer.Stop()
    try {
        $data = Invoke-RestMethod -Uri 'http://127.0.0.1:18765/snapshot' -TimeoutSec 1
        if ($data.updated -eq 0) {
            $connection.Text = '网页未连接或数据已过期；请打开面试页面。'
        } else {
            $connection.Text = if ($data.recording) { '网页已连接 · 正在录音' } else { '网页已连接 · 未录音' }
        }
        if ($question[1].Text -ne $data.question) { $question[1].Text = [string]$data.question }
        if ($answer[1].Text -ne $data.answer) { $answer[1].Text = [string]$data.answer }
        if ($transcript[1].Text -ne $data.transcript) { $transcript[1].Text = [string]$data.transcript }
    } catch {
        $connection.Text = '无法连接音频桥；请启动 Interview Helper。'
        $question[1].Clear()
        $answer[1].Clear()
        $transcript[1].Clear()
    } finally {
        if (-not $form.IsDisposed) { $timer.Start() }
    }
})
$form.Add_FormClosed({ $timer.Stop(); $timer.Dispose() })
$timer.Start()
[void]$form.ShowDialog()
$form.Dispose()

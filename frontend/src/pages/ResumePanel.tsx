import React, { useRef, useState } from 'react'
import { Alert, Button, Input, Space, Typography, message } from 'antd'
import { useAuthStore } from '@/store/authStore'
import { useResumeStore } from '@/store/resumeStore'

const ResumePanel: React.FC = () => {
  const input = useRef<HTMLInputElement>(null)
  const { name, text, setResume, setText, clear } = useResumeStore()
  const login = useAuthStore(s => s.login)
  const token = useAuthStore(s => s.token)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [loginBusy, setLoginBusy] = useState(false)

  const doLogin = async () => {
    if (!username || !password) return
    setLoginBusy(true)
    try {
      if (await login(username, password)) {
        setPassword('')
        message.success('登录成功，可以上传简历')
      } else message.error('登录失败，请检查账号和密码')
    } finally { setLoginBusy(false) }
  }

  const upload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > 5 * 1024 * 1024) { message.error('文件不能超过 5 MB'); return }
    setBusy(true)
    try {
      const form = new FormData()
      form.append('file', file)
      const response = await fetch(`${import.meta.env.VITE_API_BASE_URL || 'http://localhost:9000'}/api/resume/parse`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` },
        body: form,
      })
      const result = await response.json()
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) useAuthStore.getState().logout()
        throw new Error(typeof result.detail === 'string' ? result.detail : '简历解析失败')
      }
      setResume(file.name, result.text)
      message.success('简历文字已提取，请检查后使用')
    } catch (error) {
      message.error(error instanceof Error ? error.message : '上传失败，请检查后端连接')
    } finally { setBusy(false) }
  }

  return <div style={{ marginBottom: 16 }}>
    <Alert type="info" showIcon message="简历用于个性化回答" description="支持 PDF、DOCX 和 UTF-8 TXT，最大 5 MB。文件由本机后端解析，可能产生临时文件；提取文字保存在当前页面内存，刷新后需重新上传。生成回答时，简历文字会发送给 DeepSeek。" />
    {!token && <Space wrap style={{ marginTop: 12 }}>
      <Input aria-label="用户名" placeholder="用户名" value={username} onChange={e => setUsername(e.target.value)} />
      <Input.Password aria-label="密码" placeholder="密码" value={password} onChange={e => setPassword(e.target.value)} onPressEnter={doLogin} />
      <Button onClick={doLogin} loading={loginBusy} disabled={!username || !password}>登录后上传</Button>
    </Space>}
    <Space wrap style={{ marginTop: 12 }}>
      <input ref={input} type="file" accept=".pdf,.docx,.txt" onChange={upload} style={{ display: 'none' }} />
      <Button onClick={() => input.current?.click()} loading={busy} disabled={!token}>{name ? '更换简历' : '选择简历'}</Button>
      {name && <><Typography.Text>{name}</Typography.Text><Button onClick={clear} disabled={busy}>移除简历</Button></>}
    </Space>
    {name && <div style={{ marginTop: 12 }}>
      <Typography.Text>提取内容（可编辑，最多 12000 字）：</Typography.Text>
      <Input.TextArea aria-label="简历内容" rows={8} maxLength={12000} value={text} onChange={e => setText(e.target.value)} showCount />
    </div>}
  </div>
}

export default ResumePanel

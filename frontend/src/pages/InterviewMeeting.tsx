import React, { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useInterviewStore } from '@/store/interviewStore'
import { createRtasrWebSocket, parseRtasrResult, setAudioActiveState, cleanupQuestionDetection } from '@/api/xfyunRtasr'
import RecorderManager from '@/api/utils/xfyunRtasr/index.esm.js'
import { isAudioActive } from '@/utils/voiceIdentifier'
import { handleQuestionDetected } from '@/api/deepseek'
import ReactMarkdown from 'react-markdown'

const InterviewMeeting: React.FC = () => {
  const navigate = useNavigate()
  const addTransResult = useInterviewStore(s => s.addTransResult)
  const addMessage = useInterviewStore(s => s.addMessage)
  const messages = useInterviewStore(s => s.messages)
  const answers = useInterviewStore(s => s.answers)
  // Keep consecutive fragments together in the transcript, including pauses.
  const displayMessages = React.useMemo(() => messages.reduce<typeof messages>((groups, msg) => {
    const last = groups[groups.length - 1]
    if (last && last.role === msg.role) last.content += msg.content
    else groups.push({ ...msg })
    return groups
  }, []), [messages])
  const [recording, setRecording] = useState(false)
  const [audioSource, setAudioSource] = useState<'meeting' | 'microphone' | 'windows'>('meeting')
  const sessionRef = useRef<{ stream?: MediaStream; context?: AudioContext; node?: AudioWorkletNode; ws?: WebSocket; bridge?: WebSocket; recorder?: any; stopping?: boolean; timer?: number } | null>(null)
  const [windowsDevices, setWindowsDevices] = useState<Array<{ id: string; name: string }>>([])
  const [windowsDeviceId, setWindowsDeviceId] = useState('')
  const [bridgeStatus, setBridgeStatus] = useState('')
  const [audioActive, setAudioActive] = useState(false)
  const [inputText, setInputText] = useState('')
  const [sending, setSending] = useState(false)
  const mirrorRef = useRef<WebSocket | null>(null)
  const mirrorDataRef = useRef({ question: '', answer: '', transcript: '', recording: false })
  const latestAnswer = answers[answers.length - 1]
  mirrorDataRef.current = {
    question: (latestAnswer?.question || '').slice(-4000),
    answer: (latestAnswer?.message || '').slice(-4000),
    transcript: displayMessages.map(m => m.content).join('').slice(-4000),
    recording,
  }

  React.useEffect(() => {
    let socket: WebSocket | null = null
    let retry: number | undefined
    let closed = false
    const publish = () => {
      if (socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'snapshot', ...mirrorDataRef.current }))
      }
    }
    const connect = () => {
      if (closed) return
      socket = new WebSocket('ws://127.0.0.1:18765/mirror')
      mirrorRef.current = socket
      socket.onopen = publish
      socket.onclose = () => { if (!closed) retry = window.setTimeout(connect, 2000) }
    }
    connect()
    const heartbeat = window.setInterval(publish, 1500)
    return () => {
      closed = true
      window.clearInterval(heartbeat)
      if (retry) window.clearTimeout(retry)
      socket?.close()
      mirrorRef.current = null
    }
  }, [])

  React.useEffect(() => {
    if (mirrorRef.current?.readyState === WebSocket.OPEN) {
      mirrorRef.current.send(JSON.stringify({ type: 'snapshot', ...mirrorDataRef.current }))
    }
  }, [messages, answers, recording])

  
  React.useEffect(() => {
    if (audioSource !== 'windows') return
    setWindowsDevices([])
    setWindowsDeviceId('')
    setBridgeStatus('正在读取 Windows 音频设备…')
    const bridge = new WebSocket('ws://127.0.0.1:18765/audio')
    let received = false
    bridge.onopen = () => bridge.send(JSON.stringify({ type: 'list' }))
    bridge.onmessage = event => {
      try {
        const data = JSON.parse(event.data as string)
        if (data.type === 'devices' && Array.isArray(data.devices)) {
          received = true
          setWindowsDevices(data.devices)
          setWindowsDeviceId(data.devices[0]?.id || '')
          setBridgeStatus(data.devices.length ? '请选择播放设备' : '未找到可用的播放设备')
          bridge.close()
        }
      } catch { setBridgeStatus('无法读取音频设备') }
    }
    bridge.onerror = () => setBridgeStatus('无法连接本地音频桥，请先启动音频桥。')
    bridge.onclose = () => { if (!received) setBridgeStatus('无法连接本地音频桥，请先启动音频桥。') }
    return () => { bridge.onclose = null; bridge.close() }
  }, [audioSource])

  // 自动滚动到底部的引用
  const chatAreaRef = useRef<HTMLDivElement>(null)
  const voiceAreaRef = useRef<HTMLDivElement>(null)
  const voiceContentRef = useRef<HTMLDivElement>(null)

  // 处理转写结果（兼容大模型版 msg_type 与标准版 action）
  const handleRtasrResult = (data: any) => {
    console.log('【data】', data)
    if (data.msg_type === 'error' || (data.code !== undefined && String(data.code) !== '0')) {
      console.error('【转写错误】', data.desc || data.message || data)
      return
    }

    const isResult = data.msg_type === 'result' || data.action === 'result'
    if (isResult && data.data) {
      const parsedData = typeof data.data === 'string' ? JSON.parse(data.data) : data.data
      addTransResult({
        action: data.action || data.msg_type,
        code: String(data.code ?? '0'),
        data: parsedData,
        desc: data.desc || '',
        sid: data.sid || '',
      })
      // 解析文本内容，集成智能AI问题检测
      const msgs = parseRtasrResult(parsedData, () => handleQuestionDetected(), audioSource === 'microphone' ? 'user' : 'asker')
      msgs.forEach(msg => {
        addMessage(msg)
        console.log('【MeetingMessage】', msg)
      })
    }
  }

  // 开始面试
  const releaseSession = (session: NonNullable<typeof sessionRef.current>) => {
    if (session.timer) window.clearTimeout(session.timer)
    session.node?.disconnect()
    if (session.bridge && session.bridge.readyState < WebSocket.CLOSING) session.bridge.close()
    session.stream?.getTracks().forEach(track => track.stop())
    session.recorder?.stop()
    if (session.context && session.context.state !== 'closed') void session.context.close()
    if (session.ws && session.ws.readyState < WebSocket.CLOSING) session.ws.close()
    if (sessionRef.current === session) {
      sessionRef.current = null
      setRecording(false)
      setAudioActive(false)
    }
  }

  const finishSession = (session: NonNullable<typeof sessionRef.current>) => {
    if (session.stopping) return
    session.stopping = true
    session.node?.disconnect()
    if (session.bridge && session.bridge.readyState < WebSocket.CLOSING) session.bridge.close()
    session.stream?.getTracks().forEach(track => track.stop())
    session.recorder?.stop()
    session.recorder = undefined
    if (session.context && session.context.state !== 'closed') void session.context.close()
    session.context = undefined
    if (session.ws?.readyState === WebSocket.OPEN) {
      session.ws.send(JSON.stringify({ end: true }))
      session.timer = window.setTimeout(() => {
        releaseSession(session)
        cleanupQuestionDetection()
        void handleQuestionDetected()
      }, 2000)
    } else {
      releaseSession(session)
      cleanupQuestionDetection()
      void handleQuestionDetected()
    }
  }

  const handleStart = async () => {
    if (sessionRef.current) return
    const session: NonNullable<typeof sessionRef.current> = {}
    sessionRef.current = session
    setRecording(true)
    try {
      if (audioSource === 'meeting') {
        if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('当前浏览器不支持屏幕音频采集，请使用最新版 Chrome 或 Edge。')
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
        if (sessionRef.current !== session || session.stopping) {
          stream.getTracks().forEach(track => track.stop())
          return
        }
        session.stream = stream
        if (!stream.getAudioTracks().length) throw new Error('没有获取到共享音频。请重新选择整个屏幕并勾选“共享系统音频”，或选择包含会议声音的浏览器标签页并共享音频。')
        stream.getTracks().forEach(track => { track.onended = () => finishSession(session) })
      }
      if (audioSource === 'windows' && !windowsDeviceId) throw new Error('请选择 Windows 播放设备，并先启动本地音频桥。')
      if (sessionRef.current !== session || session.stopping) return
      const ws = createRtasrWebSocket({
        onResult: handleRtasrResult,
        onError: () => { if (!session.stopping && sessionRef.current === session) { releaseSession(session); cleanupQuestionDetection(); alert('语音转写连接失败，请检查讯飞配置和网络。') } },
        onClose: () => {
          if (sessionRef.current !== session) return
          const wasStopping = session.stopping
          releaseSession(session)
          cleanupQuestionDetection()
          if (wasStopping) void handleQuestionDetected()
          else alert('语音转写连接已断开，请重新开始。')
        },
        onOpen: () => {
          void (async () => {
            try {
              if (sessionRef.current !== session || session.stopping) return
              const sendFrame = (frameBuffer: ArrayBuffer) => {
                if (session.stopping || ws.readyState !== WebSocket.OPEN) return
                const active = isAudioActive(frameBuffer, 0.02)
                setAudioActive(active)
                setAudioActiveState(active)
                ws.send(frameBuffer)
              }
              if (audioSource === 'meeting' && session.stream) {
                const context = new AudioContext()
                session.context = context
                await context.audioWorklet.addModule('/xfyunRtasr/meeting-audio.worklet.js')
                if (sessionRef.current !== session || session.stopping) return
                const node = new AudioWorkletNode(context, 'meeting-audio-processor')
                session.node = node
                node.port.onmessage = event => sendFrame(event.data as ArrayBuffer)
                context.createMediaStreamSource(new MediaStream(session.stream.getAudioTracks())).connect(node)
                node.connect(context.destination)
                await context.resume()
              } else if (audioSource === 'windows') {
                const bridge = new WebSocket('ws://127.0.0.1:18765/audio')
                session.bridge = bridge
                bridge.binaryType = 'arraybuffer'
                bridge.onopen = () => {
                  if (sessionRef.current !== session || session.stopping) { bridge.close(); return }
                  bridge.send(JSON.stringify({ type: 'start', id: windowsDeviceId }))
                }
                bridge.onmessage = event => {
                  if (event.data instanceof ArrayBuffer) {
                    sendFrame(event.data)
                  } else {
                    try {
                      const message = JSON.parse(event.data as string)
                      if (message.type === 'started') setBridgeStatus('Windows 音频采集中')
                      if (message.type === 'discontinuity') setBridgeStatus('音频存在不连续，转写可能遗漏')
                      if (message.type === 'error') { setBridgeStatus('音频采集失败：' + message.message); finishSession(session) }
                    } catch { setBridgeStatus('音频桥返回了无效消息') }
                  }
                }
                bridge.onerror = () => {
                  if (!session.stopping && sessionRef.current === session) {
                    setBridgeStatus('无法连接本地音频桥，请先启动音频桥。')
                    finishSession(session)
                  }
                }
                bridge.onclose = () => {
                  if (!session.stopping && sessionRef.current === session) {
                    setBridgeStatus('音频桥连接已断开')
                    finishSession(session)
                  }
                }
              } else {
                const recorder = new RecorderManager('/xfyunRtasr')
                session.recorder = recorder
                recorder.onFrameRecorded = ({ frameBuffer }: any) => sendFrame(frameBuffer)
                await recorder.start({ sampleRate: 16000, frameSize: 1280 })
                if (sessionRef.current !== session || session.stopping) recorder.stop()
              }
            } catch (err: any) {
              if (sessionRef.current === session) {
                releaseSession(session)
                cleanupQuestionDetection()
                alert(err?.message || '无法启动音频采集，请检查浏览器权限。')
              }
            }
          })()
        },
      })
      session.ws = ws
    } catch (err: any) {
      releaseSession(session)
      cleanupQuestionDetection()
      if (err?.name !== 'NotAllowedError') alert(err?.message || '启动语音转写失败，请重试。')
    }
  }

  const handleStop = () => {
    if (sessionRef.current) finishSession(sessionRef.current)
  }

  const handleSendManual = async () => {
    const trimmed = inputText.trim()
    if (!trimmed || sending) return
    setInputText('')
    addMessage({
      id: Date.now().toString() + Math.random(),
      timestamp: Date.now(),
      content: trimmed,
      role: 'asker',
      status: 'sent',
    })
    setSending(true)
    try {
      await handleQuestionDetected()
    } finally {
      setSending(false)
    }
  }

  // 组件卸载时清理
  React.useEffect(() => {
    return () => {
      const session = sessionRef.current
      if (session) releaseSession(session)
      cleanupQuestionDetection()
    }
  }, [])

  // 自动滚动到底部
  React.useEffect(() => {
    if (chatAreaRef.current) {
      chatAreaRef.current.scrollTop = chatAreaRef.current.scrollHeight
    }
  }, [answers])

  React.useEffect(() => {
    if (voiceContentRef.current) {
      voiceContentRef.current.scrollTop = voiceContentRef.current.scrollHeight
    }
  }, [messages])

  return (
    <div style={{ 
      width: '100%', 
      height: '100vh', 
      background: '#fff', 
      display: 'flex', 
      flexDirection: 'column',
      overflow: 'hidden'
    }}>
      {/* 主内容区 */}
      <div style={{ 
        flex: 1, 
        display: 'flex', 
        flexDirection: 'row', 
        overflow: 'hidden',
        minHeight: 0 // 重要：允许flex子项收缩
      }}>
        {/* 聊天区：Q左A右分栏 */}
        <div 
          ref={chatAreaRef}
          style={{ 
            flex: 1, 
            padding: 24, 
            overflowY: 'auto', 
            display: 'flex', 
            flexDirection: 'column', 
            gap: 16,
            minHeight: 0 // 重要：允许滚动
          }}
        >
          {answers.length > 0 ? answers.map((ans, idx) => (
            <div key={ans.id || idx} style={{ 
              display: 'flex', 
              justifyContent: 'space-between', 
              alignItems: 'flex-start', 
              gap: 24,
              minHeight: 'fit-content'
            }}>
              {/* Q 左侧 */}
              <div style={{ 
                flex: 1, 
                background: '#f5f5f5', 
                borderRadius: 8, 
                padding: 12, 
                textAlign: 'left', 
                maxWidth: '30%',
                minWidth: '200px'
              }}>
                <b>Q:</b> {ans.question}
              </div>
              {/* A 右侧 */}
              <div style={{ 
                flex: 2, 
                background: '#e6f7ff', 
                borderRadius: 8, 
                padding: 12, 
                textAlign: 'left'
              }}>
                <b>A:</b> <ReactMarkdown>{ans.message}</ReactMarkdown>
              </div>
            </div>
          )) : (
            <div style={{ 
              fontSize: 32, 
              color: '#eee', 
              textAlign: 'center',
              margin: 'auto'
            }}>
              暂无问答
            </div>
          )}
        </div>
        
        {/* 语音区 */}
        <div 
          ref={voiceAreaRef}
          style={{ 
            width: 250, 
            borderLeft: '1px solid #eee', 
            padding: 16,
            overflowY: 'auto',
            minHeight: 0, // 重要：允许滚动
            display: 'flex',
            flexDirection: 'column'
          }}
        >
          <h3 style={{ margin: '0 0 16px 0', fontSize: 16, color: '#666', flexShrink: 0 }}>实时转录</h3>
          <div ref={voiceContentRef} style={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
            {displayMessages.map((msg, idx) => (
              <div key={msg.id || idx} style={{ 
                marginBottom: 8, 
                background: msg.role === 'user' ? '#f0f8ff' : '#f5f5f5', 
                borderRadius: 8, 
                padding: 8,
                fontSize: 12,
                lineHeight: 1.4
              }}>
                <b style={{ color: msg.role === 'user' ? '#1677ff' : '#666' }}>
                  {msg.role === 'user' ? '用户' : '面试官'}：
                </b>
                {msg.content}
              </div>
            ))}
          </div>
        </div>
      </div>
      
      {/* 底部操作栏 - 固定在屏幕底部 */}
      {audioSource === 'windows' && <div style={{ fontSize: 12, padding: '4px 24px' }}><label>播放设备：<select disabled={recording} value={windowsDeviceId} onChange={e => setWindowsDeviceId(e.target.value)}>{windowsDevices.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>　{bridgeStatus}</div>}
      {audioSource === 'meeting' && <div style={{ fontSize: 12, color: '#666', padding: '4px 24px' }}>请选择会议所在屏幕或标签页并开启音频共享。系统音频可能包含其他应用声音，也可能包含会议回放中的自己。</div>}
      <div style={{ 
        height: '80px',
        borderTop: '1px solid #eee', 
        padding: '16px 24px', 
        display: 'flex', 
        alignItems: 'center', 
        justifyContent: 'space-between',
        background: '#fff',
        boxShadow: '0 -2px 8px rgba(0, 0, 0, 0.1)',
        flexShrink: 0
      }}>
        <div style={{ fontSize: 12, color: '#666' }}>
          帮助中心<br />
          <label style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 4 }}>
            <input type="checkbox" />
            固定当前答案
          </label>
        </div>
        
        <div style={{ flex: 1, margin: '0 24px', display: 'flex', alignItems: 'center', gap: 8 }}>
          <input 
            style={{ 
              flex: 1, 
              padding: '8px 12px', 
              border: '1px solid #d9d9d9', 
              borderRadius: 4,
              fontSize: 14
            }} 
            placeholder="输入你的问题（按 Enter 发送）" 
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                handleSendManual()
              }
            }}
          />
          <button 
            style={{ 
              padding: '8px 16px', 
              border: '1px solid #d9d9d9', 
              borderRadius: 4, 
              background: sending || !inputText.trim() ? '#f5f5f5' : '#fff',
              cursor: sending || !inputText.trim() ? 'not-allowed' : 'pointer',
              fontSize: 14
            }}
            onClick={handleSendManual}
            disabled={sending || !inputText.trim()}
          >
            {sending ? '发送中...' : '发送'}
          </button>
          <button style={{ 
            padding: '8px 12px', 
            border: '1px solid #d9d9d9', 
            borderRadius: 4, 
            background: '#fff',
            cursor: 'pointer',
            fontSize: 12
          }}>
            自定义提示词
          </button>
          <button style={{ 
            padding: '8px 12px', 
            border: '1px solid #d9d9d9', 
            borderRadius: 4, 
            background: '#fff',
            cursor: 'pointer',
            fontSize: 12
          }}>
            笔记辅助
          </button>
        </div>
        
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <label style={{ fontSize: 12 }}>音频来源：<select value={audioSource} disabled={recording} onChange={e => setAudioSource(e.target.value as 'meeting' | 'microphone' | 'windows')}><option value="meeting">会议／系统音频</option><option value="windows">Windows 播放设备</option><option value="microphone">麦克风（测试）</option></select></label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{
              display: 'inline-block',
              width: 12,
              height: 12,
              borderRadius: '50%',
              background: recording ? (audioActive ? '#52c41a' : '#ff4d4f') : '#d9d9d9',
            }} />
            <span style={{ fontSize: 12, color: '#666' }}>
              {recording ? (audioActive ? '录音中' : '静音中') : '未录音'}
            </span>
          </div>
          
          <button 
            style={{ 
              background: recording ? '#ff4d4f' : '#1677ff', 
              color: '#fff', 
              padding: '10px 20px', 
              border: 'none', 
              borderRadius: 6,
              cursor: 'pointer',
              fontSize: 14,
              fontWeight: 500
            }} 
            onClick={recording ? handleStop : handleStart}
          >
            {recording ? '停止录音' : '开始面试'}
          </button>
          
          <button 
            style={{ 
              padding: '10px 16px', 
              border: '1px solid #d9d9d9', 
              borderRadius: 6, 
              background: '#fff',
              cursor: 'pointer',
              fontSize: 14
            }} 
            onClick={() => navigate('/interview/new')}
          >
            返回设置
          </button>
        </div>
      </div>
    </div>
  )
}

export default InterviewMeeting 

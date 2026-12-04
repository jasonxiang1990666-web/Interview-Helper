// 科大讯飞实时语音转写（大模型版）API工具
// 接口地址：wss://office-api-ast-dx.iflyaisol.com/ast/communicate/v1

import CryptoJS from 'crypto-js';
import type { MeetingMessage } from '@/store/interviewStore'
import { useXfyunConfigStore } from '@/store/xfyunConfigStore'

// 获取符合讯飞大模型要求的 UTC+8 时间格式：YYYY-MM-DDTHH:mm:ss+0800
function getUtcString() {
  const date = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getUTCFullYear();
  const MM = pad(date.getUTCMonth() + 1);
  const dd = pad(date.getUTCDate());
  const HH = pad(date.getUTCHours());
  const mm = pad(date.getUTCMinutes());
  const ss = pad(date.getUTCSeconds());
  return `${yyyy}-${MM}-${dd}T${HH}:${mm}:${ss}+0800`;
}

function getUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

// 生成WebSocket URL（实时语音转写大模型版）
export function getRtasrWebSocketUrl() {
  const { getAppId, getApiKey, getApiSecret } = useXfyunConfigStore.getState();
  const appId = getAppId();
  const apiKey = getApiKey();
  const apiSecret = getApiSecret();
  
  if (!appId || !apiKey || !apiSecret) {
    throw new Error('科大讯飞大模型API配置未完成，请在设置中配置App ID、API Key和API Secret');
  }

  const params: Record<string, string> = {
    accessKeyId: apiKey,
    appId,
    audio_encode: 'pcm_s16le',
    lang: 'autodialect',
    role_type: '2',
    samplerate: '16000',
    utc: getUtcString(),
    uuid: getUuid(),
  };

  const baseString = Object.keys(params)
    .sort()
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key])}`)
    .join('&');

  const signature = CryptoJS.enc.Base64.stringify(
    CryptoJS.HmacSHA1(baseString, apiSecret)
  );

  return `wss://office-api-ast-dx.iflyaisol.com/ast/communicate/v1?${baseString}&signature=${encodeURIComponent(signature)}`;
}

// 创建WebSocket并处理转写
export function createRtasrWebSocket({
  onResult,
  onError,
  onOpen,
  onClose
}: {
  onResult: (data: any) => void,
  onError?: (e: Event) => void,
  onOpen?: () => void,
  onClose?: () => void
}) {
  const ws = new WebSocket(getRtasrWebSocketUrl());
  ws.onopen = () => {
    onOpen && onOpen();
  };
  ws.onmessage = (e) => {
    try {
      const json = JSON.parse(e.data);
      onResult(json);
    } catch (err) {
      // 忽略非JSON消息
    }
  };
  ws.onerror = (e) => {
    onError && onError(e);
  };
  ws.onclose = () => {
    onClose && onClose();
  };
  return ws;
}

// Wait briefly after both the latest transcript update and audible input.
const QUESTION_IDLE_MS = 1200
let textIdleTimer: number | null = null
let currentQuestionDetectionCallback: (() => void) | null = null
let hasPendingText = false

export function cleanupQuestionDetection() {
  if (textIdleTimer !== null) window.clearTimeout(textIdleTimer)
  textIdleTimer = null
  currentQuestionDetectionCallback = null
  hasPendingText = false
}

export function setAudioActiveState(audioActive: boolean) {
  if (audioActive && hasPendingText) scheduleQuestionDetection()
}

function scheduleQuestionDetection() {
  if (textIdleTimer !== null) window.clearTimeout(textIdleTimer)
  textIdleTimer = window.setTimeout(() => {
    textIdleTimer = null
    if (!hasPendingText) return
    hasPendingText = false
    currentQuestionDetectionCallback?.()
  }, QUESTION_IDLE_MS)
}

function resetTextIdleTimer(onQuestionDetection?: () => void) {
  if (onQuestionDetection) currentQuestionDetectionCallback = onQuestionDetection
  if (!currentQuestionDetectionCallback) return
  hasPendingText = true
  scheduleQuestionDetection()
}

export function parseRtasrResult(contentData: any, onQuestionDetected?: () => void, role: 'user' | 'asker' = 'user'): MeetingMessage[] {
  const result: MeetingMessage[] = []
  
  console.info('【parseRtasrResult】', contentData)
  
  try {
    if (!contentData || !contentData.cn || !contentData.cn.st || !contentData.cn.st.rt) {
      console.error('【parseRtasrResult】', 'dataObj is null')
      return result
    }

    // 只要讯飞有文字输出（含中间结果与最终结果），就重置 3.5 秒空闲定时器
    resetTextIdleTimer(onQuestionDetected)
    
    if (String(contentData.cn.st.type) !== '0') {
      return result
    }
    
    // Audio source determines the role; speaker IDs do not split a transcription.
    let content = ''
    contentData.cn.st.rt.forEach((rtItem: any) => {
      rtItem.ws.forEach((wsItem: any) => {
        wsItem.cw.forEach((cwItem: any) => { content += cwItem.w })
      })
    })

    if (content.trim()) {
      result.push({
        id: Date.now().toString() + Math.random(),
        timestamp: Date.now(),
        content: content.trim(),
        role,
        status: 'sent',
      })
    }

    return result
    
  } catch (e) {
    console.error('parseRtasrResult error', e)
    return result
  }
} 
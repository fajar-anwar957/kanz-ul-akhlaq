import '../zuzuChatInit'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useZuzuCompanion } from '../state/zuzuCompanion'
import { useZuzuChatClose, useZuzuChatOpen } from '../state/zuzuChatState'
import '../index.zuzu-chat.css'
import { useT } from '../i18n'
import { speakCute } from '../speech'
import { play } from '../sound'
import { haptic } from '../haptics'
import { zuzuChatGreeting, zuzuChatReply } from '../data/zuzuChat'
import { Icon } from './Icon'
import { ZuzuStage } from '../three/ZuzuStage'

type ChatMsg = { from: 'user' | 'zuzu'; text: string }

type SpeechRecognitionLike = {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

type SpeechRecognitionEventLike = {
  results: { length: number; [index: number]: { [index: number]: { transcript: string } } }
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null
  const w = window as Window & {
    SpeechRecognition?: new () => SpeechRecognitionLike
    webkitSpeechRecognition?: new () => SpeechRecognitionLike
  }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

function recognitionLang(lang: string): string {
  if (lang === 'ur') return 'ur-PK'
  if (lang === 'roman') return 'en-PK'
  return 'en-US'
}

declare global {
  interface Window {
    __ZUZU_CHAT_APP_MOUNTED?: boolean
  }
}

export function ZuzuChatTab() {
  useEffect(() => {
    window.__ZUZU_CHAT_APP_MOUNTED = true
  }, [])

  const chatOpen = useZuzuChatOpen()
  const closeChat = useZuzuChatClose()
  const react = useZuzuCompanion((s) => s.react)
  const gesture = useZuzuCompanion((s) => s.gesture)
  const mood = useZuzuCompanion((s) => s.mood)
  const speaking = useZuzuCompanion((s) => s.speaking)
  const { lang } = useT()

  const [messages, setMessages] = useState<ChatMsg[]>([])
  const [draft, setDraft] = useState('')
  const [listening, setListening] = useState(false)
  const recRef = useRef<SpeechRecognitionLike | null>(null)
  const greetedRef = useRef(false)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const sendMessage = useCallback(
    (raw: string) => {
      const text = raw.trim()
      if (!text) return
      play('tap')
      haptic(8)
      setDraft('')
      const reply = zuzuChatReply(text, lang)
      setMessages((prev) => [...prev.slice(-8), { from: 'user', text }, { from: 'zuzu', text: reply }])
      react('talk')
      speakCute(reply, { lang })
    },
    [lang, react],
  )

  useEffect(() => {
    if (!chatOpen) {
      greetedRef.current = false
      setListening(false)
      if (recRef.current) {
        try {
          recRef.current.abort()
        } catch {
          /* ignore */
        }
        recRef.current = null
      }
      return
    }

    react('wave')
    if (!greetedRef.current) {
      greetedRef.current = true
      const hello = zuzuChatGreeting(lang)
      setMessages([{ from: 'zuzu', text: hello }])
      speakCute(hello, { lang })
    }
    const focusId = window.setTimeout(() => inputRef.current?.focus(), 100)
    return () => window.clearTimeout(focusId)
  }, [chatOpen, lang, react])

  useEffect(() => {
    document.body.classList.toggle('zuzu-asking', chatOpen)
    return () => document.body.classList.remove('zuzu-asking')
  }, [chatOpen])

  useEffect(() => {
    if (!chatOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeChat()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [chatOpen, closeChat])

  useEffect(() => {
    const node = listRef.current
    if (!node) return
    node.scrollTop = node.scrollHeight
  }, [messages, chatOpen])

  useEffect(() => {
    return () => {
      if (recRef.current) {
        try {
          recRef.current.abort()
        } catch {
          /* ignore */
        }
      }
    }
  }, [])

  const micSupported = !!getSpeechRecognitionCtor()

  function toggleMic() {
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) return

    if (listening && recRef.current) {
      recRef.current.stop()
      setListening(false)
      return
    }

    play('tap')
    haptic(10)
    const rec = new Ctor()
    rec.lang = recognitionLang(lang)
    rec.interimResults = false
    rec.continuous = false
    rec.onresult = (event) => {
      const said = event.results[0]?.[0]?.transcript ?? ''
      if (said.trim()) sendMessage(said)
    }
    rec.onerror = () => setListening(false)
    rec.onend = () => {
      setListening(false)
      recRef.current = null
    }
    recRef.current = rec
    setListening(true)
    try {
      rec.start()
    } catch {
      setListening(false)
      recRef.current = null
    }
  }

  if (!chatOpen) return null

  const portalTarget = typeof document !== 'undefined' ? document.body : null
  if (!portalTarget) return null

  return createPortal(
    <>
      <button type="button" className="zuzu-chat-backdrop" aria-label="Close" onClick={() => closeChat()} />
      <div className="zuzu-chat-stage">
        <div className="zuzu-chat-mascot" aria-hidden>
          <ZuzuStage
            size="lg"
            transparent
            crisp
            mood={speaking ? 'talk' : mood}
            gesture={speaking ? 'talk' : gesture === 'none' ? 'wave' : gesture}
          />
        </div>
        <div className="zuzu-chat" role="dialog" aria-modal="true" aria-labelledby="zuzu-chat-title">
        <header className="zuzu-chat-head">
          <div>
            <strong id="zuzu-chat-title">Zuzu</strong>
            <span className="zuzu-chat-sub">
              {listening
                ? lang === 'ur'
                  ? 'سن رہا ہوں…'
                  : 'Listening…'
                : lang === 'ur'
                  ? 'میسج یا آواز بھیجیں'
                  : 'Message or voice'}
            </span>
          </div>
          <button type="button" className="zuzu-chat-close" aria-label="Close" onClick={() => closeChat()}>
            ×
          </button>
        </header>
        <div className="zuzu-chat-messages" ref={listRef}>
          {messages.map((msg, index) => (
            <p key={`${index}-${msg.from}`} className={`zuzu-chat-msg zuzu-chat-msg--${msg.from}`}>
              {msg.text}
            </p>
          ))}
        </div>
        <form
          className="zuzu-chat-form"
          onSubmit={(event) => {
            event.preventDefault()
            sendMessage(draft)
          }}
        >
          <button
            type="button"
            className={`zuzu-chat-mic${listening ? ' is-listening' : ''}`}
            aria-label={micSupported ? (listening ? 'Stop listening' : 'Voice message') : 'Voice not supported'}
            aria-pressed={listening}
            disabled={!micSupported}
            title={micSupported ? undefined : 'Voice typing not supported in this browser'}
            onClick={toggleMic}
          >
            <Icon name="mic" size={20} className="zuzu-chat-mic-icon" aria-hidden />
          </button>
          <input
            ref={inputRef}
            className="zuzu-chat-input"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={lang === 'ur' ? 'یہاں لکھیں…' : lang === 'roman' ? 'Yahan likho…' : 'Type here…'}
            autoComplete="off"
            enterKeyHint="send"
          />
          <button type="submit" className="zuzu-chat-send" aria-label="Send" disabled={!draft.trim()}>
            Go
          </button>
        </form>
        </div>
      </div>
    </>,
    portalTarget,
  )
}
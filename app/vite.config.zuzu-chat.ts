import type { Plugin } from 'vite'

export function zuzuChatDevPlugin(): Plugin {
  return {
    name: 'zuzu-chat-wire',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('/app/src/')) return null
      if (id.endsWith('App.tsx')) {
        if (code.includes('ZuzuChatTab')) return null
        let next = code
        if (!next.includes("from './design/ZuzuChatTab'")) {
          next = next.replace(
            "import { ZuzuCompanion } from './design/ZuzuCompanion'",
            "import { ZuzuCompanion } from './design/ZuzuCompanion'\nimport { ZuzuChatTab } from './design/ZuzuChatTab'",
          )
        }
        next = next.replace('<ZuzuCompanion />', '<ZuzuCompanion />\n        <ZuzuChatTab />')
        return next === code ? null : { code: next, map: null }
      }
      if (id.endsWith('design/ZuzuCompanion.tsx')) {
        if (code.includes('openZuzuChat')) return null
        let next = code.replace(
          "import { haptic } from '../haptics'",
          "import { haptic } from '../haptics'\nimport { openZuzuChat } from '../lib/openZuzuChat'",
        )
        next = next.replace(
          /onTap=\{\(\) => \{\s*play\('tap'\)\s*haptic\(10\)\s*react\('wave'\)\s*\}\}/,
          "onTap={() => openZuzuChat('wave')}",
        )
        return next === code ? null : { code: next, map: null }
      }
      if (id.endsWith('screens/home/Home.tsx')) {
        if (code.includes('openZuzuChat')) return null
        let next = code.replace(
          "import { useT } from '../../i18n'",
          "import { useT } from '../../i18n'\nimport { openZuzuChat } from '../../lib/openZuzuChat'",
        )
        next = next.replace(
          /onClick=\{\(\) => reactZuzu\(selected \? 'point' : 'wave'\)\}/g,
          "onClick={() => openZuzuChat(selected ? 'point' : 'wave')}",
        )
        next = next.replace(
          /onTap=\{\(\) => reactZuzu\(selected \? 'point' : 'wave'\)\}/,
          "onTap={() => openZuzuChat(selected ? 'point' : 'wave')}",
        )
        return next === code ? null : { code: next, map: null }
      }
      if (id.endsWith('screens/world/Location.tsx')) {
        if (code.includes('openZuzuChat')) return null
        let next = code.replace(
          "import { haptic } from '../../haptics'",
          "import { haptic } from '../../haptics'\nimport { openZuzuChat } from '../../lib/openZuzuChat'",
        )
        next = next.replace(/onTap=\{\(\) => reactZuzu\('wave'\)\}/, "onTap={() => openZuzuChat('wave')}")
        return next === code ? null : { code: next, map: null }
      }
      if (id.endsWith('state/zuzuCompanion.ts')) {
        if (code.includes('chatOpen:')) return null
        let next = code.replace(
          "  flash: 'none' | 'good' | 'bad' | 'reward'\n  setSpeaking:",
          "  flash: 'none' | 'good' | 'bad' | 'reward'\n  chatOpen: boolean\n  setSpeaking:",
        )
        next = next.replace(
          '  resetIdle: () => void\n}',
          "  resetIdle: () => void\n  openChat: () => void\n  closeChat: () => void\n  toggleChat: () => void\n}",
        )
        next = next.replace(
          "  flash: 'none',\n\n  setSpeaking:",
          "  flash: 'none',\n  chatOpen: false,\n\n  openChat: () => set({ chatOpen: true }),\n  closeChat: () => set({ chatOpen: false }),\n  toggleChat: () => set({ chatOpen: !get().chatOpen }),\n\n  setSpeaking:",
        )
        return next === code ? null : { code: next, map: null }
      }
      if (id.endsWith('main.tsx')) {
        if (code.includes('zuzuChatInit')) return null
        const next = code.replace("import './index.css'", "import './index.css'\nimport './zuzuChatInit'")
        return next === code ? null : { code: next, map: null }
      }
      if (id.endsWith('index.css')) {
        if (code.includes('.zuzu-chat {')) return null
        const css = `
.zuzu-chat-backdrop {
  position: fixed; inset: 0; z-index: 31;
  border: 0; padding: 0; margin: 0;
  background: rgba(27, 18, 48, 0.28);
  cursor: pointer;
}
.zuzu-chat {
  position: fixed;
  left: 50%;
  translate: -50% 0;
  bottom: calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 12px);
  z-index: 32;
  width: min(360px, 92vw);
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px 12px;
  border-radius: 20px;
  border: 3px solid #1f3a8a;
  background: linear-gradient(180deg, #fffdf6, #ffe9c8);
  box-shadow: 0 6px 0 rgba(224, 86, 122, 0.28);
  pointer-events: auto;
}
.zuzu-chat-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.zuzu-chat-head strong {
  display: block;
  font-size: 1rem;
  color: #1f3a8a;
}
.zuzu-chat-sub {
  display: block;
  font-size: 11px;
  font-weight: 700;
  color: #4a5568;
}
.zuzu-chat-close {
  flex: 0 0 auto;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: 2px solid #1f3a8a;
  background: #fff;
  font-size: 1.25rem;
  line-height: 1;
  cursor: pointer;
}
.zuzu-chat-messages {
  max-height: 160px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 4px 2px;
}
.zuzu-chat-msg {
  margin: 0;
  padding: 8px 10px;
  border-radius: 14px;
  font-size: 0.88rem;
  font-weight: 700;
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.zuzu-chat-msg--zuzu {
  align-self: flex-start;
  max-width: 92%;
  background: #fff;
  border: 2px solid #1f3a8a;
}
.zuzu-chat-msg--user {
  align-self: flex-end;
  max-width: 92%;
  background: #d7eeff;
  border: 2px solid #4ba3e3;
}
.zuzu-chat-form {
  display: flex;
  align-items: center;
  gap: 6px;
}
.zuzu-chat-mic,
.zuzu-chat-send {
  flex: 0 0 auto;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  border: 2px solid #1f3a8a;
  background: #fff;
  font-size: 1.1rem;
  cursor: pointer;
}
.zuzu-chat-mic:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.zuzu-chat-mic.is-listening {
  animation: zuzuChatMicPulse 1s ease-in-out infinite;
  background: #ffe0ec;
}
@keyframes zuzuChatMicPulse {
  0%, 100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(224, 86, 122, 0.35); }
  50% { transform: scale(1.05); box-shadow: 0 0 0 6px rgba(224, 86, 122, 0); }
}
.zuzu-chat-input {
  flex: 1;
  min-width: 0;
  height: 40px;
  padding: 0 12px;
  border-radius: 12px;
  border: 2px solid #1f3a8a;
  font: inherit;
  font-weight: 700;
  background: #fff;
}
.zuzu-chat-send:disabled {
  opacity: 0.5;
}
@media (prefers-reduced-motion: reduce) {
  .zuzu-chat-mic.is-listening { animation: none; }
}
`
        return { code: code + css, map: null }
      }
      return null
    },
  }
}
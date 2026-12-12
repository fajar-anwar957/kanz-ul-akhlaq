import { createRoot, type Root } from 'react-dom/client'
import { ZuzuChatTab } from './ZuzuChatTab'

let mountedRoot: Root | null = null

export function ensureZuzuChatUi(): void {
  if (mountedRoot || typeof document === 'undefined' || window.__ZUZU_CHAT_APP_MOUNTED) return
  const host = document.getElementById('zuzu-chat-root') ?? document.createElement('div')
  host.id = 'zuzu-chat-root'
  if (!host.parentElement) document.body.appendChild(host)
  mountedRoot = createRoot(host)
  mountedRoot.render(<ZuzuChatTab />)
}
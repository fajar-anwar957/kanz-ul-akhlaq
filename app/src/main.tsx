import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import '@fontsource/baloo-2/700.css'
import '@fontsource/nunito/400.css'
import '@fontsource/nunito/700.css'
import '@fontsource/nunito/800.css'
import './index.css'
import './zuzuChatInit'
import { App } from './App'

/**
 * Stale service workers often serve a blank shell until a hard reload.
 * Clear old controllers in dev, and only register PWA in production builds.
 */
async function setupServiceWorker(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return

  if (import.meta.env.DEV) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations()
      await Promise.all(regs.map((reg) => reg.unregister()))
      if ('caches' in window) {
        const keys = await caches.keys()
        await Promise.all(keys.map((key) => caches.delete(key)))
      }
    } catch {
      /* ignore */
    }
    return
  }

  registerSW({
    immediate: true,
    onRegisteredSW(_url, registration) {
      // Pull updates so navigations are not stuck on an empty cached shell.
      void registration?.update()
    },
  })
}

void setupServiceWorker()

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  window.__kanzInstall = event as BeforeInstallPromptEvent
})

const root = document.getElementById('root')
if (root) {
  // If a prior crash left an empty shell, never stay stuck on pure white.
  root.style.minHeight = '100dvh'
  root.style.background = '#eef6ff'
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

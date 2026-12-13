let wired = false

export function wireZuzuChatTaps(): void {
  if (wired || typeof document === 'undefined') return
  wired = true

  document.addEventListener(
    'click',
    (event) => {
      if (event.defaultPrevented) return
      const target = event.target
      if (!(target instanceof Element)) return

      if (target.closest('.zuzu-nav-help, .zuzu-chat, .zuzu-chat-backdrop, .zuzu-chat-stage')) return

      const companion = target.closest('.zuzu-companion, .zuzu-companion-stage, .loc-bubble-zuzu')
      const buddy = target.closest('.hub-buddy-zuzu, .hub-buddy-bubble')
      if (!companion && !buddy) return

      const pointing = document.querySelector('.hub-buddy.is-pointing')
      void import('./lib/openZuzuChat').then((m) => m.openZuzuChat(pointing ? 'point' : 'wave'))
    },
    true,
  )
}
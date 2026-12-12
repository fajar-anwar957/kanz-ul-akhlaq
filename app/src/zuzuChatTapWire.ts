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

      if (target.closest('.zuzu-companion-stage, .loc-bubble-zuzu')) {
        event.preventDefault()
        event.stopImmediatePropagation()
        void import('./lib/openZuzuChat').then((m) => m.openZuzuChat('wave'))
        return
      }

      if (target.closest('.hub-buddy-zuzu')) {
        event.preventDefault()
        event.stopImmediatePropagation()
        const pointing = document.querySelector('.hub-buddy.is-pointing')
        void import('./lib/openZuzuChat').then((m) => m.openZuzuChat(pointing ? 'point' : 'wave'))
      }
    },
    true,
  )
}
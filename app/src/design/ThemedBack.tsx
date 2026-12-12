import { useLocation, useNavigate } from 'react-router-dom'
import { useT } from '../i18n'
import { play } from '../sound'
import { haptic } from '../haptics'

/** Routes where Back would fight the hub / onboarding / fullscreen story. */
function shouldHide(path: string): boolean {
  if (path === '/' || path.startsWith('/onboarding')) return true
  if (/^\/stories\/[^/]+/.test(path)) return true
  return false
}

function fallbackFor(path: string): string {
  if (path.startsWith('/play/')) return '/play'
  if (path.startsWith('/world/')) return '/'
  if (path.startsWith('/stories')) return '/'
  if (path.startsWith('/parent')) return '/me'
  return '/'
}

/**
 * Bubble-style Back control — available on every kids-app screen except hub,
 * onboarding, and fullscreen story play (those have their own chrome).
 */
export function ThemedBack() {
  const { t } = useT()
  const navigate = useNavigate()
  const location = useLocation()
  if (shouldHide(location.pathname)) return null

  function goBack() {
    play('tap')
    haptic(8)
    const fallback = fallbackFor(location.pathname)
    const idx = (window.history.state as { idx?: number } | null)?.idx
    const canGoBack = typeof idx === 'number' ? idx > 0 : window.history.length > 1
    if (canGoBack) navigate(-1)
    else navigate(fallback)
  }

  return (
    <button type="button" className="themed-back" onClick={goBack} aria-label={t('back')}>
      <span className="themed-back-arrow" aria-hidden>
        ←
      </span>
      <span className="themed-back-label">{t('back')}</span>
    </button>
  )
}

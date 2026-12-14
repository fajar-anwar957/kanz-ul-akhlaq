import { useLocation, useNavigate } from 'react-router-dom'
import { useT } from '../i18n'
import { play } from '../sound'
import { haptic } from '../haptics'

/** Routes where Back would fight the hub / onboarding / fullscreen story. */
function shouldHide(path: string): boolean {
  if (path === '/' || path.startsWith('/onboarding') || path.startsWith('/choose-hero')) return true
  if (/^\/stories\/[^/]+/.test(path)) return true
  // Combined Quests + Daily Tasks already has Back in the header.
  if (path === '/daily-tasks' || path === '/missions') return true
  return false
}

function fallbackFor(path: string): string {
  if (path.startsWith('/play/')) return '/play'
  if (path.startsWith('/world/')) return '/'
  if (path.startsWith('/stories')) return '/'
  if (path.startsWith('/parent')) return '/me'
  if (path === '/me' || path === '/badges' || path === '/thinking' || path === '/daily-tasks' || path === '/missions') return '/'
  return '/'
}

/**
 * Bubble-style Back — sits in the content chrome, clear of the sidebar widgets.
 */
export function ThemedBack() {
  const { t } = useT()
  const navigate = useNavigate()
  const location = useLocation()
  if (shouldHide(location.pathname)) return null

  const withTabs =
    !location.pathname.startsWith('/parent-setup') &&
    !location.pathname.startsWith('/dev')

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
    <button
      type="button"
      className={`themed-back${withTabs ? ' themed-back--with-nav' : ''}`}
      onClick={goBack}
      aria-label={t('back')}
    >
      <span className="themed-back-arrow" aria-hidden>
        ←
      </span>
      <span className="themed-back-label">{t('back')}</span>
    </button>
  )
}

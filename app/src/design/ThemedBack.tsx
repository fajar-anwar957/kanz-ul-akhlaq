import { useLocation, useNavigate } from 'react-router-dom'
import { useT } from '../i18n'
import { play } from '../sound'
import { haptic } from '../haptics'

/** Hub, first-time setup, and the parent dashboard already have their own way out. */
function shouldHide(path: string): boolean {
  if (path === '/' || path.startsWith('/onboarding') || path.startsWith('/choose-hero')) return true
  if (path.startsWith('/parent')) return true
  if (path.startsWith('/feedback')) return true
  if (/^\/stories\/[^/]+/.test(path)) return true
  /* Quests draws its own Back in the page header. */
  if (path === '/missions') return true
  return false
}

function fallbackFor(path: string): string {
  if (path.startsWith('/play/')) return '/play'
  if (path.startsWith('/world/')) return '/'
  if (path.startsWith('/stories')) return '/'
  if (path.startsWith('/parent')) return '/'
  if (path === '/me' || path === '/badges' || path === '/thinking' || path === '/daily-tasks') return '/'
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

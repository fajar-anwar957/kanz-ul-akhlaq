import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { ZuzuStage } from '../three/ZuzuStage'
import { useZuzuCompanion } from '../state/zuzuCompanion'
import { play } from '../sound'
import { haptic } from '../haptics'
import { openZuzuChat } from '../lib/openZuzuChat'
import { speakCute, stopSpeaking } from '../speech'
import { useT } from '../i18n'
import { ZuzuSubtitles } from './ZuzuSubtitles'

type Placement = 'hidden' | 'peek-left' | 'hang-top' | 'sneak-corner' | 'peek-back'

const TIPS: Record<Exclude<Placement, 'hidden'>, string> = {
  'peek-left': 'Psst! Tap me anytime if you want a tiny tip.',
  'hang-top': 'Hi! I am hanging up here. Need a hint? Tap me!',
  'sneak-corner': 'I sneak in to cheer you on. You are doing great!',
  'peek-back': 'Want to go back? Tap the glowing Back button — or tap me and I will help!',
}

/**
 * App-level Zuzu — peeks / hangs / sneaks instead of sitting in a static box.
 * Can coach navigation (including Back) with a soft spoken tip.
 */
export function ZuzuCompanion() {
  const { t } = useT()
  const location = useLocation()
  const navigate = useNavigate()
  const gesture = useZuzuCompanion((s) => s.gesture)
  const mood = useZuzuCompanion((s) => s.mood)
  const speaking = useZuzuCompanion((s) => s.speaking)
  const flash = useZuzuCompanion((s) => s.flash)
  const react = useZuzuCompanion((s) => s.react)
  const lastEnterMode = useRef<string | null>(null)
  const [tip, setTip] = useState('')
  const [showTip, setShowTip] = useState(false)
  const [dock, setDock] = useState<HTMLElement | null>(null)

  useLayoutEffect(() => {
    const sync = () => {
      const slot = document.querySelector('.screen:not(.hub-shell):not(.loc-shell) .nav-zuzu-slot')
      setDock(slot instanceof HTMLElement ? slot : null)
    }
    sync()
    const frame = window.requestAnimationFrame(sync)
    return () => window.cancelAnimationFrame(frame)
  }, [location.pathname])

  const placement = useMemo((): Placement => {
    const path = location.pathname
    if (path === '/' || path.startsWith('/onboarding') || path.startsWith('/choose-hero') || path.startsWith('/dev')) return 'hidden'
    if (path.startsWith('/parent')) return 'hidden'
    if (path.startsWith('/feedback')) return 'hidden'
    if (/^\/stories\/[^/]+/.test(path)) return 'hidden'
    if (path.startsWith('/play/')) return 'sneak-corner'
    if (path.startsWith('/world/')) return 'hang-top'
    if (path === '/me' || path === '/thinking' || path === '/badges') return 'peek-back'
    if (path.startsWith('/missions') || path === '/daily-tasks' || path === '/play') return 'peek-left'
    return 'peek-left'
  }, [location.pathname])

  useEffect(() => () => stopSpeaking(), [])

  useEffect(() => {
    if (placement === 'hidden') {
      lastEnterMode.current = placement
      setShowTip(false)
      setTip('')
      return
    }
    if (lastEnterMode.current === placement) return
    lastEnterMode.current = placement
    react('enter')
    // Soft entrance tip once per placement change (no heavy box label).
    const line = TIPS[placement]
    setTip(line)
    setShowTip(true)
    const hide = window.setTimeout(() => setShowTip(false), 5200)
    return () => window.clearTimeout(hide)
  }, [placement, react])

  if (placement === 'hidden') return null

  const activeGesture = speaking ? 'talk' : gesture
  const activeMood = speaking ? 'talk' : mood

  function helpNavigate() {
    play('tap')
    haptic(10)
    if (placement === 'peek-back') {
      const line = 'Sure! Tap the Back button up there — or I can take you home. Going back now!'
      setTip(line)
      setShowTip(true)
      speakCute(line, {
        lang: 'en',
        onEnd: () => {
          const idx = (window.history.state as { idx?: number } | null)?.idx
          const canGoBack = typeof idx === 'number' ? idx > 0 : window.history.length > 1
          if (canGoBack) navigate(-1)
          else navigate('/')
        },
      })
      return
    }
    openZuzuChat('wave')
  }

  function onZuzuTap() {
    openZuzuChat('wave')
  }

  const tree = (
    <aside
      className={`zuzu-companion zuzu-companion--${placement}${dock ? ' zuzu-companion--in-nav' : ''}${flash !== 'none' ? ` flash-${flash}` : ''}${speaking ? ' is-talking' : ''}`}
      aria-label="Zuzu companion"
      onClick={(event) => {
        const target = event.target
        if (target instanceof Element && target.closest('.zuzu-nav-help')) return
        onZuzuTap()
      }}
    >
      <div className="zuzu-companion-stage">
        <ZuzuStage
          key={placement}
          size="lg"
          transparent
          crisp
          mood={activeMood}
          gesture={activeGesture}
          onTap={onZuzuTap}
        />
      </div>
      {showTip && tip ? <ZuzuSubtitles key={tip} text={tip} className="zuzu-companion-subs" /> : null}
      {placement === 'peek-back' ? (
        <button type="button" className="zuzu-nav-help" onClick={helpNavigate}>
          {t('back')}
        </button>
      ) : null}
    </aside>
  )

  return dock ? createPortal(tree, dock) : tree
}

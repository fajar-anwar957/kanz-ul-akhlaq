import { useEffect, useMemo, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { ZuzuStage } from '../three/ZuzuStage'
import { useZuzuCompanion } from '../state/zuzuCompanion'
import { play } from '../sound'
import { haptic } from '../haptics'
import { openZuzuChat } from '../lib/openZuzuChat'

/**
 * Single app-level Zuzu host for activity screens (missions, play, games, world, etc.).
 * Hub (`/`) keeps its own buddy stage so the neighbourhood layout stays intact —
 * both share the same companion store so speech/reactions stay in sync.
 * One Canvas/mixer stays mounted while `mode` is stable (no remount on every path tick).
 */
export function ZuzuCompanion() {
  const location = useLocation()
  const gesture = useZuzuCompanion((s) => s.gesture)
  const mood = useZuzuCompanion((s) => s.mood)
  const speaking = useZuzuCompanion((s) => s.speaking)
  const flash = useZuzuCompanion((s) => s.flash)
  const react = useZuzuCompanion((s) => s.react)
  const lastEnterMode = useRef<string | null>(null)

  const mode = useMemo(() => {
    const path = location.pathname
    if (path === '/' || path.startsWith('/onboarding') || path.startsWith('/dev')) return 'hidden' as const
    // Full-screen 3D story embed — keep Zuzu off the canvas.
    if (/^\/stories\/[^/]+/.test(path)) return 'hidden' as const
    if (path.startsWith('/play/')) return 'game' as const
    if (path.startsWith('/world/')) return 'world' as const
    if (path.startsWith('/missions') || path === '/play') return 'rail' as const
    return 'rail' as const
  }, [location.pathname])

  useEffect(() => {
    if (mode === 'hidden') {
      lastEnterMode.current = mode
      return
    }
    // Wave once per placement mode — not on every React re-render or speech tick.
    if (lastEnterMode.current === mode) return
    lastEnterMode.current = mode
    react('enter')
  }, [mode, react])

  if (mode === 'hidden') return null

  const activeGesture = speaking ? 'talk' : gesture
  const activeMood = speaking ? 'talk' : mood

  return (
    <aside
      className={`zuzu-companion zuzu-companion--${mode}${flash !== 'none' ? ` flash-${flash}` : ''}${speaking ? ' is-talking' : ''}`}
      aria-label="Zuzu companion"
    >
      <div className="zuzu-companion-stage">
        <ZuzuStage
          key={mode}
          size="md"
          transparent
          mood={activeMood}
          gesture={activeGesture}
          onTap={() => openZuzuChat('wave')}
        />
      </div>
      <p className="zuzu-companion-label">
        <strong>Zuzu</strong>
        <span>{speaking ? 'is talking…' : flash === 'good' ? 'Great job!' : flash === 'bad' ? 'Try again!' : flash === 'reward' ? 'Yay!' : 'is with you'}</span>
      </p>
    </aside>
  )
}

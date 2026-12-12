import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useProfile } from '../state/profile'
import { emptyBag, useRewards } from '../state/rewards'
import { levelFromXp } from '../lib/level'
import { play } from '../sound'
import { ZuzuAvatar } from './ZuzuAvatar'
import { haptic } from '../haptics'

export function WorldHUD() {
  const navigate = useNavigate()
  const child = useProfile((state) => state.children.find((item) => item.id === state.activeId))
  const activeId = useProfile((state) => state.activeId)
  const rawBag = useRewards((state) => state.byChild[activeId])
  const bag = useMemo(() => ({ ...emptyBag(), ...rawBag, badges: rawBag?.badges ?? [] }), [rawBag])
  const { level, into, need } = levelFromXp(bag.xp)
  const progress = need === 0 ? 0 : Math.min(100, (into / need) * 100)
  const trophies = bag.badges.length
  const [flies, setFlies] = useState<number[]>([])

  useEffect(() => {
    const onCoins = (event: Event) => {
      const count = (event as CustomEvent<number>).detail || 5
      const ids = Array.from({ length: Math.min(8, count) }, () => Date.now() + Math.random())
      setFlies(ids)
      window.setTimeout(() => setFlies([]), 900)
    }
    window.addEventListener('kanz-coins', onCoins)
    return () => window.removeEventListener('kanz-coins', onCoins)
  }, [])

  if (!child) return null

  function go(path: string) {
    play('tap')
    haptic(6)
    navigate(path)
  }

  return (
    <header className="world-hud">
      <button
        type="button"
        className="world-profile"
        onClick={() => go('/me')}
      >
        <ZuzuAvatar />
        <div className="world-profile-text">
          <strong>{child.name}</strong>
          <span className="world-level">Level {level} <span aria-hidden>⭐</span></span>
          <span className="world-xp-row">
            <span
              className="world-xp"
              role="progressbar"
              aria-valuenow={into}
              aria-valuemin={0}
              aria-valuemax={need}
              aria-label={`${into} of ${need} XP`}
            >
              <i style={{ width: `${progress}%` }} />
            </span>
            <span className="world-xp-label">{into}/{need}</span>
          </span>
        </div>
      </button>

      <div className="world-resources">
        <div className="world-pill gold">
          <span aria-hidden>🪙</span>
          <strong>{bag.coins}</strong>
          <button type="button" className="world-plus" onClick={() => go('/shop')} aria-label="Shop">+</button>
          {flies.map((id, index) => (
            <motion.span
              key={id}
              className="fly-coin"
              initial={{ y: 40 + index * 6, opacity: 1 }}
              animate={{ y: -10, opacity: 0 }}
              transition={{ duration: 0.7 }}
            >🪙</motion.span>
          ))}
        </div>
        <div className="world-pill heart">
          <span aria-hidden>❤️</span>
          <strong>{bag.hearts}</strong>
          <button type="button" className="world-plus" onClick={() => go('/missions')} aria-label="Quests">+</button>
        </div>
        <div className="world-pill gem">
          <span aria-hidden>💎</span>
          <strong>{bag.gems}</strong>
          <button type="button" className="world-plus" onClick={() => go('/badges')} aria-label="Badges">+</button>
        </div>
      </div>

      <div className="world-menu">
        <button type="button" className="world-icon-btn" onClick={() => go('/daily-tasks')} aria-label="Daily Tasks">✅</button>
        <button type="button" className="world-icon-btn" onClick={() => go('/stories')} aria-label="Library">📚</button>
        <button type="button" className="world-icon-btn" onClick={() => go('/room')} aria-label="Inventory">🎒</button>
        <button type="button" className="world-icon-btn" onClick={() => go('/missions')} aria-label="Rewards">🎁</button>
        <button type="button" className="world-icon-btn" onClick={() => go('/badges')} aria-label={`Trophies, ${trophies}`}>
          <span aria-hidden>🏆</span>
          <span className="world-count">{trophies}</span>
        </button>
        <button type="button" className="world-icon-btn" onClick={() => go('/me')} aria-label="Settings">⚙️</button>
        <button type="button" className="world-icon-btn world-icon-btn-parents" onClick={() => go('/parent')} aria-label="Parents">
          <span aria-hidden>🔒</span>
        </button>
      </div>
    </header>
  )
}

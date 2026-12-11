import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { useProfile } from '../state/profile'
import { useRewards } from '../state/rewards'
import { levelFromXp } from '../lib/level'
import { useT } from '../i18n'

export function TopBar() {
  const { t } = useT()
  const activeId = useProfile((state) => state.activeId)
  const bag = useRewards((state) => state.byChild[activeId])
  const coins = bag?.coins ?? 0
  const xp = bag?.xp ?? 0
  const streak = bag?.streak ?? 0
  const { level, into, need } = levelFromXp(xp)
  const progress = need === 0 ? 0 : into / need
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

  const radius = 16
  const circ = 2 * Math.PI * radius

  return (
    <header className="topbar">
      <div className="stat" aria-label={t('streak')}>
        <span className="flame">🔥</span>
        <strong>{streak}</strong>
      </div>
      <div className="stat coins" id="coin-target" aria-label={t('coins')}>
        <span>🪙</span>
        <strong>{coins}</strong>
        {flies.map((id, index) => (
          <motion.span
            key={id}
            className="fly-coin"
            initial={{ y: 80 + index * 8, x: -40 - index * 10, opacity: 1 }}
            animate={{ y: 0, x: 0, opacity: 0.2 }}
            transition={{ duration: 0.7, ease: 'easeOut' }}
          >
            🪙
          </motion.span>
        ))}
      </div>
      <div className="level" aria-label={`${t('level')} ${level}`}>
        <svg width="44" height="44" viewBox="0 0 44 44">
          <circle cx="22" cy="22" r={radius} stroke="#A5C4FF" strokeWidth="4" fill="white" />
          <circle
            cx="22"
            cy="22"
            r={radius}
            stroke="#F6C343"
            strokeWidth="4"
            fill="none"
            strokeDasharray={circ}
            strokeDashoffset={circ * (1 - progress)}
            strokeLinecap="round"
            transform="rotate(-90 22 22)"
          />
          <text x="22" y="26" textAnchor="middle" fontSize="12" fontWeight="800" fill="#3B2A6B">
            {level}
          </text>
        </svg>
      </div>
    </header>
  )
}

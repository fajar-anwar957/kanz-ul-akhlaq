import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { Button } from '../../design/Button'
import { BilalTalk } from '../../design/BilalTalk'
import { bilalGameIntro } from '../../data/bilalTour'
import { useT } from '../../i18n'
import { useProfile } from '../../state/profile'
import { completeGame } from '../../logic/engine'
import type { AgeGroup, Stars } from '../../types'
import { play } from '../../sound'
import { hapticSuccess } from '../../haptics'
import { celebrate } from '../../fx'

function difficultyFor(age: AgeGroup | undefined): 1 | 2 | 3 {
  if (age === '5-6') return 1
  if (age === '11-12') return 3
  return 2
}

type Api = {
  running: boolean
  difficulty: 1 | 2 | 3
  age: AgeGroup
  finish: (stars: Stars) => void
}

export function GameShell({
  gameId,
  title,
  rules,
  seconds,
  children,
}: {
  gameId: string
  title: string
  rules: string
  seconds: number
  children: (api: Api) => ReactNode
}) {
  const { t, lang } = useT()
  const navigate = useNavigate()
  const child = useProfile((state) => state.children.find((item) => item.id === state.activeId))
  const difficulty = difficultyFor(child?.ageGroup)
  const [phase, setPhase] = useState<'intro' | 'play' | 'end'>('intro')
  const [left, setLeft] = useState(seconds)
  const [paused, setPaused] = useState(false)
  const [stars, setStars] = useState<Stars>(0)
  const [help, setHelp] = useState(() => localStorage.getItem(`kanz.tutorial.${gameId}`) !== '1')
  const done = useRef(false)

  useEffect(() => {
    if (phase !== 'play' || paused) return
    const id = window.setInterval(() => {
      setLeft((value) => {
        if (value <= 1) {
          window.clearInterval(id)
          return 0
        }
        return value - 1
      })
    }, 1000)
    return () => window.clearInterval(id)
  }, [phase, paused])

  const api = useMemo<Api>(() => ({
    running: phase === 'play' && !paused && left > 0,
    difficulty,
    age: child?.ageGroup ?? '7-8',
    finish: (next) => {
      if (done.current) return
      done.current = true
      setStars(next)
      setPhase('end')
      if (next > 0) {
        play('success')
        hapticSuccess()
      }
      if (next === 3) celebrate()
      void completeGame(gameId, next)
    },
  }), [phase, paused, left, difficulty, child?.ageGroup, gameId])

  useEffect(() => {
    if (phase === 'play' && left === 0) api.finish(stars > 0 ? stars : 1)
  }, [left, phase, api, stars])

  return (
    <ScreenShell tabs={false}>
      <div className="hud">
        <button type="button" className="icon-btn" onClick={() => navigate('/play')}>{t('back')}</button>
        <strong>{title}</strong>
        <span>{left}s</span>
      </div>
      {phase === 'intro' ? (
        <div className="game-shell-intro game-stage">
          <BilalTalk text={bilalGameIntro(lang, title, rules)} auto onceKey={`game-intro-${gameId}`} />
          <Button onClick={() => { setPhase('play'); localStorage.setItem(`kanz.tutorial.${gameId}`, '1'); setHelp(false) }}>{t('start_game')}</Button>
        </div>
      ) : null}
      {phase === 'play' ? (
        <div className="game-stage" style={{ position: 'relative' }}>
          {help ? <div className="hand">👆 {t('tutorial_hand')}</div> : null}
          <div className="game-progress" aria-hidden>
            <span style={{ width: `${Math.max(4, (left / seconds) * 100)}%` }} />
          </div>
          {children(api)}
          <Button variant="ghost" onClick={() => setPaused((value) => !value)}>{paused ? t('resume') : t('pause')}</Button>
        </div>
      ) : null}
      {phase === 'end' ? (
        <div className="card end-card">
          <h2>{t('you_got')}</h2>
          <p className="stars">{'★'.repeat(stars)}{'☆'.repeat(3 - stars)}</p>
          <p>{stars * 5} {t('coins')}</p>
          <Button onClick={() => navigate('/play')}>{t('back_play')}</Button>
          <Button variant="ghost" onClick={() => { done.current = false; setLeft(seconds); setStars(0); setPhase('play') }}>{t('replay')}</Button>
        </div>
      ) : null}
    </ScreenShell>
  )
}

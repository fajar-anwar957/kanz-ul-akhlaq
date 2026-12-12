import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { Button } from '../../design/Button'
import { BilalTalk } from '../../design/BilalTalk'
import { GameFeedback } from '../../design/GameFeedback'
import { bilalGameIntro } from '../../data/bilalTour'
import { useT } from '../../i18n'
import { useProfile } from '../../state/profile'
import { useZuzuCompanion } from '../../state/zuzuCompanion'
import { completeGame } from '../../logic/engine'
import type { AgeGroup, Stars } from '../../types'
import { play } from '../../sound'
import { hapticSuccess, haptic } from '../../haptics'
import { celebrate } from '../../fx'
import { stopSpeaking } from '../../speech'
import { AmbientFx } from './AmbientFx'

function difficultyFor(age: AgeGroup | undefined): 1 | 2 | 3 {
  if (age === '5-6') return 1
  if (age === '11-12') return 3
  return 2
}

type FeedbackKind = 'good' | 'bad' | 'reward' | null

type Api = {
  running: boolean
  difficulty: 1 | 2 | 3
  age: AgeGroup
  finish: (stars: Stars) => void
  /** Call after each answer so Zuzu + stage can react. */
  feedback: (ok: boolean) => void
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
  const reactZuzu = useZuzuCompanion((state) => state.react)
  const [phase, setPhase] = useState<'intro' | 'play' | 'end'>('intro')
  const [left, setLeft] = useState(seconds)
  const [paused, setPaused] = useState(false)
  const [stars, setStars] = useState<Stars>(0)
  const [help, setHelp] = useState(() => localStorage.getItem(`kanz.tutorial.${gameId}`) !== '1')
  const [feedback, setFeedback] = useState<FeedbackKind>(null)
  const [stagePulse, setStagePulse] = useState<'none' | 'good' | 'bad'>('none')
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

  useEffect(() => {
    if (phase === 'intro') reactZuzu('wave')
    if (phase === 'play') {
      // End intro speech so gameplay reactions (cheer/sad) are not stuck on Talking.
      stopSpeaking()
      reactZuzu('think')
    }
  }, [phase, reactZuzu])

  const giveFeedback = useCallback((ok: boolean) => {
    if (ok) {
      play('success')
      haptic(10)
      reactZuzu('correct')
      setFeedback('good')
      setStagePulse('good')
    } else {
      play('tap')
      haptic(8)
      reactZuzu('incorrect')
      setFeedback('bad')
      setStagePulse('bad')
    }
    window.setTimeout(() => setStagePulse('none'), 700)
  }, [reactZuzu])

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
        reactZuzu('cheer')
        setFeedback('reward')
      } else {
        reactZuzu('sad')
      }
      if (next === 3) {
        celebrate()
        reactZuzu('jump')
      }
      void completeGame(gameId, next)
    },
    feedback: giveFeedback,
  }), [phase, paused, left, difficulty, child?.ageGroup, gameId, giveFeedback, reactZuzu])

  useEffect(() => {
    if (phase === 'play' && left === 0) api.finish(stars > 0 ? stars : 1)
  }, [left, phase, api, stars])

  return (
    <ScreenShell tabs={false} className="game-shell-screen">
      <header className="hud game-hud">
        <button type="button" className="icon-btn" onClick={() => navigate('/play')}>{t('back')}</button>
        <strong className="game-hud-title">{title}</strong>
        <span className="game-hud-timer" aria-live="polite">{left}s</span>
      </header>
      {phase === 'intro' ? (
        <div className="game-shell-intro game-stage">
          <AmbientFx theme="stars" />
          <BilalTalk text={bilalGameIntro(lang, title, rules)} auto onceKey={`game-intro-${gameId}`} />
          <Button
            className="option-press game-bounce"
            onClick={() => {
              setPhase('play')
              localStorage.setItem(`kanz.tutorial.${gameId}`, '1')
              setHelp(false)
              reactZuzu('point')
            }}
          >
            {t('start_game')}
          </Button>
        </div>
      ) : null}
      {phase === 'play' ? (
        <div
          className={`game-stage${stagePulse !== 'none' ? ` game-stage--${stagePulse}` : ''}`}
          style={{ position: 'relative' }}
        >
          {help ? <div className="hand">👆 {t('tutorial_hand')}</div> : null}
          <div className="game-progress" aria-hidden>
            <span style={{ width: `${Math.max(4, (left / seconds) * 100)}%` }} />
          </div>
          {children(api)}
          <Button variant="ghost" onClick={() => setPaused((value) => !value)}>{paused ? t('resume') : t('pause')}</Button>
          <GameFeedback kind={feedback} onDone={() => setFeedback(null)} />
        </div>
      ) : null}
      {phase === 'end' ? (
        <div className="card end-card end-card--celebrate">
          <div className="end-card-burst" aria-hidden>
            <span>★</span><span>✦</span><span>★</span>
          </div>
          <h2 className="game-bounce">{t('you_got')}</h2>
          <p className="stars stars-pop">{'★'.repeat(stars)}{'☆'.repeat(3 - stars)}</p>
          <p className="end-card-coins">
            <span className="coin-fly" aria-hidden>🪙</span>
            {stars * 5} {t('coins')}
          </p>
          <Button onClick={() => navigate('/play')}>{t('back_play')}</Button>
          <Button
            variant="ghost"
            onClick={() => {
              done.current = false
              setLeft(seconds)
              setStars(0)
              setPhase('play')
              reactZuzu('wave')
            }}
          >
            {t('replay')}
          </Button>
          <GameFeedback kind={feedback} onDone={() => setFeedback(null)} />
        </div>
      ) : null}
    </ScreenShell>
  )
}

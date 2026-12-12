import { useEffect, useState, type CSSProperties } from 'react'
import { GameShell } from '../shell/GameShell'
import { AmbientFx } from '../shell/AmbientFx'
import { SpeechBubble } from '../../design/SpeechBubble'
import { Button } from '../../design/Button'
import { useT } from '../../i18n'
import { useZuzuCompanion } from '../../state/zuzuCompanion'
import type { Stars } from '../../types'

export function KitchenGame() {
  const { t } = useT()
  return (
    <GameShell gameId="kitchen" title={t('game_kitchen')} rules={t('rules_kitchen')} seconds={90}>
      {(api) => <Kitchen running={api.running} onDone={api.finish} onFeedback={api.feedback} />}
    </GameShell>
  )
}

function Kitchen({
  running,
  onDone,
  onFeedback,
}: {
  running: boolean
  onDone: (stars: Stars) => void
  onFeedback: (ok: boolean) => void
}) {
  const { t } = useT()
  const reactZuzu = useZuzuCompanion((state) => state.react)
  const [stage, setStage] = useState(0)
  const [hits, setHits] = useState(0)
  const [angle, setAngle] = useState(0)
  const [marker, setMarker] = useState(10)
  const [flips, setFlips] = useState(0)
  const [flipAnim, setFlipAnim] = useState(false)

  useEffect(() => {
    if (!running || stage !== 3) return
    const id = window.setInterval(() => setMarker((value) => (value > 90 ? 10 : value + 8)), 180)
    return () => window.clearInterval(id)
  }, [running, stage])

  useEffect(() => {
    reactZuzu(stage === 0 ? 'wave' : stage === 3 ? 'think' : 'point')
  }, [stage, reactZuzu])

  const line = [t('knead'), t('roll'), t('place_tawa'), t('flip_roti'), t('ammi_says')][stage] ?? t('ammi_says')
  const doughScale = stage === 1 ? 1 + Math.min(0.35, hits / 1200) : stage >= 2 ? 1.25 : 1
  const doughRotate = stage === 1 ? hits / 40 : 0

  return (
    <div className="stack kitchen-stage">
      <AmbientFx theme="kitchen" />
      <SpeechBubble text={line} portrait="mariyam" mood="happy" />

      <div className="kitchen-scene" aria-hidden>
        {Array.from({ length: 8 }, (_, i) => (
          <span key={i} className="kitchen-flour game-float" style={{ '--i': i } as CSSProperties} />
        ))}

        {stage >= 2 ? (
          <div className="kitchen-tawa">
            <div className="kitchen-tawa-pan" />
            {(stage === 2 || stage === 3) ? (
              <div className="kitchen-steam">
                <span /><span /><span />
              </div>
            ) : null}
          </div>
        ) : null}

        {stage === 1 ? (
          <div className="kitchen-pin game-wiggle" style={{ transform: `translateX(${(hits % 80) - 40}px)` }}>
            <div className="kitchen-pin-body" />
            <div className="kitchen-pin-handle kitchen-pin-handle--l" />
            <div className="kitchen-pin-handle kitchen-pin-handle--r" />
          </div>
        ) : null}

        <div
          className={`kitchen-dough${stage === 0 ? ' pulse' : ''}${flipAnim ? ' kitchen-dough--flip' : ''}${stage >= 2 ? ' kitchen-dough--flat' : ''}`}
          style={{ transform: `scale(${doughScale}) rotate(${doughRotate}deg)` }}
        >
          <svg viewBox="0 0 100 100" className="kitchen-dough-svg">
            <defs>
              <radialGradient id="doughGrad" cx="35%" cy="30%" r="70%">
                <stop offset="0%" stopColor="#ffe0a8" />
                <stop offset="70%" stopColor="#e0a35a" />
                <stop offset="100%" stopColor="#c4843a" />
              </radialGradient>
            </defs>
            <ellipse cx="50" cy="52" rx="38" ry={stage >= 2 ? 28 : 36} fill="url(#doughGrad)" stroke="#163a5f" strokeWidth="3" />
            <ellipse cx="38" cy="40" rx="10" ry="6" fill="rgba(255,255,255,0.35)" />
            {stage === 0 ? (
              <>
                <circle cx="30" cy="55" r="3" fill="rgba(196,132,58,0.45)" className="kitchen-dough-speck" />
                <circle cx="62" cy="48" r="2.5" fill="rgba(196,132,58,0.4)" className="kitchen-dough-speck" />
                <circle cx="48" cy="66" r="2" fill="rgba(196,132,58,0.35)" className="kitchen-dough-speck" />
              </>
            ) : null}
            {stage >= 3 ? (
              <ellipse cx="50" cy="52" rx="30" ry="20" fill="none" stroke="#f5c84c" strokeWidth="2" strokeDasharray="4 3" className="kitchen-dough-sizzle" />
            ) : null}
          </svg>
        </div>
      </div>

      <div className="game-progress" aria-hidden>
        <span style={{ width: `${Math.min(100, (stage / 4) * 100 + (hits % 8) * 3)}%` }} />
      </div>
      {stage === 0 ? (
        <Button
          className="option-press"
          onClick={() => {
            if (!running) return
            const next = hits + 1
            setHits(next)
            if (next >= 8) {
              onFeedback(true)
              setStage(1)
            }
          }}
        >
          {t('knead')} {hits}/8
        </Button>
      ) : null}
      {stage === 1 ? (
        <div
          className="play-area kitchen-roll-area"
          onPointerDown={(event) => setAngle(event.clientX)}
          onPointerMove={(event) => {
            if (!running || event.buttons === 0) return
            const delta = Math.abs(event.clientX - angle)
            setAngle(event.clientX)
            setHits((value) => {
              const next = value + delta
              if (next > 400) {
                onFeedback(true)
                setStage(2)
              }
              return next
            })
          }}
        >
          <p className="game-bounce kitchen-roll-hint">🍞 {Math.min(100, Math.round(hits / 4))}%</p>
        </div>
      ) : null}
      {stage === 2 ? (
        <Button
          className="option-press"
          onClick={() => {
            if (!running) return
            onFeedback(true)
            setStage(3)
          }}
        >
          {t('place_tawa')}
        </Button>
      ) : null}
      {stage === 3 ? (
        <div className="stack">
          <div className="bar"><span style={{ width: `${marker}%`, background: marker > 40 && marker < 70 ? '#2FBF71' : '#E0567A' }} /></div>
          <Button
            className="option-press"
            onClick={() => {
              if (!running) return
              if (marker > 40 && marker < 70) {
                onFeedback(true)
                setFlipAnim(true)
                window.setTimeout(() => setFlipAnim(false), 500)
                const next = flips + 1
                setFlips(next)
                if (next >= 3) onDone(3)
              } else {
                onFeedback(false)
              }
            }}
          >
            {t('flip_roti')} {flips}/3
          </Button>
        </div>
      ) : null}
    </div>
  )
}

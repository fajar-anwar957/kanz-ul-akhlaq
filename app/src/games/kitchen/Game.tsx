import { useEffect, useState } from 'react'
import { GameShell } from '../shell/GameShell'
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

  useEffect(() => {
    if (!running || stage !== 3) return
    const id = window.setInterval(() => setMarker((value) => (value > 90 ? 10 : value + 8)), 180)
    return () => window.clearInterval(id)
  }, [running, stage])

  useEffect(() => {
    reactZuzu(stage === 0 ? 'wave' : stage === 3 ? 'think' : 'point')
  }, [stage, reactZuzu])

  const line = [t('knead'), t('roll'), t('place_tawa'), t('flip_roti'), t('ammi_says')][stage] ?? t('ammi_says')

  return (
    <div className="stack">
      <SpeechBubble text={line} portrait="mariyam" mood="happy" />
      <div
        className={`kitchen-dough${stage === 0 ? ' pulse' : ''} game-bounce`}
        style={{ transform: stage === 1 ? `scale(${1 + Math.min(0.35, hits / 1200)}) rotate(${hits / 40}deg)` : undefined }}
        aria-hidden
      />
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
          className="play-area"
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
          <p className="game-bounce">🍞 {Math.min(100, Math.round(hits / 4))}%</p>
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

import { useEffect, useState } from 'react'
import { GameShell } from '../shell/GameShell'
import { SpeechBubble } from '../../design/SpeechBubble'
import { Button } from '../../design/Button'
import { useT } from '../../i18n'
import type { Stars } from '../../types'

export function KitchenGame() {
  const { t } = useT()
  return (
    <GameShell gameId="kitchen" title={t('game_kitchen')} rules={t('rules_kitchen')} seconds={90}>
      {(api) => <Kitchen running={api.running} onDone={api.finish} />}
    </GameShell>
  )
}

function Kitchen({ running, onDone }: { running: boolean; onDone: (stars: Stars) => void }) {
  const { t } = useT()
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

  const line = [t('knead'), t('roll'), t('place_tawa'), t('flip_roti'), t('ammi_says')][stage] ?? t('ammi_says')

  return (
    <div className="stack">
      <SpeechBubble text={line} portrait="mariyam" mood="happy" />
      <div className={`kitchen-dough${stage === 0 ? ' pulse' : ''} game-bounce`} aria-hidden />
      <div className="game-progress" aria-hidden>
        <span style={{ width: `${Math.min(100, (stage / 4) * 100 + (hits % 8) * 3)}%` }} />
      </div>
      {stage === 0 ? (
        <Button onClick={() => {
          if (!running) return
          const next = hits + 1
          setHits(next)
          if (next >= 8) setStage(1)
        }}>{t('knead')} {hits}/8</Button>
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
              if (next > 400) setStage(2)
              return next
            })
          }}
        >
          <p className="game-bounce">🍞 {Math.min(100, Math.round(hits / 4))}%</p>
        </div>
      ) : null}
      {stage === 2 ? <Button onClick={() => running && setStage(3)}>{t('place_tawa')}</Button> : null}
      {stage === 3 ? (
        <div className="stack">
          <div className="bar"><span style={{ width: `${marker}%`, background: marker > 40 && marker < 70 ? '#2FBF71' : '#E0567A' }} /></div>
          <Button onClick={() => {
            if (!running) return
            if (marker > 40 && marker < 70) {
              const next = flips + 1
              setFlips(next)
              if (next >= 3) onDone(3)
            }
          }}>{t('flip_roti')} {flips}/3</Button>
        </div>
      ) : null}
    </div>
  )
}

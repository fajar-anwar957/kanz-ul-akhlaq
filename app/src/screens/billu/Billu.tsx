import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { TopBar } from '../../design/TopBar'
import { SpeechBubble } from '../../design/SpeechBubble'
import { Button } from '../../design/Button'
import { MascotStage } from '../../three/MascotStage'
import { useT } from '../../i18n'
import { useProfile } from '../../state/profile'
import { useBillu } from '../../state/billu'
import { useRewards } from '../../state/rewards'
import { useWorld } from '../../state/world'
import { useMood } from '../../state/mood'
import { care, coachLine, missedMissions } from '../../logic/engine'

const STAGES = ['kitten', 'playful_cat', 'wise_cat']
// One shared default, so the store selector does not return a new object every render.
const NO_FOOD = { milk: 0, fish: 0, grass: 0 }

export function BilluScreen() {
  const { t } = useT()
  const navigate = useNavigate()
  const activeId = useProfile((state) => state.activeId)
  const child = useProfile((state) => state.children.find((item) => item.id === state.activeId))
  const needs = useBillu((state) => state.byChild[activeId])
  const bag = useRewards((state) => state.byChild[activeId])
  const savedFood = useWorld((state) => state.byChild[activeId]?.food)
  const food = savedFood ?? NO_FOOD
  const [mode, setMode] = useState<'none' | 'feed' | 'play' | 'bath' | 'sleep'>('none')
  const [taps, setTaps] = useState(0)
  const [left, setLeft] = useState(20)
  const [bubbles, setBubbles] = useState<{ id: number; x: number; y: number }[]>([])
  const [stagePop, setStagePop] = useState(false)
  const stage = bag?.billuStage ?? 0
  const points = (bag?.missionPoints ?? 0) + (bag?.carePoints ?? 0)

  useEffect(() => { useBillu.getState().tick(activeId) }, [activeId])
  useEffect(() => {
    if (mode !== 'play') return
    setLeft(20)
    const id = window.setInterval(() => setLeft((value) => (value <= 1 ? 0 : value - 1)), 1000)
    return () => window.clearInterval(id)
  }, [mode])
  useEffect(() => {
    if (mode === 'play' && left === 0 && taps > 0) {
      const before = bag?.billuStage ?? 0
      care('play')
      if ((useRewards.getState().byChild[activeId]?.billuStage ?? 0) > before) setStagePop(true)
      setMode('none')
    }
  }, [left, mode, taps, activeId, bag?.billuStage])

  if (!child) return null
  const current = needs ?? { hunger: 80, fun: 80, clean: 80, sleep: 80, updatedAt: Date.now() }
  const sad = missedMissions(activeId)

  function finishCare(kind: 'feed' | 'bath' | 'sleep', foodKey?: string) {
    const before = bag?.billuStage ?? 0
    const ok = care(kind, foodKey)
    if (!ok) return
    if ((useRewards.getState().byChild[activeId]?.billuStage ?? 0) > before) setStagePop(true)
    setMode(kind === 'sleep' ? 'sleep' : 'none')
  }

  return (
    <ScreenShell>
      <div className="billu-layout">
        <TopBar />
        <div className="billu-stage">
          <div style={{ position: 'relative', filter: mode === 'sleep' ? 'brightness(0.45)' : undefined }}>
            <MascotStage hero={child.hero} mood={sad ? 'sad' : 'talk'} billuMood={mode === 'sleep' ? 'sleep' : useMood.getState().billu} showBillu size="lg" billuStage={stage} />
            {mode === 'sleep' ? <div className="pet-bubble">Zzz</div> : null}
          </div>
          <SpeechBubble text={sad ? coachLine('streak_lost') : t('billu_line')} />
          {mode === 'play' ? (
            <div className="play-area" onClick={() => setTaps((value) => value + 1)}>
              <div className="hud"><span>{left}s</span><span>{taps}</span></div>
              <div className="hand" style={{ left: `${20 + (taps * 17) % 60}%`, top: `${30 + (taps * 13) % 40}%` }}>🧶</div>
              <p>{t('play_hint')}</p>
            </div>
          ) : null}
          {mode === 'bath' ? (
            <div
              className="play-area"
              onPointerMove={(event) => {
                const rect = event.currentTarget.getBoundingClientRect()
                setBubbles((list) => [...list.slice(-12), { id: Date.now(), x: event.clientX - rect.left, y: event.clientY - rect.top }])
              }}
            >
              {bubbles.map((bubble) => <span key={bubble.id} style={{ position: 'absolute', left: bubble.x, top: bubble.y }}>🫧</span>)}
              <Button onClick={() => finishCare('bath')}>{t('bath_hint')}</Button>
            </div>
          ) : null}
        </div>
        <div className="billu-panel">
          {(['hunger', 'fun', 'clean', 'sleep'] as const).map((key) => (
            <div className="need" key={key}>
              <span>{t(key === 'sleep' ? 'sleep_need' : key)}</span>
              <div className="bar"><span style={{ width: `${current[key]}%` }} /></div>
            </div>
          ))}
          <p>{t(STAGES[stage] ?? 'kitten')} · {t('growth')} {Math.min(100, points * 4)}%</p>
          <div className="grid-2">
            <Button onClick={() => setMode('feed')}>{t('feed')}</Button>
            <Button onClick={() => { setTaps(0); setMode('play') }}>{t('play_ball')}</Button>
            <Button onClick={() => setMode('bath')}>{t('bath')}</Button>
            <Button onClick={() => finishCare('sleep')}>{t('sleep_action')}</Button>
          </div>
          {mode === 'feed' ? (
            <div className="stack">
              {(['milk', 'fish', 'grass'] as const).map((key) => (
                <Button key={key} variant="ghost" onClick={() => finishCare('feed', key)}>{t(`food_${key}`)} ({food[key] ?? 0})</Button>
              ))}
              {(food.milk ?? 0) + (food.fish ?? 0) + (food.grass ?? 0) === 0 ? <p>{t('no_food')}</p> : null}
            </div>
          ) : null}
          <div className="grid-2">
            <Button variant="ghost" onClick={() => navigate('/room')}>{t('room')}</Button>
            <Button variant="ghost" onClick={() => navigate('/garden')}>{t('garden_tab')}</Button>
          </div>
        </div>
      </div>
      {stagePop ? <div className="masha"><h2>{t('stage_up')}</h2><Button onClick={() => setStagePop(false)}>{t('continue')}</Button></div> : null}
    </ScreenShell>
  )
}

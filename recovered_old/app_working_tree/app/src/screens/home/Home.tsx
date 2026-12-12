import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { TopBar } from '../../design/TopBar'
import { BilalTalk } from '../../design/BilalTalk'
import { Button } from '../../design/Button'
import { Card } from '../../design/Card'
import { MascotStage } from '../../three/MascotStage'
import type { MascotGesture } from '../../three/Mascot3D'
import { useT } from '../../i18n'
import { useProfile } from '../../state/profile'
import { useDay } from '../../state/day'
import { useWorld } from '../../state/world'
import { useRewards } from '../../state/rewards'
import { useMood } from '../../state/mood'
import { useSession } from '../../state/session'
import { timeBand, todayKey, weekDates } from '../../lib/date'
import { ensureToday, missedMissions } from '../../logic/engine'
import { celebrate } from '../../fx'
import { startMusic, stopMusic, play } from '../../sound'
import { useSettings } from '../../state/settings'
import { bilalPoke, bilalStall, bilalWelcome, type BilalStall } from '../../data/bilalTour'
import { playCute } from '../../fxCute'
import { haptic } from '../../haptics'

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

export function Home() {
  const { t, lang } = useT()
  const navigate = useNavigate()
  const child = useProfile((state) => state.children.find((item) => item.id === state.activeId))
  const activeId = useProfile((state) => state.activeId)
  const plan = useDay((state) => state.byChild[activeId]?.[todayKey()])
  const allDays = useDay((state) => state.byChild[activeId] ?? {})
  const world = useWorld((state) => state.byChild[activeId])
  const bag = useRewards((state) => state.byChild[activeId])
  const mood = useMood((state) => state.hero)
  const setHeroMood = useMood((state) => state.setHero)
  const masha = useSession((state) => state.masha)
  const [ready, setReady] = useState(false)
  const musicOn = useSettings((state) => state.music)
  const band = timeBand()
  const created = child?.created.slice(0, 10) ?? todayKey()

  const welcome = useMemo(
    () => bilalWelcome(lang, child?.name ?? '', `${todayKey()}:${activeId}:hi`),
    [lang, child?.name, activeId],
  )
  const [line, setLine] = useState(welcome)
  const [gesture, setGesture] = useState<MascotGesture>('wave')
  const [pokeCount, setPokeCount] = useState(0)

  useEffect(() => {
    setLine(welcome)
    setGesture('wave')
    setHeroMood('happy')
    const id = window.setTimeout(() => setGesture('none'), 2200)
    return () => window.clearTimeout(id)
  }, [welcome, setHeroMood])

  useEffect(() => {
    let cancel = false
    void ensureToday().finally(() => { if (!cancel) setReady(true) })
    if (missedMissions(activeId)) useMood.getState().setHero('sad')
    return () => { cancel = true }
  }, [activeId])

  useEffect(() => {
    if (masha) celebrate()
  }, [masha])

  useEffect(() => {
    if (musicOn) startMusic()
    else stopMusic()
    return () => stopMusic()
  }, [musicOn])

  const onSpeaking = useCallback((speaking: boolean) => {
    if (speaking) {
      setGesture('talk')
      setHeroMood('talk')
    } else {
      setGesture('none')
      setHeroMood(missedMissions(activeId) ? 'sad' : 'idle')
    }
  }, [activeId, setHeroMood])

  const tourStall = useCallback((stall: BilalStall, to: string) => {
    play('tap')
    haptic(8)
    const speech = bilalStall(stall, lang, `${todayKey()}:${stall}:${pokeCount}`)
    setLine(speech)
    setGesture('cheer')
    setHeroMood('cheer')
    window.setTimeout(() => navigate(to), 1600)
  }, [lang, navigate, pokeCount, setHeroMood])

  const pokeBilal = useCallback(() => {
    const next = pokeCount + 1
    setPokeCount(next)
    haptic(12)
    const kinds = ['slap', 'giggle', 'boing', 'yay'] as const
    const kind = kinds[next % kinds.length]
    playCute(kind)
    play('tap')
    setGesture(kind === 'slap' ? 'slap' : kind === 'yay' ? 'cheer' : 'wave')
    setHeroMood(kind === 'yay' ? 'cheer' : 'happy')
    setLine(bilalPoke(lang, `${todayKey()}:poke:${next}`))
    window.setTimeout(() => setGesture('none'), 900)
  }, [lang, pokeCount, setHeroMood])

  if (!child) return null
  const week = weekDates(todayKey())
  const missionDone = plan ? plan.missions.filter((item) => plan.done.includes(item.id)).length : 0
  const cards = [
    { key: 'missions' as const, to: '/missions', progress: plan ? `${missionDone}/3` : '0/3' },
    { key: 'story' as const, to: '/story', progress: plan?.storyDone ? '1/1' : '0/1' },
    { key: 'game' as const, to: '/play', progress: plan?.games.length ? String(plan.games.length) : '0' },
    { key: 'prayers' as const, to: '/prayers', progress: plan ? `${plan.prayers.length}/5` : '0/5' },
  ]

  return (
    <ScreenShell className={`bg-${band}`}>
      <div className="home-layout">
        <TopBar />
        <div className="week">
          {week.map((date, index) => {
            const record = allDays[date]
            const isToday = date === todayKey()
            const past = date < todayKey() && date >= created
            const tick = record && record.done.length > 0
            const cls = `day${isToday ? ' today' : ''}${tick ? ' tick' : ''}${past && record && !tick ? ' miss' : ''}`
            return <div key={date} className={cls}>{t(DAYS[index])}<div>{tick ? '✓' : past && !tick && record ? '·' : ''}</div></div>
          })}
        </div>
        <div className="home-hero">
          <div className="bilal-stage-wrap">
            <MascotStage
              hero={child.hero === 'mariyam' ? 'mariyam' : 'yusuf'}
              mood={mood}
              size="md"
              kurta={world?.kurta}
              capColor={world?.capColor}
              capOn={false}
              gesture={gesture}
              onMascotTap={pokeBilal}
            />
            <p className="bilal-tap-hint">Tap Bilal</p>
          </div>
          <BilalTalk text={line} auto onSpeakingChange={onSpeaking} />
        </div>
        <div className="home-panel">
          <h2>{t('today_plan')}</h2>
          <p className="tiny bilal-market-label">Bilal&apos;s marketplace</p>
          {!ready || !plan ? <div className="skeleton" /> : (
            <div className="plan-row">
              {cards.map((card) => (
                <Card
                  key={card.key}
                  className="plan-card"
                  onClick={() => tourStall(card.key === 'game' ? 'game' : card.key, card.to)}
                  onMouseEnter={() => {
                    setLine(bilalStall(card.key === 'game' ? 'game' : card.key, lang, `hover:${card.key}`))
                    setGesture('talk')
                  }}
                >
                  <strong>{t(card.key)}</strong>
                  <p>{card.progress}</p>
                </Card>
              ))}
            </div>
          )}
          <div className="card">
            <strong>{t('family_goal')}</strong>
            <div className="progress"><span style={{ width: `${Math.min(100, ((bag?.missionPoints ?? 0) / 20) * 100)}%` }} /></div>
            <p className="tiny">{t('weekly_gift')}: {t('gift_name')} ({(bag?.streak ?? 0) % 7}/7)</p>
          </div>
        </div>
        <div className="dock">
          <Button onClick={() => tourStall('start', '/missions?flow=1')}>{t('start_my_day')}</Button>
          {band === 'night' || (plan?.prayers.includes('isha')) ? (
            <Button variant="ghost" onClick={() => navigate('/night')}>{t('good_night')}</Button>
          ) : null}
        </div>
      </div>
      {masha ? (
        <div className="masha">
          <h1 className="layered">{t('mashaallah')}</h1>
          <Button onClick={() => useSession.getState().setMasha(false)}>{t('continue')}</Button>
        </div>
      ) : null}
    </ScreenShell>
  )
}

import { useEffect, useMemo, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { WorldHUD } from '../../design/WorldHUD'
import { WorldZoom } from '../../design/WorldZoom'
import { Button } from '../../design/Button'
import type { MascotGesture } from '../../three/Mascot3D'
import { ZuzuStage } from '../../three/ZuzuStage'
import { NeighbourhoodScene, WorldErrorBoundary, type NeighbourhoodPin } from '../../three/world/NeighbourhoodScene'
import { useProfile } from '../../state/profile'
import { useDay } from '../../state/day'
import { useSession } from '../../state/session'
import { useRewards } from '../../state/rewards'
import { useMood } from '../../state/mood'
import { useZuzuCompanion } from '../../state/zuzuCompanion'
import { todayKey } from '../../lib/date'
import { completeLibraryStory, ensureToday } from '../../logic/engine'
import { celebrate } from '../../fx'
import { startMusic, stopMusic, play } from '../../sound'
import { useSettings } from '../../state/settings'
import { haptic } from '../../haptics'
import { playCute } from '../../fxCute'
import { MAP_PLACES, type MapPlace } from '../../data/mapPlaces'
import { DAILY_REWARD } from '../../lib/dailyReward'
import { useT } from '../../i18n'
import { openZuzuChat } from '../../lib/openZuzuChat'

export function Home() {
  const { t, lang } = useT()
  const navigate = useNavigate()
  const child = useProfile((state) => state.children.find((item) => item.id === state.activeId))
  const activeId = useProfile((state) => state.activeId)
  const plan = useDay((state) => state.byChild[activeId]?.[todayKey()])
  const rawBag = useRewards((state) => state.byChild[activeId])
  const lastDaily = rawBag?.lastDaily ?? ''
  const claimDaily = useRewards((state) => state.claimDaily)
  const masha = useSession((state) => state.masha)
  const musicOn = useSettings((state) => state.music)
  const setHeroMood = useMood((state) => state.setHero)
  const mood = useMood((state) => state.hero)
  const zuzuGesture = useZuzuCompanion((state) => state.gesture)
  const zuzuMood = useZuzuCompanion((state) => state.mood)
  const zuzuSpeaking = useZuzuCompanion((state) => state.speaking)
  const reactZuzu = useZuzuCompanion((state) => state.react)
  type HubPlace = MapPlace & { locked: boolean; title: string }
  const [selected, setSelected] = useState<HubPlace | null>(null)
  const [gesture, setGesture] = useState<MascotGesture>('none')
  const [dailyOpen, setDailyOpen] = useState(false)
  const [greeting, setGreeting] = useState(true)
  const [booted, setBooted] = useState(false)
  const [entering, setEntering] = useState(false)
  const [castFailed, setCastFailed] = useState(false)

  const missionsDone = plan?.done.length ?? 0
  const hour = new Date().getHours()
  const hello = hour < 12 ? 'Good Morning!' : hour < 17 ? 'Good Afternoon!' : 'Good Evening!'
  const heroIsGirl = child?.hero === 'mariyam' || child?.hero === 'shamma'

  useEffect(() => {
    void ensureToday()
    setHeroMood('happy')
  }, [activeId, setHeroMood])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const done = params.get('storyDone')
    if (!done) return
    void completeLibraryStory(done).finally(() => {
      const url = new URL(window.location.href)
      url.searchParams.delete('storyDone')
      const next = `${url.pathname}${url.search}${url.hash}`
      window.history.replaceState({}, '', next)
    })
  }, [activeId])

  useEffect(() => {
    if (masha) celebrate()
  }, [masha])

  useEffect(() => {
    if (musicOn) startMusic()
    else stopMusic()
    return () => stopMusic()
  }, [musicOn])

  useEffect(() => {
    if (!booted || !child) return
    const id = window.setTimeout(() => {
      reactZuzu('wave')
    }, 500)
    return () => window.clearTimeout(id)
  }, [booted, child, reactZuzu])

  useEffect(() => {
    if (!activeId) return
    if (lastDaily !== todayKey()) {
      const tmr = window.setTimeout(() => setDailyOpen(true), 900)
      return () => window.clearTimeout(tmr)
    }
  }, [activeId, lastDaily])

  const places = useMemo(
    () => MAP_PLACES.filter((place) => place.id !== 'yard').map((place) => ({
      ...place,
      locked: place.unlockAt > missionsDone,
      title: lang === 'ur' ? place.labelUr : lang === 'roman' ? place.labelRoman : place.label,
    })),
    [missionsDone, lang],
  )

  const pins: NeighbourhoodPin[] = useMemo(
    () => places.map((place) => ({
      id: place.id,
      title: place.title,
      color: place.color,
      emoji: place.emoji,
      locked: place.locked,
    })),
    [places],
  )

  if (!child) {
    return <Navigate to="/onboarding" replace />
  }

  function tapPlace(place: (typeof places)[number]) {
    play('tap')
    haptic(10)
    setSelected(place)
    setGesture('cheer')
    setHeroMood('cheer')
    reactZuzu('point')
    window.setTimeout(() => setGesture('none'), 900)
  }

  function enterSelected() {
    if (!selected || selected.locked || entering) return
    const route = selected.route
    play('success')
    haptic(12)
    reactZuzu('wave')
    setEntering(true)
    // Navigate quickly; do not leave a stuck white shade if the timer is cleared.
    window.setTimeout(() => {
      setEntering(false)
      navigate(route)
    }, 180)
  }

  function pokeHero() {
    playCute('yay')
    play('tap')
    haptic(12)
    setGesture('wave')
    setHeroMood('happy')
    reactZuzu('cheer')
    useRewards.getState().addCoins(activeId, 2)
    window.setTimeout(() => setGesture('none'), 1000)
  }

  function takeDaily() {
    if (claimDaily(activeId, todayKey())) {
      celebrate()
      play('success')
      reactZuzu('jump')
      window.setTimeout(() => reactZuzu('cheer'), 900)
    }
    setDailyOpen(false)
  }

  const buddyGesture = zuzuSpeaking ? 'talk' : (selected ? 'point' : zuzuGesture)
  const buddyMood = zuzuSpeaking ? 'talk' : zuzuMood
  const buddyCaption = zuzuSpeaking
    ? (lang === 'ur' ? 'زوزو بات کر رہی ہے…' : 'Zuzu is talking…')
    : selected
      ? (lang === 'ur' ? `چلو ${selected.title} دیکھیں!` : `Let's check the ${selected.label}!`)
      : (lang === 'ur' ? `السلام علیکم ${child.name}! چلو گھومیں!` : `Assalamu alaikum ${child.name}! Let's explore!`)

  // Steer Zuzu toward the chosen neighbourhood pin so pointing feels intentional.
  const zuzuDock =
    selected?.id === 'park' || selected?.id === 'mosque' || selected?.id === 'city' || selected?.id === 'stories' ? 'left'
      : selected?.id === 'school' || selected?.id === 'kitchen' || selected?.id === 'yard' ? 'right'
        : selected?.id === 'home' ? 'mid' : 'home'

  return (
    <ScreenShell className="hub-shell" tabs>
      <div className="hub">
        <div className="hub-top">
          <WorldHUD />
        </div>

        <div className="hub-map" aria-label="Neighbourhood world">
          <WorldErrorBoundary
            fallback={<img className="hub-art" src="/world_hub.jpg" alt="Yusuf's bright Islamic city" draggable={false} />}
          >
            {!booted ? (
              <div className="hub-boot" role="status">
                <span className="hub-sun" aria-hidden>☀️</span>
                <p>Painting the neighbourhood…</p>
              </div>
            ) : null}
            <NeighbourhoodScene
              places={pins}
              selectedId={selected?.id ?? null}
              heroId={child?.hero === 'bilal' ? 'bilal' : child?.hero === 'shamma' ? 'shamma' : heroIsGirl ? 'mariyam' : 'yusuf'}
              paused={dailyOpen}
              cheering={gesture !== 'none'}
              onSelect={(id) => {
                const place = places.find((item) => item.id === id)
                if (place) tapPlace(place)
              }}
              onPoke={pokeHero}
              onReady={() => setBooted(true)}
              onCastError={() => setCastFailed(true)}
            />
          </WorldErrorBoundary>
          <WorldZoom />

          {castFailed ? (
            <div className="hub-hero" onClick={pokeHero} role="button" tabIndex={0} onKeyDown={(event) => event.key === 'Enter' && pokeHero()}>
              <ZuzuStage
                size="sm"
                transparent
                mood={zuzuSpeaking ? 'talk' : mood}
                gesture={zuzuSpeaking ? 'talk' : gesture === 'wave' || gesture === 'cheer' ? gesture : zuzuGesture}
                onTap={pokeHero}
              />
            </div>
          ) : null}

          {greeting ? (
            <button type="button" className="hub-greeting" onClick={() => setGreeting(false)}>
              <span className="hub-sun">☀️</span>
              <span>{hello}</span>
            </button>
          ) : null}

          <button type="button" className="hub-poke" onClick={pokeHero}>
            Tap friends
          </button>

          <div
            className={`hub-buddy hub-buddy--free hub-buddy--${zuzuDock}${zuzuSpeaking ? ' is-talking' : ''}${selected ? ' is-pointing' : ''}`}
            aria-label="Zuzu"
          >
            <button
              type="button"
              className="hub-buddy-zuzu"
              onClick={() => openZuzuChat(selected ? 'point' : 'wave')}
            >
              <ZuzuStage
                size="lg"
                transparent
                crisp
                mood={buddyMood}
                gesture={buddyGesture}
                onTap={() => openZuzuChat(selected ? 'point' : 'wave')}
              />
            </button>
            <button type="button" className="hub-buddy-bubble" onClick={() => openZuzuChat(selected ? 'point' : 'wave')}>
              <strong>Zuzu</strong>
              <span>{buddyCaption}</span>
            </button>
          </div>

          <div className={`hub-enter-shade${entering ? ' on' : ''}`} />
        </div>

        {selected ? (
          <div className="hub-card" role="dialog">
            <button type="button" className="hub-card-x" onClick={() => setSelected(null)} aria-label="Close">×</button>
            <div className="hub-card-art" style={{ borderColor: selected.color }}>
              <img src={`/scenes/${selected.scene}.svg`} alt="" />
            </div>
            <h3 style={{ color: selected.color }}>{selected.title}</h3>
            <p>{selected.description}</p>
            <div className="hub-card-npcs">
              {selected.npcs.map((name) => <span key={name}>{name}</span>)}
            </div>
            <Button disabled={selected.locked || entering} onClick={enterSelected}>
              {selected.locked ? t('locked') : `Enter ${selected.label}`}
            </Button>
          </div>
        ) : null}

        {dailyOpen ? (
          <div className="hub-daily-layer">
            <div className="hub-daily-backdrop" />
            <div className="hub-daily" role="dialog" aria-labelledby="daily-reward-title">
              <div className="hub-daily-gift" aria-hidden>🎁</div>
              <h2 id="daily-reward-title">Daily Reward</h2>
              <p>Welcome back! Claim today&apos;s gift.</p>
              <ul className="hub-daily-loot">
                <li><span aria-hidden>🪙</span><strong>+{DAILY_REWARD.coins}</strong><small>Coins</small></li>
                <li><span aria-hidden>💎</span><strong>+{DAILY_REWARD.gems}</strong><small>Gems</small></li>
                <li><span aria-hidden>❤️</span><strong>+{DAILY_REWARD.hearts}</strong><small>Hearts</small></li>
                <li><span aria-hidden>⭐</span><strong>+{DAILY_REWARD.xp}</strong><small>XP</small></li>
              </ul>
              <Button onClick={takeDaily}>Claim</Button>
            </div>
          </div>
        ) : null}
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

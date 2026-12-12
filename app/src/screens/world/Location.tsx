import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ScreenShell } from '../../design/ScreenShell'
import { WorldHUD } from '../../design/WorldHUD'
import { Button } from '../../design/Button'
import { PlaceStage } from '../../three/world/PlaceExplore'
import { ZuzuStage } from '../../three/ZuzuStage'
import { placeById } from '../../data/mapPlaces'
import { useProfile } from '../../state/profile'
import { emptyBag, useRewards } from '../../state/rewards'
import { useMood } from '../../state/mood'
import { useZuzuCompanion } from '../../state/zuzuCompanion'
import { speakCute } from '../../speech'
import { play } from '../../sound'
import { haptic } from '../../haptics'
import { openZuzuChat } from '../../lib/openZuzuChat'
import { celebrate } from '../../fx'
import { useT } from '../../i18n'

export function LocationScreen() {
  const { placeId = '' } = useParams()
  const place = placeById(placeId)
  const navigate = useNavigate()
  const { lang } = useT()
  const child = useProfile((state) => state.children.find((item) => item.id === state.activeId))
  const activeId = useProfile((state) => state.activeId)
  const markVisited = useRewards((state) => state.markVisited)
  const addCoins = useRewards((state) => state.addCoins)
  const rawBag = useRewards((state) => state.byChild[activeId])
  const bag = useMemo(() => ({ ...emptyBag(), ...rawBag }), [rawBag])
  const setHeroMood = useMood((state) => state.setHero)
  const reactZuzu = useZuzuCompanion((state) => state.react)
  const zuzuSpeaking = useZuzuCompanion((state) => state.speaking)
  const zuzuGesture = useZuzuCompanion((state) => state.gesture)
  const zuzuMood = useZuzuCompanion((state) => state.mood)
  const [cheering, setCheering] = useState(true)
  const [found, setFound] = useState<string[]>([])
  const [line, setLine] = useState('')
  const [burst, setBurst] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const lastSpoken = useRef('')

  useEffect(() => {
    if (!place || !activeId) return
    markVisited(activeId, place.id)
    setHeroMood('happy')
    setCheering(true)
    reactZuzu('wave')
    setLine(`Assalamu alaikum! Welcome to the ${place.label}.`)
    const id = window.setTimeout(() => setCheering(false), 1800)
    return () => window.clearTimeout(id)
  }, [place, activeId, markVisited, setHeroMood, reactZuzu])

  useEffect(() => {
    if (!line || lastSpoken.current === line) return
    lastSpoken.current = line
    const timer = window.setTimeout(() => {
      speakCute(line, { lang })
    }, 320)
    return () => window.clearTimeout(timer)
  }, [line, lang])

  const doneAll = useMemo(
    () => place ? place.spots.every((spot) => found.includes(spot.id)) : false,
    [place, found],
  )

  useEffect(() => {
    if (doneAll && burst === 0) {
      setBurst(1)
      celebrate()
      addCoins(activeId, 25)
      setLine('MashaAllah! You explored every corner.')
      setCheering(true)
      reactZuzu('cheer')
      window.setTimeout(() => setCheering(false), 1600)
    }
  }, [doneAll, burst, activeId, addCoins, reactZuzu])

  if (!child || !place) {
    return (
      <ScreenShell>
        <WorldHUD />
        <div className="loc-missing">
          <h2>Place not found</h2>
          <Button onClick={() => navigate('/')}>Back to map</Button>
        </div>
      </ScreenShell>
    )
  }

  function tapSpot(id: string, label: string, reward: number) {
    if (found.includes(id)) {
      setLine('You already checked that spot!')
      reactZuzu('think')
      return
    }
    play('success')
    haptic(10)
    setFound((list) => [...list, id])
    addCoins(activeId, reward)
    setLine(`${label} · +${reward} coins`)
    setCheering(true)
    setHeroMood('cheer')
    reactZuzu('surprised')
    window.setTimeout(() => setCheering(false), 900)
  }

  function backToMap() {
    if (leaving) return
    play('tap')
    setLeaving(true)
    window.setTimeout(() => navigate('/'), 260)
  }

  return (
    <ScreenShell className="loc-shell">
      <motion.div
        className={`loc${leaving ? ' loc-leaving' : ''}`}
        initial={false}
        animate={{ opacity: leaving ? 0 : 1 }}
        transition={{ duration: leaving ? 0.26 : 0.2 }}
      >
        <div className="loc-top">
          <WorldHUD />
        </div>

        <div className="loc-stage">
          <PlaceStage
            placeId={place.id}
            label={place.label}
            scene={place.scene}
            spots={place.spots}
            found={found}
            cheering={cheering}
            onSpot={tapSpot}
          />

          <button type="button" className="loc-back" onClick={backToMap}>← Map</button>
          <div className="loc-title-chip" style={{ background: place.color }}>
            <span>{place.emoji}</span> {place.label}
          </div>
          <motion.div
            key={place.id}
            className="loc-banner"
            role="status"
            initial={{ opacity: 0, y: 16, x: '-50%', scale: 0.94 }}
            animate={{ opacity: [0, 1, 1, 0], y: [16, 0, 0, -12], x: '-50%', scale: [0.94, 1, 1, 1] }}
            transition={{ duration: 2.4, times: [0, 0.16, 0.68, 1] }}
          >
            <span aria-hidden>{place.emoji}</span>
            <strong>{place.label}</strong>
          </motion.div>

          <div className={`loc-bubble${zuzuSpeaking ? ' is-talking' : ''}`} aria-label="Zuzu">
            <div className="loc-bubble-zuzu">
              <ZuzuStage
                size="md"
                transparent
                crisp
                mood={zuzuSpeaking ? 'talk' : cheering ? 'cheer' : zuzuMood}
                gesture={zuzuSpeaking ? 'talk' : cheering ? 'wave' : zuzuGesture}
                onTap={() => openZuzuChat('wave')}
              />
            </div>
            <p>
              <strong>Zuzu</strong>
              <span>{line}</span>
            </p>
          </div>

          <div className="loc-spots">
            {place.spots.map((spot) => (
              <button
                key={spot.id}
                type="button"
                className={`loc-spot${found.includes(spot.id) ? ' done' : ''}`}
                onClick={() => tapSpot(spot.id, spot.label, spot.reward)}
              >
                {found.includes(spot.id) ? '✓' : '✨'} {spot.label}
              </button>
            ))}
          </div>
        </div>

        <div className="loc-panel">
          <h2>What can we do?</h2>
          <p className="loc-desc">{place.description}</p>
          <div className="loc-npc-row">
            {place.npcs.map((npc) => (
              <span key={npc} className="loc-npc">{npc}</span>
            ))}
          </div>
          <div className="loc-acts">
            {place.activities.map((act) => (
              <button
                key={act.id}
                type="button"
                className="loc-act"
                onClick={() => { play('tap'); haptic(8); navigate(act.to) }}
              >
                <span className="loc-act-icon">{act.icon}</span>
                <strong>{act.title}</strong>
                <small>{act.blurb}</small>
              </button>
            ))}
          </div>
          <div className="loc-footer">
            <p>Visited places: {bag.visitedPlaces.length}/8 · Coins {bag.coins}</p>
            <Button variant="ghost" onClick={backToMap}>Back to neighbourhood</Button>
          </div>
        </div>
      </motion.div>
    </ScreenShell>
  )
}

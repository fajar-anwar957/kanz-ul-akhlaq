import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { Button } from '../../design/Button'
import { OptionButton } from '../../design/OptionButton'
import { ZuzuSubtitles } from '../../design/ZuzuSubtitles'
import { ZuzuStage } from '../../three/ZuzuStage'
import type { ZuzuGesture } from '../../three/Zuzu3D'
import { useT } from '../../i18n'
import { AGES, ANIMALS, FAMILY, type AgeGroup, type Hero, type Mood } from '../../types'
import { uid } from '../../lib/date'
import { useProfile } from '../../state/profile'
import { publishProfile } from '../../logic/engine'
import { play } from '../../sound'
import { primeVoices, speakCute, stopSpeaking, unlockSpeech } from '../../speech'

const DEFAULT_FOCUS = ['kindness', 'honesty', 'helping'] as const

const FAMILY_EMOJI: Record<string, string> = {
  ammi: '👩', abbu: '👨', dada: '👴', dadi: '👵', nana: '👴', nani: '👵', brothers: '👦', sisters: '👧',
}
const ANIMAL_EMOJI: Record<string, string> = {
  cat: '🐱', goat: '🐐', hens: '🐔', cow: '🐄', parrot: '🦜', plants: '🪴', garden: '🌻', none: '🚫',
}

const PLAN_WEEKS = ['plan_week_1', 'plan_week_2', 'plan_week_3'] as const

/** Soft spoken lines — cute Zuzu coaching (display + TTS). */
const LINES = {
  splash: 'Assalamu alaikum! I am Zuzu. I am so happy you are here. Tap Continue when you are ready, little friend.',
  name: 'What is your name? Type it in the box, then tap Continue.',
  welcome: (name: string) => `Nice to meet you, ${name}! You have a lovely name. Ready for a few easy questions?`,
  age: 'How old are you? Tap one age group — I am pointing right at them!',
  family: 'Who lives with you at home? Tap the ones that feel right, then Continue.',
  animals: 'Any pets or plants at home? Tap what you like — or Skip if you want.',
  goal: 'How many minutes shall we play each day? Pick one, then Continue.',
  ready: (name: string) => `Yay ${name}! Your plan is ready. Tap Get Started — then pick who you play as!`,
} as const

function Cinematic({ stage, children }: { stage?: ReactNode; children: ReactNode }) {
  if (!stage) return <>{children}</>
  return (
    <div className="onboard-layout">
      <div className="onboard-stage onboard-stage--clear">{stage}</div>
      <div className="onboard-copy">{children}</div>
    </div>
  )
}

/** Large Zuzu coach — talks with talk gesture + lip-sync, then points / waves at the UI. */
function OnboardZuzu({
  line,
  speakKey,
  size = 'lg',
  mood = 'happy',
  pose = 'wave',
  placement = 'stage',
  /** Hide under-stage caption (when copy column shows the same line). */
  hideSubs = false,
  /** Show a “tap to hear” badge until browser speech unlocks. */
  tipUntilHeard = false,
}: {
  line: string
  speakKey: string
  size?: 'md' | 'lg' | 'xl'
  mood?: Mood
  pose?: Extract<ZuzuGesture, 'none' | 'wave' | 'point'>
  placement?: 'stage' | 'peek' | 'point'
  hideSubs?: boolean
  tipUntilHeard?: boolean
}) {
  const [gesture, setGesture] = useState<ZuzuGesture>('talk')
  const [liveMood, setLiveMood] = useState<Mood>('talk')
  const [heard, setHeard] = useState(false)
  const spokenOk = useRef(false)
  const lineRef = useRef(line)
  lineRef.current = line

  useEffect(() => {
    primeVoices()
  }, [])

  useEffect(() => {
    if (!line) return
    spokenOk.current = false
    setHeard(false)
    let cancelled = false
    let pending = false
    const timers: number[] = []

    const finishPose = () => {
      if (cancelled) return
      setLiveMood(mood === 'cheer' ? 'happy' : mood)
      setGesture(pose)
    }

    const talk = () => {
      if (cancelled || spokenOk.current || pending) return
      pending = true
      setLiveMood('talk')
      setGesture('talk')
      unlockSpeech()
      speakCute(lineRef.current, {
        lang: 'en',
        onStart: () => {
          if (cancelled) return
          pending = false
          spokenOk.current = true
          setHeard(true)
          setLiveMood('talk')
          setGesture('talk')
        },
        onEnd: () => {
          pending = false
          finishPose()
        },
      })
      // If Chrome blocked autoplay, clear pending so the next gesture can retry.
      timers.push(
        window.setTimeout(() => {
          if (!spokenOk.current) pending = false
        }, 900),
      )
    }

    const onGesture = () => {
      unlockSpeech()
      talk()
    }

    // Try soon (works after a prior unlock); keep listening until speech actually starts.
    timers.push(window.setTimeout(talk, 120))
    timers.push(window.setTimeout(talk, 600))
    window.addEventListener('pointerdown', onGesture)
    window.addEventListener('keydown', onGesture)

    return () => {
      cancelled = true
      for (const id of timers) window.clearTimeout(id)
      window.removeEventListener('pointerdown', onGesture)
      window.removeEventListener('keydown', onGesture)
      // Do not stopSpeaking here — StrictMode cleanup would mute Zuzu.
    }
  }, [line, mood, pose, speakKey])

  function replay() {
    unlockSpeech()
    spokenOk.current = false
    setHeard(false)
    setLiveMood('talk')
    setGesture('talk')
    speakCute(line || 'Assalamu alaikum! I am Zuzu!', {
      lang: 'en',
      onStart: () => {
        spokenOk.current = true
        setHeard(true)
        setLiveMood('talk')
        setGesture('talk')
      },
      onEnd: () => {
        setLiveMood(mood === 'cheer' ? 'happy' : mood)
        setGesture(pose)
      },
    })
  }

  return (
    <div className={`onboard-zuzu-wrap onboard-zuzu-wrap--${placement}${size === 'xl' ? ' onboard-zuzu-wrap--xl' : ''}`}>
      <ZuzuStage
        transparent
        crisp
        size={size}
        mood={liveMood}
        gesture={gesture}
        className="onboard-zuzu"
        onTap={replay}
      />
      {tipUntilHeard && !heard ? (
        <button type="button" className="onboard-hear-tip" onClick={replay}>
          <span aria-hidden>🔊</span>
          Tap Zuzu to hear him
        </button>
      ) : null}
      {hideSubs ? null : <ZuzuSubtitles key={speakKey} text={line} className="zuzu-subs--bare" />}
    </div>
  )
}

function CoachStep({
  line,
  speakKey,
  children,
}: {
  line: string
  speakKey: string
  children: ReactNode
}) {
  return (
    <div className="onboard-coach">
      <div className="onboard-coach-zuzu">
        <OnboardZuzu
          line={line}
          speakKey={speakKey}
          size="xl"
          pose="point"
          mood="happy"
          placement="point"
          hideSubs
        />
      </div>
      <div className="onboard-coach-fields">
        <ZuzuSubtitles key={speakKey} text={line} className="zuzu-subs--bare onboard-coach-line" />
        {children}
      </div>
    </div>
  )
}

export function Onboarding() {
  const { t, lang } = useT()
  const navigate = useNavigate()
  const profiles = useProfile((state) => state.children)
  const pinHash = useProfile((state) => state.pinHash)
  const [step, setStep] = useState(0)
  const [phase, setPhase] = useState<'name' | 'welcome'>('name')
  const [name, setName] = useState('')
  const [age, setAge] = useState<AgeGroup>('7-8')
  const [family, setFamily] = useState<string[]>(['ammi', 'abbu'])
  const [animals, setAnimals] = useState<string[]>([])
  const [goal, setGoal] = useState(10)
  const [busy, setBusy] = useState(false)
  const [showProfiles, setShowProfiles] = useState(false)
  const [buildLine, setBuildLine] = useState(0)
  const hero: Hero = 'yusuf'

  const lines = useMemo(() => [t('building_1'), t('building_2'), t('building_3'), t('building_4')], [t])

  function toggle(list: string[], id: string, set: (next: string[]) => void, exclusive?: string) {
    if (exclusive && id === exclusive) {
      set([exclusive])
      return
    }
    const without = list.filter((item) => item !== exclusive)
    set(without.includes(id) ? without.filter((item) => item !== id) : [...without, id])
  }

  async function build() {
    setStep(7)
    setBusy(true)
    const timers = [0, 1, 2, 3].map((index) => window.setTimeout(() => setBuildLine(index), index * 700))
    const focusValues = [...DEFAULT_FOCUS]
    const child = {
      id: uid('child'),
      name: name.trim(),
      hero,
      ageGroup: age,
      family,
      animals,
      goalMinutes: goal,
      focusValues,
      valueScores: Object.fromEntries(focusValues.map((value) => [value, 0.35])),
      created: new Date().toISOString(),
      parentMessage: null,
      customMissions: [],
    }
    useProfile.getState().complete(child, pinHash || '', lang)
    await publishProfile(child, lang)
    timers.forEach((id) => window.clearTimeout(id))
    setBusy(false)
    setStep(8)
    play('success')
  }

  const optional = step === 4 || step === 5 || step === 6
  const ageKey: Record<AgeGroup, 'age_5' | 'age_7' | 'age_9' | 'age_11'> = {
    '5-6': 'age_5',
    '7-8': 'age_7',
    '9-10': 'age_9',
    '11-12': 'age_11',
  }
  const progress = Math.min(9, step + 1)

  return (
    <ScreenShell
      tabs={false}
      className={`zuzu-world-bg onboard-fit${step === 2 && phase === 'welcome' ? ' welcome-screen' : ''}`}
    >
      {step !== 2 || phase !== 'welcome' ? (
        <div className="top-row">
          {step > 0 && step < 7 ? (
            <button type="button" className="icon-btn" onClick={() => setStep((value) => Math.max(0, value - 1))} aria-label={t('back')}>
              {'<'}
            </button>
          ) : <span className="icon-btn" />}
          <div className="progress grow"><span style={{ width: `${(progress / 9) * 100}%` }} /></div>
          {optional ? (
            <button type="button" className="linkish" onClick={() => setStep((value) => value + 1)}>{t('skip')}</button>
          ) : null}
        </div>
      ) : null}

      {/* 0 — Zuzu speaks; his line is the only intro (plain subtitles, no Yusuf/Billu) */}
      {step === 0 && (
        <Cinematic
          stage={
            <OnboardZuzu
              speakKey="splash"
              line={LINES.splash}
              size="xl"
              pose="wave"
              placement="peek"
              hideSubs
              tipUntilHeard
            />
          }
        >
          <div className="onboard-splash-copy">
            <ZuzuSubtitles key="splash-copy" text={LINES.splash} className="zuzu-subs--bare zuzu-subs--hero" />
            <div className="onboard-splash-actions">
              <Button
                onClick={() => {
                  unlockSpeech()
                  setStep(1)
                }}
              >
                {t('continue')}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  unlockSpeech()
                  setShowProfiles(true)
                }}
              >
                {t('have_profile')}
              </Button>
              <Link to="/parent-setup" className="for-parents-chip">
                <span className="for-parents-lock" aria-hidden>🔒</span>
                <span>{t('for_parents') === 'for_parents' ? 'For parents' : t('for_parents')}</span>
              </Link>
            </div>
            {showProfiles && profiles.length === 0 ? <p>{t('no_profile_yet')}</p> : null}
            {showProfiles && profiles.length > 0 ? profiles.map((child) => (
              <OptionButton key={child.id} label={child.name} emoji={child.hero === 'mariyam' ? '👧' : '👦'} onClick={() => {
                useProfile.getState().setActive(child.id)
                useProfile.setState({ onboarded: true })
                navigate('/')
              }} />
            )) : null}
          </div>
        </Cinematic>
      )}

      {/* 1 — Name first (child shares who they are before any who-is-playing) */}
      {step === 1 && (
        <CoachStep speakKey="name" line={LINES.name}>
          <h2>{t('name_line')}</h2>
          <input className="field" value={name} placeholder={t('name_placeholder')} maxLength={20} onChange={(event) => setName(event.target.value)} />
          <Button disabled={!name.trim()} onClick={() => { setPhase('welcome'); setStep(2) }}>{t('continue')}</Button>
        </CoachStep>
      )}

      {/* 2 — Welcome by name */}
      {step === 2 && phase === 'welcome' && (
        <CoachStep speakKey={`hi-${name.trim()}`} line={LINES.welcome(name.trim())}>
          <h1 className="layered">{t('welcome', { name: name.trim() })}</h1>
          <Button onClick={() => setStep(3)}>{t('continue')}</Button>
        </CoachStep>
      )}

      {/* 3 — Age */}
      {step === 3 && (
        <CoachStep speakKey="age" line={LINES.age}>
          <h2>{t('age_line')}</h2>
          <div className="stack">
            {AGES.map((item) => (
              <OptionButton key={item} label={t(ageKey[item])} selected={age === item} onClick={() => setAge(item)} />
            ))}
          </div>
          <Button onClick={() => setStep(4)}>{t('continue')}</Button>
        </CoachStep>
      )}

      {/* 4 — Family */}
      {step === 4 && (
        <CoachStep speakKey="family" line={LINES.family}>
          <h2>{t('family_line')}</h2>
          <div className="grid-2">
            {FAMILY.map((item) => (
              <OptionButton key={item} emoji={FAMILY_EMOJI[item]} label={t(item)} selected={family.includes(item)} onClick={() => toggle(family, item, setFamily)} />
            ))}
          </div>
          <Button onClick={() => setStep(5)}>{t('continue')}</Button>
        </CoachStep>
      )}

      {/* 5 — Animals */}
      {step === 5 && (
        <CoachStep speakKey="animals" line={LINES.animals}>
          <h2>{t('animals_line')}</h2>
          <div className="grid-2">
            {ANIMALS.map((item) => (
              <OptionButton key={item} emoji={ANIMAL_EMOJI[item]} label={t(item)} selected={animals.includes(item)} onClick={() => toggle(animals, item, setAnimals, 'none')} />
            ))}
          </div>
          <Button onClick={() => setStep(6)}>{t('continue')}</Button>
        </CoachStep>
      )}

      {/* 6 — Daily minutes → then build (hero pick happens on /choose-hero) */}
      {step === 6 && (
        <CoachStep speakKey="goal" line={LINES.goal}>
          <h2>{t('goal_line')}</h2>
          <div className="stack">
            {[5, 10, 15, 20].map((mins) => (
              <OptionButton key={mins} label={t('minutes', { n: mins })} selected={goal === mins} onClick={() => setGoal(mins)} />
            ))}
          </div>
          <Button onClick={() => void build()}>{t('continue')}</Button>
        </CoachStep>
      )}

      {step === 7 && busy && (
        <>
          <div className="card" style={{ textAlign: 'center' }}>
            <svg viewBox="0 0 200 120" width="100%" height="140">
              <rect x="30" y="30" width="140" height="70" rx="8" fill="#fff" stroke="#1F3A8A" strokeWidth="4" />
              <path d="M30 40 Q100 10 170 40" fill="none" stroke="#E0567A" strokeWidth="4" />
              <path d="M70 50 q30 -20 60 10" fill="none" stroke="#3B2A6B" strokeWidth="3" className="caret" />
            </svg>
            <h2>{t('building')}</h2>
            <p>{lines[buildLine]}</p>
          </div>
        </>
      )}

      {step === 8 && (
        <Cinematic stage={<OnboardZuzu speakKey={`ready-${name.trim()}`} line={LINES.ready(name.trim())} size="xl" mood="happy" pose="wave" placement="peek" />}>
          <h1>{t('plan_ready', { name: name.trim() })}</h1>
          <p className="onboard-lead">{t('plan_line_child')}</p>
          {PLAN_WEEKS.map((key, index) => (
            <div key={key}>
              <div className="card"><strong>{t('week', { n: index + 1 })}</strong><p>{t(key)}</p></div>
              {index < PLAN_WEEKS.length - 1 ? <div className="path" /> : null}
            </div>
          ))}
          <Button onClick={() => navigate('/choose-hero', { replace: true })}>{t('get_started')}</Button>
        </Cinematic>
      )}
    </ScreenShell>
  )
}

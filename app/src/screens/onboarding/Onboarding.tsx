import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { Button } from '../../design/Button'
import { OptionButton } from '../../design/OptionButton'
import { SpeechBubble } from '../../design/SpeechBubble'
import { MascotStage } from '../../three/MascotStage'
import { useT } from '../../i18n'
import { AGES, ANIMALS, FAMILY, VALUES, type AgeGroup, type Hero } from '../../types'
import { hashPin, isFourDigits } from '../../lib/pin'
import { uid } from '../../lib/date'
import { useProfile } from '../../state/profile'
import { publishProfile } from '../../logic/engine'
import { play } from '../../sound'

const FAMILY_EMOJI: Record<string, string> = {
  ammi: '👩', abbu: '👨', dada: '👴', dadi: '👵', nana: '👴', nani: '👵', brothers: '👦', sisters: '👧',
}
const ANIMAL_EMOJI: Record<string, string> = {
  cat: '🐱', goat: '🐐', hens: '🐔', cow: '🐄', parrot: '🦜', plants: '🪴', garden: '🌻', none: '🚫',
}

function Cinematic({ stage, children }: { stage?: ReactNode; children: ReactNode }) {
  if (!stage) return <>{children}</>
  return (
    <div className="onboard-layout">
      <div className="onboard-stage">{stage}</div>
      <div className="onboard-copy">{children}</div>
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
  const [hero, setHero] = useState<Hero>('yusuf')
  const [name, setName] = useState('')
  const [age, setAge] = useState<AgeGroup>('7-8')
  const [family, setFamily] = useState<string[]>(['ammi', 'abbu'])
  const [animals, setAnimals] = useState<string[]>(['cat'])
  const [goal, setGoal] = useState(10)
  const [values, setValues] = useState<string[]>([])
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [pinError, setPinError] = useState('')
  const [busy, setBusy] = useState(false)
  const [showProfiles, setShowProfiles] = useState(false)
  const [buildLine, setBuildLine] = useState(0)

  const lines = useMemo(() => [t('building_1'), t('building_2'), t('building_3'), t('building_4')], [t])

  function toggle(list: string[], id: string, set: (next: string[]) => void, exclusive?: string) {
    if (exclusive && id === exclusive) {
      set([exclusive])
      return
    }
    const without = list.filter((item) => item !== exclusive)
    set(without.includes(id) ? without.filter((item) => item !== id) : [...without, id])
  }

  function toggleValue(id: string) {
    setValues((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id)
      if (current.length >= 3) return current
      return [...current, id]
    })
  }

  async function build() {
    if (!isFourDigits(pin) || pin !== pin2) {
      setPinError(t('pin_mismatch'))
      return
    }
    setPinError('')
    setStep(8)
    setBusy(true)
    const timers = [0, 1, 2, 3].map((index) => window.setTimeout(() => setBuildLine(index), index * 700))
    const child = {
      id: uid('child'),
      name: name.trim(),
      hero,
      ageGroup: age,
      family,
      animals,
      goalMinutes: goal,
      focusValues: values,
      valueScores: Object.fromEntries(values.map((value) => [value, 0.35])),
      created: new Date().toISOString(),
      parentMessage: null,
      customMissions: [],
    }
    const hash = pinHash || (await hashPin(pin))
    useProfile.getState().complete(child, hash, lang)
    await publishProfile(child, lang)
    timers.forEach((id) => window.clearTimeout(id))
    setBusy(false)
    setStep(9)
    play('success')
  }

  const optional = step === 5 || step === 6 || step === 7
  const ageKey: Record<AgeGroup, 'age_5' | 'age_7' | 'age_9' | 'age_11'> = {
    '5-6': 'age_5',
    '7-8': 'age_7',
    '9-10': 'age_9',
    '11-12': 'age_11',
  }
  const progress = Math.min(10, step + 1)

  return (
    <ScreenShell tabs={false} className={step === 3 && phase === 'welcome' ? 'welcome-screen' : ''}>
      {step !== 3 || phase !== 'welcome' ? (
        <div className="top-row">
          {step > 0 && step < 8 ? (
            <button type="button" className="icon-btn" onClick={() => setStep((value) => Math.max(0, value - 1))} aria-label={t('back')}>
              {'<'}
            </button>
          ) : <span className="icon-btn" />}
          <div className="progress grow"><span style={{ width: `${progress * 10}%` }} /></div>
          {optional ? (
            <button type="button" className="linkish" onClick={() => setStep((value) => value + 1)}>{t('skip')}</button>
          ) : null}
        </div>
      ) : null}

      {step === 0 && (
        <Cinematic stage={<MascotStage hero="yusuf" mood="happy" size="lg" />}>
          <h1>{t('splash_title')}</h1>
          <SpeechBubble text={t('splash_line')} portrait="yusuf" />
          <Button onClick={() => setStep(1)}>{t('continue')}</Button>
          <Button variant="ghost" onClick={() => setShowProfiles(true)}>{t('have_profile')}</Button>
          {showProfiles && profiles.length === 0 ? <p>{t('no_profile_yet')}</p> : null}
          {showProfiles && profiles.length > 0 ? profiles.map((child) => (
            <OptionButton key={child.id} label={child.name} emoji={child.hero === 'mariyam' ? '👧' : '👦'} onClick={() => {
              useProfile.getState().setActive(child.id)
              useProfile.setState({ onboarded: true })
              navigate('/')
            }} />
          )) : null}
        </Cinematic>
      )}

      {step === 1 && (
        <Cinematic stage={<MascotStage hero={hero} mood="happy" showBillu={false} size="md" />}>
          <SpeechBubble text={t('who_line')} portrait={hero} />
          <div className="grid-2">
            <OptionButton label={t('boy')} emoji="👦" selected={hero === 'yusuf'} onClick={() => setHero('yusuf')} />
            <OptionButton label={t('girl')} emoji="👧" selected={hero === 'mariyam'} onClick={() => setHero('mariyam')} />
          </div>
          <Button onClick={() => setStep(2)}>{t('continue')}</Button>
        </Cinematic>
      )}

      {step === 2 && (
        <>
          <SpeechBubble text={t('name_line')} portrait={hero} />
          <input className="field" value={name} placeholder={t('name_placeholder')} maxLength={20} onChange={(event) => setName(event.target.value)} />
          <Button disabled={!name.trim()} onClick={() => { setPhase('welcome'); setStep(3) }}>{t('continue')}</Button>
        </>
      )}

      {step === 3 && phase === 'welcome' && (
        <>
          <h1 className="layered">{t('welcome', { name: name.trim() })}</h1>
          <Button onClick={() => setStep(4)}>{t('continue')}</Button>
        </>
      )}

      {step === 4 && (
        <>
          <SpeechBubble text={t('age_line')} portrait={hero} />
          <div className="stack">
            {AGES.map((item) => (
              <OptionButton key={item} label={t(ageKey[item])} selected={age === item} onClick={() => setAge(item)} />
            ))}
          </div>
          <Button onClick={() => setStep(5)}>{t('continue')}</Button>
        </>
      )}

      {step === 5 && (
        <>
          <SpeechBubble text={t('family_line')} portrait={hero} />
          <div className="grid-2">
            {FAMILY.map((item) => (
              <OptionButton key={item} emoji={FAMILY_EMOJI[item]} label={t(item)} selected={family.includes(item)} onClick={() => toggle(family, item, setFamily)} />
            ))}
          </div>
          <Button onClick={() => setStep(6)}>{t('continue')}</Button>
        </>
      )}

      {step === 6 && (
        <>
          <SpeechBubble text={t('animals_line')} portrait={hero} />
          <div className="grid-2">
            {ANIMALS.map((item) => (
              <OptionButton key={item} emoji={ANIMAL_EMOJI[item]} label={t(item)} selected={animals.includes(item)} onClick={() => toggle(animals, item, setAnimals, 'none')} />
            ))}
          </div>
          <Button onClick={() => setStep(7)}>{t('continue')}</Button>
        </>
      )}

      {step === 7 && (
        <>
          <SpeechBubble text={t('goal_line')} portrait={hero} />
          <div className="stack">
            {[5, 10, 15, 20].map((mins) => (
              <OptionButton key={mins} label={t('minutes', { n: mins })} selected={goal === mins} onClick={() => setGoal(mins)} />
            ))}
          </div>
          <Button onClick={() => setStep(8)}>{t('continue')}</Button>
        </>
      )}

      {step === 8 && !busy && (
        <>
          <SpeechBubble text={t('parent_line')} portrait={hero} mood="think" />
          <h2>{t('values_prompt')}</h2>
          <div className="stack">
            {VALUES.map((value) => (
              <OptionButton key={value} label={t(`val_${value}`)} selected={values.includes(value)} onClick={() => toggleValue(value)} />
            ))}
          </div>
          <h2>{t('pin_prompt')}</h2>
          <input className="field" inputMode="numeric" maxLength={4} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 4))} />
          <h2>{t('pin_again')}</h2>
          <input className="field" inputMode="numeric" maxLength={4} value={pin2} onChange={(event) => setPin2(event.target.value.replace(/\D/g, '').slice(0, 4))} />
          {pinError ? <p className="error">{pinError}</p> : null}
          <Button disabled={values.length < 1} onClick={() => void build()}>{t('continue')}</Button>
        </>
      )}

      {step === 8 && busy && (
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

      {step === 9 && (
        <Cinematic stage={<MascotStage hero={hero} mood="cheer" size="md" />}>
          <h1>{t('plan_ready', { name: name.trim() })}</h1>
          <SpeechBubble text={t('plan_line')} portrait={hero} mood="cheer" />
          {values.concat(values[0] ? [values[0]] : []).slice(0, 3).map((value, index) => (
            <div key={`${value}-${index}`}>
              <div className="card"><strong>{t('week', { n: index + 1 })}</strong><p>{t(`val_${value}`)}</p></div>
              {index < 2 ? <div className="path" /> : null}
            </div>
          ))}
          <Button onClick={() => navigate('/')}>{t('get_started')}</Button>
        </Cinematic>
      )}
    </ScreenShell>
  )
}

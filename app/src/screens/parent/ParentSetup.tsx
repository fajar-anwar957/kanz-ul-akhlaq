import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { Button } from '../../design/Button'
import { OptionButton } from '../../design/OptionButton'
import { useT } from '../../i18n'
import { VALUES } from '../../types'
import { hashPin, isFourDigits } from '../../lib/pin'
import { useProfile, activeChild } from '../../state/profile'
import { saveProfile } from '../../agent/client'
import { tellAgent } from '../../logic/engine'

export function ParentSetupScreen() {
  const { t, lang } = useT()
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [values, setValues] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function toggleValue(id: string) {
    setValues((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id)
      if (current.length >= 3) return current
      return [...current, id]
    })
  }

  async function save() {
    const child = activeChild()
    if (!child) {
      setError(t('no_profile_yet'))
      return
    }
    if (!isFourDigits(pin) || pin !== pin2) {
      setError(t('pin_mismatch'))
      return
    }
    if (values.length < 1) {
      setError(t('values_need_one'))
      return
    }
    setBusy(true)
    setError('')
    const hash = await hashPin(pin)
    const scores = { ...child.valueScores }
    values.forEach((value) => {
      scores[value] = scores[value] ?? 0.35
    })
    const patch: Partial<typeof child> = {
      focusValues: values,
      valueScores: scores,
    }
    if (note.trim()) {
      patch.parentMessage = { text: note.trim(), at: new Date().toISOString(), handled: false }
    }
    useProfile.setState({ pinHash: hash })
    useProfile.getState().patchActive(patch)
    const updated = { ...child, ...patch, focusValues: values, valueScores: scores }
    await saveProfile(updated, lang)
    if (note.trim()) void tellAgent(note.trim())
    setBusy(false)
    navigate(-1)
  }

  return (
    <ScreenShell tabs={false} className="parent-setup-screen">
      <div className="parent-setup">
        <h2>{t('parent_setup_title')}</h2>
        <p className="tiny parent-setup-intro">{t('parent_setup_intro')}</p>

      {step === 0 && (
        <>
          <h3>{t('pin_prompt')}</h3>
          <input className="field" inputMode="numeric" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} />
          <h3>{t('pin_again')}</h3>
          <input className="field" inputMode="numeric" maxLength={4} value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, '').slice(0, 4))} />
          {error ? <p className="error">{error}</p> : null}
          <Button disabled={!isFourDigits(pin) || pin !== pin2} onClick={() => { setError(''); setStep(1) }}>{t('continue')}</Button>
        </>
      )}

      {step === 1 && (
        <>
          <h3>{t('values_prompt')}</h3>
          <div className="stack">
            {VALUES.map((value) => (
              <OptionButton key={value} label={t(`val_${value}`)} selected={values.includes(value)} onClick={() => toggleValue(value)} />
            ))}
          </div>
          <h3>{t('parent_setup_note')}</h3>
          <textarea className="field" value={note} maxLength={400} placeholder={t('tell_placeholder')} onChange={(e) => setNote(e.target.value)} />
          {error ? <p className="error">{error}</p> : null}
          <Button disabled={busy || values.length < 1} onClick={() => void save()}>{t('save')}</Button>
          <Button variant="ghost" onClick={() => setStep(0)}>{t('back')}</Button>
        </>
      )}
      </div>
    </ScreenShell>
  )
}
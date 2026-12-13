import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ZuzuStage } from '../../three/ZuzuStage'
import { Button } from '../../design/Button'
import { applyLang, t as tr } from '../../i18n'
import { fetchFeedback, postFeedback } from '../../agent/client'
import type { Lang } from '../../types'

type Mark = 'saw' | 'needs'

export function FeedbackScreen() {
  const [params] = useSearchParams()
  const token = params.get('t') || ''
  const [lang, setLang] = useState<Lang>('en')
  const [name, setName] = useState('')
  const [values, setValues] = useState<string[]>([])
  const [status, setStatus] = useState<'load' | 'expired' | 'form' | 'thanks'>('load')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState(false)
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [mood, setMood] = useState('')
  const [marks, setMarks] = useState<Record<string, Mark>>({})
  const [note, setNote] = useState('')
  const [thanksValue, setThanksValue] = useState('')
  const say = (key: string, vars?: Record<string, string | number>) => tr(lang, key, vars)

  useEffect(() => {
    let stop = false
    void fetchFeedback(token).then((view) => {
      if (stop) return
      if (!view || view.ok !== true) {
        setStatus('expired')
        return
      }
      const next: Lang = view.language === 'ur' || view.language === 'roman' ? view.language : 'en'
      setLang(next)
      applyLang(next)
      setName(String(view.name || ''))
      setValues(Array.isArray(view.values) ? view.values.map((item) => String(item)) : [])
      setStatus('form')
    })
    return () => { stop = true }
  }, [token])

  function cycle(id: string) {
    setMarks((current) => {
      const now = current[id]
      const next = { ...current }
      if (!now) next[id] = 'saw'
      else if (now === 'saw') next[id] = 'needs'
      else delete next[id]
      return next
    })
  }

  async function send() {
    if (sending) return
    setSending(true)
    setSendError(false)
    const picked = Object.entries(marks).map(([id, mark]) => ({ id, mark }))
    const result = await postFeedback({ token, mood: mood || 'okay', values: picked, note: note.trim() })
    setSending(false)
    if (!result.ok) {
      setSendError(true)
      return
    }
    if (result.name) setName(result.name)
    setThanksValue(result.value)
    setStatus('thanks')
  }

  const valueLabel = thanksValue ? say(`val_${thanksValue}`) : say('val_kindness')

  return (
    <main className="feedback-page">
      <section className="feedback-card">
        <div className="feedback-zuzu">
          <ZuzuStage size="md" mood={status === 'thanks' ? 'happy' : 'talk'} transparent crisp />
        </div>
        {status === 'load' ? <p>{say('feedback_loading')}</p> : null}
        {status === 'expired' ? (
          <>
            <h1>{say('feedback_expired')}</h1>
            <p>{say('feedback_expired_help')}</p>
          </>
        ) : null}
        {status === 'form' ? (
          <>
            <p className="feedback-step">{say('feedback_step', { n: step })}</p>
            <h1>{say('feedback_hello', { name })}</h1>
            {step === 1 ? (
              <div className="feedback-moods">
                {(['great', 'okay', 'hard'] as const).map((id) => (
                  <button key={id} type="button" className={mood === id ? 'on' : ''} onClick={() => { setMood(id); setStep(2) }}>
                    {say(`feedback_${id}`)}
                  </button>
                ))}
              </div>
            ) : null}
            {step === 2 ? (
              <>
                <p>{say('feedback_values')}</p>
                <div className="feedback-chips">
                  {values.map((id) => (
                    <button key={id} type="button" className={`feedback-chip ${marks[id] || ''}`} onClick={() => cycle(id)}>
                      {say(`val_${id}`)}
                      {marks[id] ? ` · ${say(marks[id] === 'saw' ? 'feedback_saw' : 'feedback_needs')}` : ''}
                    </button>
                  ))}
                </div>
                <Button onClick={() => setStep(3)}>{say('feedback_next')}</Button>
                <button type="button" className="feedback-back" onClick={() => setStep(1)}>← {say('feedback_back')}</button>
              </>
            ) : null}
            {step === 3 ? (
              <>
                <label className="feedback-note" htmlFor="feedback-note">{say('feedback_note')}</label>
                <textarea id="feedback-note" className="field" value={note} placeholder={say('feedback_note_placeholder')} onChange={(event) => setNote(event.target.value)} />
                <p className="tiny">{say('feedback_note_placeholder_2')}</p>
                <Button disabled={sending} onClick={() => { void send() }}>{say(sending ? 'feedback_sending' : 'feedback_send')}</Button>
                {sendError ? <p className="feedback-error" role="alert">{say('feedback_fail')}</p> : null}
                <button type="button" className="feedback-back" onClick={() => setStep(2)}>← {say('feedback_back')}</button>
              </>
            ) : null}
          </>
        ) : null}
        {status === 'thanks' ? (
          <>
            <h1>{say('feedback_thanks', { name, value: valueLabel })}</h1>
            <p>{say('feedback_thanks_sub')}</p>
          </>
        ) : null}
      </section>
    </main>
  )
}

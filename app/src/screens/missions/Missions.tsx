import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { TopBar } from '../../design/TopBar'
import { BilalTalk } from '../../design/BilalTalk'
import { bilalStall } from '../../data/bilalTour'
import { Button } from '../../design/Button'
import { Card } from '../../design/Card'
import { ReadAloud } from '../../design/ReadAloud'
import { QuestFlow, questTimeLabel, type QuestStep } from '../../design/QuestFlow'
import { DailyTaskBoard } from '../dailyTasks/DailyTasks'
import { haptic } from '../../haptics'
import { useT } from '../../i18n'
import { useProfile } from '../../state/profile'
import { useDay } from '../../state/day'
import { todayKey } from '../../lib/date'
import { completeMission, ensureToday } from '../../logic/engine'
import type { Mission } from '../../types'
import { hashPin } from '../../lib/pin'
import { play } from '../../sound'

async function compress(file: File): Promise<string> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, 800 / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bmp.width * scale))
  canvas.height = Math.max(1, Math.round(bmp.height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.7)
}

export function Missions() {
  const { t, lang } = useT()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const flow = params.get('flow') === '1'
  const activeId = useProfile((state) => state.activeId)
  const pinHash = useProfile((state) => state.pinHash)
  const plan = useDay((state) => state.byChild[activeId]?.[todayKey()])
  const [openId, setOpenId] = useState<string | null>(null)
  const [step, setStep] = useState<QuestStep | null>(null)
  const [pin, setPin] = useState('')
  const [pinError, setPinError] = useState('')
  const [fly, setFly] = useState('')
  const [zuzuLine, setZuzuLine] = useState('')
  const [scheduled, setScheduled] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem(`kanz.questSchedule.${activeId}.${todayKey()}`)
      return raw ? (JSON.parse(raw) as Record<string, string>) : {}
    } catch {
      return {}
    }
  })

  useEffect(() => { void ensureToday() }, [])

  function rememberSchedule(missionId: string, slot: string) {
    setScheduled((prev) => {
      const next = { ...prev, [missionId]: slot }
      try {
        localStorage.setItem(`kanz.questSchedule.${activeId}.${todayKey()}`, JSON.stringify(next))
      } catch {
        /* private mode */
      }
      return next
    })
  }

  function openCard(mission: Mission) {
    if (openId === mission.id) {
      setOpenId(null)
      setStep(null)
      return
    }
    setOpenId(mission.id)
    setStep('do')
    setPin('')
    setPinError('')
    play('page')
  }

  async function didIt(mission: Mission, photo?: string, asParent = false) {
    if (asParent) {
      const hash = await hashPin(pin)
      if (hash !== pinHash) {
        setPinError(t('wrong_pin'))
        return
      }
    }
    const result = await completeMission(mission.id, 'happy', photo, asParent)
    if (result.line) setZuzuLine(result.line)
    if (result.status === 'unclear') {
      setStep('photo')
      return
    }
    if (result.status === 'parent') {
      setStep('photo')
      return
    }
    if (result.status === 'done') setFly(mission.icon)
    setOpenId(null)
    setStep(null)
  }

  function goBack() {
    play('tap')
    haptic(8)
    const idx = (window.history.state as { idx?: number } | null)?.idx
    const canGoBack = typeof idx === 'number' ? idx > 0 : window.history.length > 1
    if (canGoBack) navigate(-1)
    else navigate('/')
  }

  const cards = plan ? [...plan.missions, ...(plan.together ? [plan.together] : [])] : []
  const withWho = plan?.together && (useProfile.getState().children.find((item) => item.id === activeId)?.family.includes('abbu') && !useProfile.getState().children.find((item) => item.id === activeId)?.family.includes('ammi'))
    ? t('with_abbu')
    : t('with_ammi')

  return (
    <ScreenShell className="companion-rail quests-screen">
      <div className="missions-layout quests-page">
        <header className="quests-header">
          <button type="button" className="quests-back" onClick={goBack}>
            <span className="themed-back-arrow" aria-hidden>←</span>
            <span>{t('back')}</span>
          </button>
          <h1>Quests</h1>
          <TopBar />
        </header>
        {plan ? <BilalTalk text={bilalStall('missions', lang, 'missions-open')} auto onceKey="missions-open" /> : null}
        {flow ? <p className="tiny">{t('step_of', { n: 1, total: 4 })}</p> : null}
        <section className="quests-section" aria-label="Today">
          <h2>Today</h2>
          {!plan ? (
            <>
              <div className="skeleton" />
              <div className="skeleton" />
            </>
          ) : null}
        <div className="missions-list">
          {cards.map((mission) => {
            if (!plan) return null
            const childDone = plan.done.includes(mission.id)
            const parentDone = plan.parentDone.includes(mission.id)
            const finished = mission.together ? childDone && parentDone : childDone
            return (
              <Card key={mission.id} className="quest-card">
                <button type="button" className="quest-title" onClick={() => openCard(mission)}>
                  <ReadAloud text={`${mission.title}. ${mission.why}`}>
                    <strong>{mission.icon} {mission.title}</strong>
                  </ReadAloud>
                </button>
                <p>{mission.why}</p>
                <p className="tiny">{t(`val_${mission.value}`)} · {mission.coins} {t('coins')} {mission.together ? `· ${withWho}` : ''}</p>
                {finished ? <p className="quest-chip is-done">{t('done')}</p> : null}
                {!finished && scheduled[mission.id] ? (
                  <p className="quest-chip">Scheduled · {questTimeLabel(scheduled[mission.id])}</p>
                ) : null}
                {mission.together && childDone && !parentDone ? <p className="tiny">{t('child_tick')}</p> : null}
                {!finished && openId === mission.id ? (
                  <QuestFlow
                    step={step}
                    onDo={() => setStep('choose')}
                    onSchedule={() => setStep('schedule')}
                    onPickTime={(slot) => {
                      rememberSchedule(mission.id, slot)
                      setOpenId(null)
                      setStep(null)
                      play('success')
                    }}
                    onMarkDone={() => setStep('photo')}
                    onPhoto={(file) => {
                      void compress(file).then((photo) => didIt(mission, photo, false))
                    }}
                  />
                ) : null}
                {!finished && openId === mission.id && zuzuLine ? <p className="tiny">{zuzuLine}</p> : null}
                {!finished && openId === mission.id && step === 'photo' && (mission.proof === 'parent' || mission.together || mission.proof === 'photo') ? (
                  <div className="stack">
                    <input className="field" inputMode="numeric" maxLength={4} placeholder={t('parent_check')} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 4))} />
                    {pinError ? <p className="error">{pinError}</p> : null}
                    <Button variant="gold" onClick={() => void didIt(mission, undefined, true)}>{t('parent_check')}</Button>
                  </div>
                ) : null}
              </Card>
            )
          })}
        </div>
        </section>
        <DailyTaskBoard />
        {flow ? <Button onClick={() => navigate('/story?flow=1')}>{t('next_story')}</Button> : null}
      </div>
      {fly ? <div className="masha"><div className="layered">{fly}</div><p>{t('mirror_added')}</p><Button onClick={() => setFly('')}>{t('continue')}</Button></div> : null}
    </ScreenShell>
  )
}

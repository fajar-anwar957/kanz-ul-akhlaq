import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { TopBar } from '../../design/TopBar'
import { BilalTalk } from '../../design/BilalTalk'
import { bilalStall } from '../../data/bilalTour'
import { Button } from '../../design/Button'
import { Card } from '../../design/Card'
import { ReadAloud } from '../../design/ReadAloud'
import { DailyTaskBoard } from '../dailyTasks/DailyTasks'
import { haptic } from '../../haptics'
import { useT } from '../../i18n'
import { useProfile } from '../../state/profile'
import { useDay } from '../../state/day'
import { todayKey } from '../../lib/date'
import { coachLine, completeMission, ensureToday, loadHadith, swapMission } from '../../logic/engine'
import type { HadithView, Mission } from '../../types'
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
  const [open, setOpen] = useState<string | null>(null)
  const [feeling, setFeeling] = useState('happy')
  const [pin, setPin] = useState('')
  const [pinError, setPinError] = useState('')
  const [hadith, setHadith] = useState<HadithView | null>(null)
  const [fly, setFly] = useState('')

  useEffect(() => { void ensureToday() }, [])

  async function openCard(mission: Mission) {
    setOpen(mission.id)
    setPin('')
    setPinError('')
    play('page')
    setHadith(await loadHadith(mission.value))
  }

  async function didIt(mission: Mission, asParent = false) {
    if (asParent) {
      const hash = await hashPin(pin)
      if (hash !== pinHash) {
        setPinError(t('wrong_pin'))
        return
      }
    }
    const result = await completeMission(mission.id, feeling, undefined, asParent)
    if (result === 'done') setFly(mission.icon)
    setOpen(null)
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
              <Card key={mission.id}>
                <button type="button" className="quest-title" onClick={() => void openCard(mission)}>
                  <ReadAloud text={`${mission.title}. ${mission.why}`}>
                    <strong>{mission.icon} {mission.title}</strong>
                  </ReadAloud>
                </button>
                <p>{mission.why}</p>
                <p className="tiny">{t(`val_${mission.value}`)} · {mission.coins} {t('coins')} {mission.together ? `· ${withWho}` : ''}</p>
                {finished ? <p>{t('done')}</p> : null}
                {mission.together && childDone && !parentDone ? <p>{t('child_tick')}</p> : null}
                {open === mission.id && !finished ? (
                  <div className="stack">
                    <p>{t('feeling_title')}</p>
                    <div className="grid-2">
                      {(['happy', 'proud', 'tired'] as const).map((item) => (
                        <Button key={item} variant={feeling === item ? 'gold' : 'ghost'} onClick={() => setFeeling(item)}>{t(`feeling_${item}`)}</Button>
                      ))}
                    </div>
                    {mission.proof === 'photo' ? (
                      <label className="btn ghost">
                        {t('take_photo')}
                        <input type="file" accept="image/*" capture="environment" hidden onChange={(event) => {
                          const file = event.target.files?.[0]
                          if (!file) return
                          void compress(file).then((photo) => completeMission(mission.id, feeling, photo))
                        }} />
                      </label>
                    ) : null}
                    <Button onClick={() => void didIt(mission, false)}>{t('i_did_it')}</Button>
                    {(mission.proof === 'parent' || mission.together) ? (
                      <>
                        <input className="field" inputMode="numeric" maxLength={4} placeholder={t('parent_check')} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 4))} />
                        {pinError ? <p className="error">{pinError}</p> : null}
                        <Button variant="gold" onClick={() => void didIt(mission, true)}>{t('parent_check')}</Button>
                      </>
                    ) : null}
                    {!mission.together && !plan.swapUsed ? <Button variant="ghost" onClick={() => void swapMission(mission.id)}>{t('cant_today')}</Button> : null}
                    <button type="button" className="quest-why" onClick={() => navigate(`/thinking?mission=${mission.id}`)}>{t('why_mission')}</button>
                  </div>
                ) : null}
                {open === mission.id && hadith ? (
                  <div className="card">
                    <p className="tiny">{t('hadith')}</p>
                    {hadith.arabic ? <p className="arabic">{hadith.arabic}</p> : null}
                    <p>{hadith.english}</p>
                    <p className="tiny">{hadith.reference}</p>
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

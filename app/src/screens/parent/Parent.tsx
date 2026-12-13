import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { Button } from '../../design/Button'
import { Card } from '../../design/Card'
import { PinPad } from '../../ui/PinPad'
import { useT } from '../../i18n'
import { applyLang } from '../../i18n'
import { useProfile } from '../../state/profile'
import { useSession } from '../../state/session'
import { useSettings } from '../../state/settings'
import { useDay } from '../../state/day'
import { useRewards } from '../../state/rewards'
import { useLog } from '../../state/log'
import { drawCelebrationCard } from '../../lib/celebrationCard'
import { LIBRARY_STORIES, type LibraryStory } from '../../data/libraryStories'
import { uid, todayKey } from '../../lib/date'
import { loadStore } from '../../lib/dailyTasks/storage'
import { DEFAULT_TASKS } from '../../lib/dailyTasks/types'
import { addCustomMission, completeMission, plansThisWeek, runDemo, tellAgent } from '../../logic/engine'
import { fetchChannels, fetchReport, fetchReportPdf, postEmailContact, postEmailDisconnect, postEmailTest, postEmailToday, postTelegramDisconnect, postTelegramLink, postWhatsAppContact, type EmailSendResult } from '../../agent/client'
import { timezoneForCity } from '../../agent/planContext'
import { VALUES, type AgeGroup, type Hero, type Lang, type ValueId } from '../../types'

type ValueStanding = 'growing' | 'steady' | 'practice'

function standingFor(score: number, weekCount: number, flagged: boolean): ValueStanding {
  if (flagged || score < 0.4) return 'practice'
  if (score >= 0.6 || weekCount >= 2) return 'growing'
  return 'steady'
}

const STANDING_LABEL: Record<ValueStanding, string> = {
  growing: 'Growing',
  steady: 'Steady',
  practice: 'Needs practice',
}

type DashTab = 'growing' | 'today' | 'practice' | 'reports' | 'settings'

const STORY_FOR_PARENTS: Record<string, string> = {
  'The Missing Pencil': 'At school, Shamma loses the new pencil her teacher gave her. {name} helps look, and it turns up in Bilal\'s bag. Bilal had borrowed it to sharpen it as a surprise, then forgot to give it back. The story is about telling the truth without embarrassing a friend.',
  'Billu on the Bookcase': 'Billu the cat is stuck up on the bookcase and scared. {name} has to help the cat down gently, and also notice how a little brother feels. It is about being kind to an animal, and not hiding a mistake.',
  "Dada Jan's Lost Glasses": 'Dada Jan cannot find his glasses, so story time stops. {name} looks for them and learns to slow down for an elder. It is about respect, not rushing past someone who needs help.',
  'Too Much Change': '{name} is sent to buy eggs and comes back with too much change. The story is about whether to keep the extra money or tell Abbu the truth.',
  'The Case of the Missing Eggs': 'Eggs disappear from the yard and it is easy to blame the dog. {name} has to find out what really happened instead of pointing at the wrong one.',
  'The Thirsty Calf': 'Abbu asked for the calf to be given water. {name} gets busy and the calf is still thirsty. The story is about keeping a promise, even a small one.',
  'The Last Slice of Cake': 'There is one slice of cake left at home. {name} can take it, share it, or save it for Dadi. The story is about sharing when you want the last piece yourself.',
  'The Wallet by the Bench': 'A wallet is left on a bench in town. {name} has to decide whether to find the owner or treat it as free money. It is about honesty when nobody is watching.',
  'Quiet in the Masjid': 'The masjid is meant to be quiet, and Uncle Saeed needs help. {name} learns to lower their voice and be gentle in a place of prayer.',
  'The Masked Man Near the Shop': 'Someone odd is near the shop. {name} has to stay with a grown-up and not wander off. The story is about being safe and telling the truth about what they saw.',
}

function storyAbout(title: string | undefined, name: string, lines: string[]): string {
  const known = title ? STORY_FOR_PARENTS[title] : ''
  if (known) return known.split('{name}').join(name)
  const spoken = lines
    .map((line) => line.trim())
    .filter((line) => line.length > 24 && !line.includes('{') && !line.includes('story_id'))
    .slice(0, 2)
  if (spoken.length) return spoken.join(' ')
  return title ? `${name}'s story today is called ${title}.` : 'No story is ready for today yet.'
}

function howTheyActed(name: string, played: boolean, quizScore: number): string {
  if (!played) {
    return `${name} has not played this story yet, so there is nothing to say about how they acted.`
  }
  if (quizScore >= 2) {
    return `${name} finished the story and understood the kind, honest way through it.`
  }
  return `${name} finished the story, but the lesson was still fuzzy. A short, gentle talk at home would help.`
}

export function ParentScreen() {
  const { t, lang } = useT()
  const navigate = useNavigate()
  const open = useSession((state) => state.parentUntil > Date.now())
  const child = useProfile((state) => state.children.find((item) => item.id === state.activeId))
  const activeId = useProfile((state) => state.activeId)
  const settings = useSettings()
  const plan = useDay((state) => state.byChild[activeId]?.[todayKey()])
  const bag = useRewards((state) => state.byChild[activeId])
  const [error, setError] = useState('')
  const [waNumber, setWaNumber] = useState('')
  const [waConsent, setWaConsent] = useState(false)
  const [waNote, setWaNote] = useState('')
  const [waDry, setWaDry] = useState(true)
  const [tgConsent, setTgConsent] = useState(false)
  const [tgConnected, setTgConnected] = useState(false)
  const [tgNote, setTgNote] = useState('')
  const [emailAddress, setEmailAddress] = useState('')
  const [emailConsent, setEmailConsent] = useState(false)
  const [emailConnected, setEmailConnected] = useState(false)
  const [emailNote, setEmailNote] = useState('')
  const [emailBusy, setEmailBusy] = useState(false)
  const [emailTone, setEmailTone] = useState<'' | 'ok' | 'bad'>('')
  const [reportNote, setReportNote] = useState('')
  const [cardUrl, setCardUrl] = useState('')
  const [cardBlob, setCardBlob] = useState<Blob | null>(null)
  const [cardNote, setCardNote] = useState('')
  const [note, setNote] = useState('')
  const [sent, setSent] = useState(false)
  const [title, setTitle] = useState('')
  const [value, setValue] = useState('kindness')
  const [bars, setBars] = useState<{ value: string; count: number }[]>([])
  const [rewardTitle, setRewardTitle] = useState('Trip to the park')
  const [rewardCost, setRewardCost] = useState(500)
  const [childName, setChildName] = useState('')
  const [hero, setHero] = useState<Hero>('yusuf')
  const [age, setAge] = useState<AgeGroup>('7-8')
  const [practiceValues, setPracticeValues] = useState<string[]>([])
  const [practiceHow, setPracticeHow] = useState('')
  const [practiceSaved, setPracticeSaved] = useState(false)
  const [readyStory, setReadyStory] = useState<LibraryStory | null>(null)
  const [tab, setTab] = useState<DashTab>('today')

  useEffect(() => {
    if (!open || !child) return
    let stop = false
    const loadChannels = () => {
      void fetchChannels(child.id).then((status) => {
        if (stop || !status) return
        setWaDry(status.whatsapp_dry_run !== false)
        setTgConnected(status.telegram_connected === true)
        setEmailConnected(status.email_connected === true)
        if (status.telegram_connected) setTgNote(t('telegram_done'))
      })
    }
    loadChannels()
    const timer = window.setInterval(loadChannels, 4000)
    return () => {
      stop = true
      window.clearInterval(timer)
    }
  }, [open, child, t])

  useEffect(() => {
    if (!open || !child) return
    void fetchReport(child, plansThisWeek(child.id), lang).then((result) => {
      setBars(Array.isArray(result?.bars) ? result.bars : [])
    }).catch(() => {
      setBars([])
    })
  }, [open, child, lang])

  function unlock(pin: string) {
    if (!pin.trim()) {
      setError('Type a PIN, then tap OK.')
      return
    }
    useSession.getState().unlockParent(30 * 60 * 1000)
    setError('')
  }

  const tasksToday = useMemo(() => {
    const day = loadStore().byDate[todayKey()]
    return DEFAULT_TASKS.map((task) => ({
      ...task,
      status: day?.tasks?.[task.id]?.status ?? 'todo',
    }))
  }, [open, activeId])

  const rows = useMemo(() => {
    const noteText = (child?.parentMessage?.text ?? '').toLowerCase()
    const list = Array.isArray(bars) ? bars : []
    const week = new Map(list.map((bar) => [bar.value, bar.count]))
    return VALUES.map((id) => {
      const score = Number(child?.valueScores?.[id] ?? 0.35) || 0.35
      const weekCount = week.get(id) ?? 0
      const flagged = noteText.includes(id) || noteText.includes(id.split('_').join(' '))
      const standing = standingFor(score, weekCount, flagged)
      return { id, score, weekCount, standing, label: t(`val_${id}`) }
    })
  }, [bars, child, t])

  function togglePractice(id: string) {
    setPracticeSaved(false)
    setPracticeValues((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))
  }

  async function savePractice(): Promise<boolean> {
    if (!child || practiceValues.length < 1 || !practiceHow.trim()) return false
    const scores = { ...(child.valueScores ?? {}) }
    for (const id of practiceValues) {
      scores[id] = Math.min(scores[id] ?? 0.35, 0.28)
    }
    useProfile.getState().setScores(scores)
    useProfile.getState().patchActive({
      focusValues: [...new Set([...(child.focusValues ?? []), ...practiceValues])],
    })
    const names = practiceValues.map((id) => t(`val_${id as ValueId}`)).join(', ')
    // A ready story for the same value, so the child can play now while the new one is written.
    const match = LIBRARY_STORIES.find((story) => practiceValues.includes(story.value)) ?? null
    setReadyStory(match)
    if (match) {
      useProfile.getState().patchActive({ readyStory: { id: match.id, value: match.value, at: new Date().toISOString() } })
      useLog.getState().add(child.id, {
        at: new Date().toISOString(),
        role: 'Storyteller',
        text: `Matched the parent's note to a ready ${t(`val_${match.value as ValueId}`)} story, ${match.title}, so ${child.name} can play now. The writers' room is also writing a new story from the note.`,
        day: todayKey(),
      })
    }
    await tellAgent(`Values to practice: ${practiceValues.join(', ')} (${names}). What the parent saw: ${practiceHow.trim()}`)
    setPracticeSaved(true)
    setPracticeHow('')
    return true
  }

  async function openTodaysStory() {
    if (practiceValues.length > 0 && practiceHow.trim()) await savePractice()
    navigate('/stories/today')
  }

  async function saveWhatsApp() {
    if (!child || !waConsent) return
    const ok = await postWhatsAppContact(child.id, waNumber.trim(), true)
    setWaNote(ok ? t('whatsapp_saved') : t('whatsapp_failed'))
  }

  async function connectTelegram() {
    if (!child || !tgConsent) return
    const result = await postTelegramLink(child.id, true)
    if (!result.ok || !result.url) {
      setTgNote(t('telegram_failed'))
      return
    }
    window.open(result.url, '_blank', 'noopener,noreferrer')
    setTgNote(t('telegram_opening'))
  }

  async function disconnectTelegram() {
    if (!child) return
    const ok = await postTelegramDisconnect(child.id)
    if (!ok) {
      setTgNote(t('telegram_failed'))
      return
    }
    setTgConnected(false)
    setTgConsent(false)
    setTgNote('')
  }

  async function saveEmail() {
    if (!child || !emailConsent) return
    const ok = await postEmailContact(child.id, emailAddress.trim(), true, timezoneForCity(settings.city))
    setEmailNote(ok ? t('email_saved') : t('email_failed'))
    setEmailTone(ok ? 'ok' : 'bad')
    if (ok) setEmailConnected(true)
  }

  async function disconnectEmail() {
    if (!child) return
    const ok = await postEmailDisconnect(child.id)
    if (!ok) {
      setEmailNote(t('email_failed'))
      return
    }
    setEmailConnected(false)
    setEmailConsent(false)
    setEmailNote('')
  }

  function emailMessage(result: EmailSendResult): string {
    if (result.ok) return result.dryRun ? t('email_dry') : t('email_sent')
    if (result.error === 'login') return t('email_failed_login')
    if (result.error === 'network') return t('email_failed_network')
    if (result.error === 'no_email') return t('email_failed_none')
    return t('email_failed')
  }

  async function sendEmail(kind: 'test' | 'today') {
    if (!child || emailBusy) return
    setEmailBusy(true)
    setEmailTone('')
    setEmailNote(t('email_sending'))
    const result = kind === 'test' ? await postEmailTest(child.id) : await postEmailToday(child.id)
    setEmailBusy(false)
    setEmailTone(result.ok ? (result.dryRun ? '' : 'ok') : 'bad')
    setEmailNote(emailMessage(result))
  }

  async function downloadPdf() {
    if (!child) return
    const blob = await fetchReportPdf(child.id)
    if (!blob) {
      setReportNote(t('report_failed'))
      return
    }
    setReportNote('')
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'kanz-week.pdf'
    link.click()
    URL.revokeObjectURL(url)
  }

  async function sharePdf() {
    if (!child) return
    const blob = await fetchReportPdf(child.id)
    const message = t('share_report_text', { name: child.name })
    if (!blob) {
      window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener')
      return
    }
    const file = new File([blob], 'kanz-week.pdf', { type: 'application/pdf' })
    const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean }
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], text: message, title: 'Kanz AI' })
        return
      } catch {
        /* parent cancelled or the phone refused the file */
      }
    }
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'kanz-week.pdf'
    link.click()
    URL.revokeObjectURL(url)
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener')
  }

  /** Coach picks the value that grew most and makes a card the parent can share. */
  function pickCelebration() {
    const ranked = [...rows].sort((a, b) => {
      const growA = a.standing === 'growing' ? 1 : 0
      const growB = b.standing === 'growing' ? 1 : 0
      return growB - growA || b.score - a.score
    })
    return ranked[0]
  }

  async function makeCard() {
    if (!child) return
    const best = pickCelebration()
    if (!best) return
    setCardNote('Making the card...')
    const pct = Math.round(best.score * 100)
    const line = best.standing === 'growing'
      ? `${child.name} has been practising ${best.label.toLowerCase()} with small good deeds at home. Well done!`
      : `${child.name} is working on ${best.label.toLowerCase()}, one small good deed at a time.`
    const blob = await drawCelebrationCard({ name: child.name, valueLabel: best.label, percent: pct, line })
    if (!blob) {
      setCardNote('The card could not be made on this device.')
      return
    }
    if (cardUrl) URL.revokeObjectURL(cardUrl)
    setCardBlob(blob)
    setCardUrl(URL.createObjectURL(blob))
    setCardNote('')
    useLog.getState().add(child.id, {
      at: new Date().toISOString(),
      role: 'Coach',
      text: `Made a celebration card for ${best.label} (${pct}%), the value that grew the most. Ready to share with the family.`,
      day: todayKey(),
    })
  }

  async function shareCard() {
    if (!child || !cardBlob) return
    const file = new File([cardBlob], `${child.name}-kanz-card.png`, { type: 'image/png' })
    const text = `${child.name} is growing in good values with Kanz AI!`
    const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean }
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], text, title: 'Kanz AI' })
        return
      } catch {
        /* cancelled */
      }
    }
    const link = document.createElement('a')
    link.href = cardUrl
    link.download = file.name
    link.click()
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener')
    setCardNote('The card was saved. Attach it in the WhatsApp chat that just opened.')
  }

  if (!open) {
    return (
      <ScreenShell tabs={false} className="parent-dash-screen parent-pin-screen">
        <button type="button" className="parent-inline-back" onClick={() => navigate('/')}>
          <span aria-hidden>←</span> Back
        </button>
        <div className="parent-pin-wrap">
          <PinPad title="Parent PIN" error={error} onDone={unlock} />
        </div>
      </ScreenShell>
    )
  }

  if (!child) return null

  const rewards = settings.realRewards ?? []
  const storyTitle = plan?.story?.title
  const storyLines = plan?.story?.pages?.map((page) => page.line) ?? []
  const about = storyAbout(storyTitle, child.name, storyLines)
  const acted = howTheyActed(child.name, Boolean(plan?.storyDone), plan?.quizScore ?? 0)
  const finishedDeeds = tasksToday.filter((task) => task.status === 'done').map((task) => task.title)
  const waitingDeeds = tasksToday.filter((task) => task.status === 'waiting').map((task) => task.title)
  const missionTitles = (plan?.missions ?? []).map((mission) => mission.title)
  const doneMissions = (plan?.missions ?? []).filter((mission) => plan?.done?.includes(mission.id)).map((mission) => mission.title)

  const tabs: { id: DashTab; label: string }[] = [
    { id: 'today', label: 'Today' },
    { id: 'growing', label: 'Growing' },
    { id: 'practice', label: 'Practice' },
    { id: 'reports', label: 'Reports and messages' },
    { id: 'settings', label: 'Settings' },
  ]

  return (
    <ScreenShell tabs={false} className="parent-dash-screen">
      <div className="parent-dash">
        <header className="parent-dash-head">
          <button
            type="button"
            className="parent-inline-back"
            onClick={() => { useSession.getState().lockParent(); navigate('/') }}
          >
            <span aria-hidden>←</span> Back
          </button>
          <div className="parent-dash-title">
            <p className="parent-dash-kicker">Parent dashboard</p>
            <h1>{child.name}</h1>
          </div>
          <Button variant="ghost" onClick={() => { useSession.getState().lockParent(); navigate('/') }}>Lock and leave</Button>
        </header>

        <div className="parent-tabs" role="tablist" aria-label="Parent dashboard">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={`parent-tab${tab === item.id ? ' on' : ''}`}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'growing' ? (
        <Card>
          <h3>How {child.name} is growing</h3>
          <div className="parent-legend">
            <span className="growing">Growing</span>
            <span className="steady">Steady</span>
            <span className="practice">Needs practice</span>
          </div>
          <div
            className="parent-chart"
            role="img"
            aria-label={`${child.name}'s values as one bar chart`}
          >
            <div className="parent-chart-rows">
              {rows.map((row) => {
                const pct = Math.round(Math.min(1, Math.max(0, row.score)) * 100)
                return (
                  <div className="parent-chart-row" key={row.id} title={`${row.label}: ${pct}% · ${STANDING_LABEL[row.standing]}`}>
                    <span className="parent-chart-name">{row.label}</span>
                    <div className="parent-chart-track">
                      <span className="parent-chart-levels" aria-hidden>
                        <i /><i /><i /><i /><i />
                      </span>
                      <span className={`parent-chart-fill ${row.standing}`} style={{ width: `${Math.max(pct, 2)}%` }} />
                    </div>
                    <span className="parent-chart-pct">{pct}%</span>
                  </div>
                )
              })}
            </div>
            <div className="parent-chart-axis" aria-hidden>
              <span />
              <span className="parent-chart-ticks">
                <span>0</span>
                <span>25</span>
                <span>50</span>
                <span>75</span>
                <span>100</span>
              </span>
              <span />
            </div>
          </div>
          <div className="parent-standings">
            {(['growing', 'steady', 'practice'] as const).map((key) => {
              const items = rows.filter((row) => row.standing === key)
              return (
                <section key={key} className={`parent-standing parent-standing--${key}`}>
                  <header>
                    <strong>{STANDING_LABEL[key]}</strong>
                    <span>{items.length}</span>
                  </header>
                  {items.length ? (
                    <ul>
                      {items.map((item) => (
                        <li key={item.id}>{item.label}</li>
                      ))}
                    </ul>
                  ) : (
                    <p>None yet</p>
                  )}
                </section>
              )
            })}
          </div>
        </Card>
        ) : null}

        {tab === 'growing' ? (
        <Card className="pd-card">
          <header className="pd-card-head">
            <span className="pd-icon" aria-hidden>🎉</span>
            <div>
              <h3>Celebrate with the family</h3>
              <p className="pd-lead">The Coach picks the value {child.name} grew in most and makes a card to share in the family WhatsApp group.</p>
            </div>
          </header>
          {cardUrl ? <img className="pd-card-preview" src={cardUrl} alt={`Celebration card for ${child.name}`} /> : null}
          <div className="pd-actions">
            <Button className="pd-btn" variant={cardUrl ? 'ghost' : 'gold'} onClick={() => { void makeCard() }}>{cardUrl ? 'Make it again' : 'Make a celebration card'}</Button>
            {cardUrl ? <Button className="pd-btn" variant="gold" onClick={() => { void shareCard() }}>{t('share_whatsapp')}</Button> : null}
          </div>
          {cardNote ? <p className="pd-note">{cardNote}</p> : null}
        </Card>
        ) : null}

        {tab === 'today' ? (
        <Card>
          <h3>Today&apos;s story</h3>
          <p className="parent-story-about">{about}</p>
          <h3>How {child.name} acted</h3>
          <p>{acted}</p>
          <h3>Little jobs at home</h3>
          <p>
            {finishedDeeds.length
              ? `Done: ${finishedDeeds.join(', ')}.`
              : 'None of today\'s little jobs are finished yet.'}
            {waitingDeeds.length ? ` Waiting for you to check: ${waitingDeeds.join(', ')}.` : ''}
          </p>
          <h3>Missions</h3>
          <p>
            {missionTitles.length
              ? `Today\'s jobs: ${missionTitles.join('; ')}.`
              : 'No missions were set for today.'}
            {doneMissions.length ? ` Finished: ${doneMissions.join('; ')}.` : missionTitles.length ? ' None finished yet.' : ''}
          </p>
        </Card>
        ) : null}

        {tab === 'today' ? (
        <Card className="pd-card">
          <header className="pd-card-head">
            <span className="pd-icon" aria-hidden>🧺</span>
            <div>
              <h3>{t('together')}</h3>
              <p className="pd-lead">A mission the whole family does together. Tick it when it is done.</p>
            </div>
          </header>
          {plan?.together ? (
            <div className="pd-row">
              <p className="pd-strong">{plan.together.icon} {plan.together.title}</p>
              <Button className="pd-btn" onClick={() => void completeMission(plan.together!.id, 'proud', undefined, true)}>{t('parent_tick')}</Button>
            </div>
          ) : <p>{t('empty_missions')}</p>}
        </Card>
        ) : null}

        {tab === 'practice' ? (
        <Card>
          <h3>Values that need practice</h3>
          <p>Pick the values to work on, and write how. The story creator uses this note.</p>
          <div className="parent-chips">
            {VALUES.map((id) => (
              <button
                key={id}
                type="button"
                className={`parent-chip${practiceValues.includes(id) ? ' on' : ''}`}
                onClick={() => togglePractice(id)}
              >
                {t(`val_${id}`)}
              </button>
            ))}
          </div>
          <textarea
            className="field"
            value={practiceHow}
            placeholder="How should we practice this? For example: he would not share his snack with his brother at home."
            onChange={(event) => { setPracticeSaved(false); setPracticeHow(event.target.value) }}
          />
          <div className="row">
            <Button disabled={practiceValues.length < 1 || !practiceHow.trim()} onClick={() => void savePractice()}>Save for the story</Button>
            <Button variant="gold" onClick={() => void openTodaysStory()}>Play today's story</Button>
          </div>
          {practiceSaved ? <p>Saved. The graph marks those values as needing practice, and the story creator can read the note.</p> : null}
          {practiceSaved && readyStory ? (
            <div className="pd-ready-story">
              <p className="pd-strong">📖 Ready now: {readyStory.title}</p>
              <p className="pd-lead">A story about {t(`val_${readyStory.value as ValueId}`).toLowerCase()} that {child.name} can play right away. The writers&apos; room is also writing a new story from your note. It will be in Today&apos;s story in a few minutes.</p>
              <Button variant="gold" className="pd-btn" onClick={() => navigate(`/stories/${encodeURIComponent(readyStory.id)}`)}>Play {readyStory.title}</Button>
            </div>
          ) : null}
        </Card>
        ) : null}

        {tab === 'practice' ? (
        <div className="pd-grid">
          <Card className="pd-card">
            <header className="pd-card-head">
              <span className="pd-icon" aria-hidden>✏️</span>
              <div>
                <h3>{t('custom_mission')}</h3>
                <p className="pd-lead">Add your own good deed. It joins {child.name}&apos;s missions.</p>
              </div>
            </header>
            <input className="field" value={title} placeholder={t('custom_title')} onChange={(event) => setTitle(event.target.value)} />
            <select className="field" value={value} onChange={(event) => setValue(event.target.value)}>
              {VALUES.map((item) => <option key={item} value={item}>{t(`val_${item}`)}</option>)}
            </select>
            <Button className="pd-btn" disabled={!title.trim()} onClick={() => { addCustomMission(title, value); setTitle('') }}>{t('add')}</Button>
          </Card>
          <Card className="pd-card">
            <header className="pd-card-head">
              <span className="pd-icon" aria-hidden>💬</span>
              <div>
                <h3>{t('tell_agent')}</h3>
                <p className="pd-lead">Tell the agents anything about {child.name}. They read it before planning.</p>
              </div>
            </header>
            <textarea className="field" value={note} placeholder={t('tell_placeholder')} onChange={(event) => setNote(event.target.value)} />
            <Button className="pd-btn" disabled={!note.trim()} onClick={() => { void tellAgent(note); setSent(true); setNote('') }}>{t('save')}</Button>
            {sent ? <p className="pd-note ok">{t('tell_sent')}</p> : null}
          </Card>
        </div>
        ) : null}

        {tab === 'reports' ? (
        <div className="pd-grid">
          <Card className="pd-card">
            <header className="pd-card-head">
              <span className="pd-icon" aria-hidden>📄</span>
              <div>
                <h3>{t('weekly_report')}</h3>
                <p className="pd-lead">A one-page PDF of {child.name}&apos;s week: values, missions, stories, prayers and screen time.</p>
              </div>
            </header>
            <div className="pd-actions">
              <Button className="pd-btn" onClick={() => { void downloadPdf() }}>{t('download_report')}</Button>
              <Button className="pd-btn" variant="ghost" onClick={() => { void sharePdf() }}>{t('share_whatsapp')}</Button>
            </div>
            {reportNote ? <p className="pd-note bad">{reportNote}</p> : null}
          </Card>

          <Card className="pd-card">
            <header className="pd-card-head">
              <span className="pd-icon" aria-hidden>✉️</span>
              <div>
                <h3>{t('email_parent')}</h3>
                <span className={`pd-pill ${emailConnected ? 'on' : 'off'}`}>{emailConnected ? t('email_connected') : t('email_not_connected')}</span>
                <p className="pd-lead">{t('email_lead', { name: child.name })}</p>
              </div>
            </header>
            {emailConnected ? (
              <>
                <div className="pd-actions">
                  <Button className="pd-btn" variant="gold" disabled={emailBusy} onClick={() => { void sendEmail('today') }}>{t('email_today')}</Button>
                  <Button className="pd-btn" variant="ghost" disabled={emailBusy} onClick={() => { void sendEmail('test') }}>{t('email_test')}</Button>
                </div>
                <button type="button" className="pd-link" onClick={() => { void disconnectEmail() }}>{t('email_disconnect')}</button>
              </>
            ) : (
              <>
                <input className="field" type="email" autoComplete="email" inputMode="email" placeholder={t('email_placeholder')} value={emailAddress} onChange={(event) => setEmailAddress(event.target.value)} />
                <label className="pd-check">
                  <input type="checkbox" checked={emailConsent} onChange={(event) => setEmailConsent(event.target.checked)} />
                  <span>{t('email_consent')}</span>
                </label>
                <Button className="pd-btn" disabled={!emailConsent || !emailAddress.includes('@')} onClick={() => { void saveEmail() }}>{t('email_save')}</Button>
              </>
            )}
            {emailNote ? <p className={`pd-note ${emailTone}`} role="status">{emailNote}</p> : null}
          </Card>

          <Card className="pd-card">
            <header className="pd-card-head">
              <span className="pd-icon" aria-hidden>📱</span>
              <div>
                <h3>Other ways to reach parents</h3>
                <p className="pd-lead">Built in, and switched on when they are available.</p>
              </div>
            </header>
            <div className="pd-channel">
              <strong>{t('telegram_parent')}</strong>
              {settings.city === 'dubai' || settings.city === 'abu_dhabi' ? (
                tgConnected ? (
                  <div className="pd-channel-end">
                    <span className="pd-pill on">{t('telegram_connected')}</span>
                    <button type="button" className="pd-link" onClick={() => { void disconnectTelegram() }}>{t('telegram_disconnect')}</button>
                  </div>
                ) : (
                  <div className="pd-channel-end">
                    <label className="pd-check">
                      <input type="checkbox" checked={tgConsent} onChange={(event) => setTgConsent(event.target.checked)} />
                      <span>{t('telegram_consent')}</span>
                    </label>
                    <Button className="pd-btn pd-btn-small" disabled={!tgConsent} onClick={() => { void connectTelegram() }}>{t('telegram_connect')}</Button>
                  </div>
                )
              ) : <span className="pd-pill off">{t('telegram_pakistan')}</span>}
            </div>
            {tgNote && (settings.city === 'dubai' || settings.city === 'abu_dhabi') ? <p className="pd-note">{tgNote}</p> : null}
            <div className="pd-channel">
              <strong>{t('whatsapp_parent')}</strong>
              {waDry ? <span className="pd-pill wait">{t('whatsapp_coming_soon')}</span> : (
                <div className="pd-channel-end">
                  <input className="field" inputMode="tel" autoComplete="tel" placeholder={t('whatsapp_placeholder')} value={waNumber} onChange={(event) => setWaNumber(event.target.value)} />
                  <label className="pd-check">
                    <input type="checkbox" checked={waConsent} onChange={(event) => setWaConsent(event.target.checked)} />
                    <span>{t('whatsapp_consent')}</span>
                  </label>
                  <Button className="pd-btn pd-btn-small" disabled={!waConsent || waNumber.trim().length < 8} onClick={() => { void saveWhatsApp() }}>{t('whatsapp_save')}</Button>
                </div>
              )}
            </div>
            {waNote ? <p className="pd-note">{waNote}</p> : null}
          </Card>
        </div>
        ) : null}

        {tab === 'settings' ? (
        <div className="pd-grid">
          <Card className="pd-card pd-card-wide">
            <header className="pd-card-head">
              <span className="pd-icon" aria-hidden>⏱️</span>
              <div>
                <h3>{t('screen_time')}</h3>
                <p className="pd-lead">Choose a daily limit. When it is reached, Zuzu shows a calm rest screen, and only your PIN can add more time.</p>
              </div>
            </header>
            <div className="pd-segment" role="radiogroup" aria-label={t('screen_time')}>
              {[0, 20, 30, 45, 60, 90].map((minutes) => {
                const current = [0, 20, 30, 45, 60, 90].includes(settings.screenLimitMin) ? settings.screenLimitMin : 0
                return (
                  <button
                    key={minutes}
                    type="button"
                    role="radio"
                    aria-checked={current === minutes}
                    className={current === minutes ? 'on' : ''}
                    onClick={() => useSettings.getState().setScreenLimit(minutes)}
                  >
                    {minutes === 0 ? t('screen_off') : t('screen_minutes', { n: minutes })}
                  </button>
                )
              })}
            </div>
            {(() => {
              const used = Math.floor(settings.screenUsedSec / 60)
              const limitMin = settings.screenLimitMin
              const pct = limitMin > 0 ? Math.min(100, Math.round((used / limitMin) * 100)) : 0
              return (
                <div className="pd-usage">
                  <div className="pd-usage-top">
                    <span>{t('screen_used', { n: used })}</span>
                    <span>{limitMin > 0 ? `${Math.max(0, limitMin - used)} min left` : 'No limit set'}</span>
                  </div>
                  <div className="pd-usage-bar" aria-hidden><i style={{ width: `${limitMin > 0 ? pct : 0}%` }} /></div>
                </div>
              )
            })()}
            <div className="pd-toggle-row">
              <div>
                <strong>{t('games_toggle')}</strong>
                <p className="pd-lead">Turn games off on school nights. Missions and stories still work.</p>
              </div>
              <button type="button" role="switch" aria-checked={settings.gamesOn} className={`pd-switch${settings.gamesOn ? ' on' : ''}`} onClick={() => useSettings.getState().setGamesOn(!settings.gamesOn)}>
                <span />
              </button>
            </div>
          </Card>

          <Card className="pd-card">
            <header className="pd-card-head">
              <span className="pd-icon" aria-hidden>🕌</span>
              <div>
                <h3>Prayer and language</h3>
                <p className="pd-lead">Prayer reminders use the city chosen in the app.</p>
              </div>
            </header>
            <div className="pd-toggle-row">
              <strong>{t('notifications')}</strong>
              <button type="button" role="switch" aria-checked={settings.notifications} className={`pd-switch${settings.notifications ? ' on' : ''}`} onClick={() => {
                const next = !settings.notifications
                useSettings.getState().setNotifications(next)
                if (next && typeof Notification !== 'undefined') void Notification.requestPermission()
              }}>
                <span />
              </button>
            </div>
            <div className="pd-segment">
              {(['en', 'ur', 'roman'] as Lang[]).map((code) => (
                <button key={code} type="button" className={lang === code ? 'on' : ''} onClick={() => { useProfile.getState().setLanguage(code); applyLang(code) }}>{t(`lang_${code}`)}</button>
              ))}
            </div>
          </Card>

          <Card className="pd-card">
            <header className="pd-card-head">
              <span className="pd-icon" aria-hidden>🎁</span>
              <div>
                <h3>{t('real_rewards')}</h3>
                <p className="pd-lead">Real-life treats {child.name} can earn with coins. {child.name} has {bag?.coins ?? 0} coins.</p>
              </div>
            </header>
            <ul className="pd-list">
              {rewards.map((reward) => {
                const done = bag?.redeemed?.includes(reward.id)
                const can = Boolean(bag && bag.coins >= reward.cost && !done)
                return (
                  <li key={reward.id}>
                    <span>{reward.title}</span>
                    <span className="pd-cost">{reward.cost} coins</span>
                    {done ? <span className="pd-pill on">{t('redeemed')}</span> : (
                      <button type="button" className="pd-link" disabled={!can} onClick={() => {
                        if (!bag || !can) return
                        useRewards.getState().write(activeId, { ...bag, coins: bag.coins - reward.cost, redeemed: [...bag.redeemed, reward.id] })
                      }}>{t('redeem')}</button>
                    )}
                  </li>
                )
              })}
            </ul>
            <div className="pd-inline">
              <input className="field" value={rewardTitle} aria-label="Reward" onChange={(event) => setRewardTitle(event.target.value)} />
              <input className="field pd-num" inputMode="numeric" aria-label="Coins" value={rewardCost} onChange={(event) => setRewardCost(Number(event.target.value) || 0)} />
              <Button className="pd-btn pd-btn-small" disabled={!rewardTitle.trim() || rewardCost <= 0} onClick={() => useSettings.getState().setRewards([...rewards, { id: uid('reward'), title: rewardTitle.trim(), cost: rewardCost }])}>{t('add')}</Button>
            </div>
          </Card>

          <Card className="pd-card">
            <header className="pd-card-head">
              <span className="pd-icon" aria-hidden>👧</span>
              <div>
                <h3>{t('add_child')}</h3>
                <p className="pd-lead">Each child gets their own plan, values and reports.</p>
              </div>
            </header>
            <input className="field" value={childName} placeholder="Child's name" onChange={(event) => setChildName(event.target.value)} />
            <div className="pd-segment">
              <button type="button" className={hero === 'yusuf' ? 'on' : ''} onClick={() => setHero('yusuf')}>{t('boy')}</button>
              <button type="button" className={hero === 'mariyam' ? 'on' : ''} onClick={() => setHero('mariyam')}>{t('girl')}</button>
            </div>
            <select className="field" value={age} onChange={(event) => setAge(event.target.value as AgeGroup)}>
              {(['5-6', '7-8', '9-10', '11-12'] as AgeGroup[]).map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
            <Button className="pd-btn" disabled={!childName.trim()} onClick={() => {
              if (!childName.trim()) return
              useProfile.getState().addChild({
                id: uid('child'),
                name: childName.trim(),
                hero,
                ageGroup: age,
                family: child.family,
                animals: child.animals,
                goalMinutes: child.goalMinutes,
                focusValues: child.focusValues ?? [],
                valueScores: {},
                created: new Date().toISOString(),
                parentMessage: null,
                customMissions: [],
              })
              setChildName('')
            }}>{t('add_child')}</Button>
          </Card>

          <Card className="pd-card pd-card-wide pd-card-tools">
            <header className="pd-card-head">
              <span className="pd-icon" aria-hidden>🧠</span>
              <div>
                <h3>See the agents work</h3>
                <p className="pd-lead">Demo mode fills a whole week so you can see the agents plan, check and learn. Agent thinking shows every decision in plain words.</p>
              </div>
            </header>
            <div className="pd-actions">
              <Button className="pd-btn" onClick={() => { void runDemo().then(() => navigate('/thinking')) }}>{t('demo_mode')}</Button>
              <Button className="pd-btn" variant="ghost" onClick={() => navigate('/thinking')}>{t('thinking_title')}</Button>
            </div>
          </Card>
        </div>
        ) : null}
      </div>
    </ScreenShell>
  )
}

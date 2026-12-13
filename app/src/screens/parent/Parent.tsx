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
import { uid, todayKey } from '../../lib/date'
import { loadStore } from '../../lib/dailyTasks/storage'
import { DEFAULT_TASKS } from '../../lib/dailyTasks/types'
import { addCustomMission, completeMission, plansThisWeek, runDemo, tellAgent } from '../../logic/engine'
import { fetchChannels, fetchReport, fetchReportPdf, postEmailContact, postEmailDisconnect, postEmailTest, postEmailToday, postTelegramDisconnect, postTelegramLink, postWhatsAppContact } from '../../agent/client'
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

type DashTab = 'growing' | 'today' | 'practice' | 'tools'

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

  async function sendTestEmail() {
    if (!child) return
    const ok = await postEmailTest(child.id)
    setEmailNote(ok ? t('email_sent') : t('email_failed'))
  }

  async function sendTodayEmail() {
    if (!child) return
    const ok = await postEmailToday(child.id)
    setEmailNote(ok ? t('email_sent') : t('email_failed'))
  }

  async function downloadPdf() {
    if (!child) return
    const blob = await fetchReportPdf(child.id)
    if (!blob) {
      setWaNote(t('report_failed'))
      return
    }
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
    { id: 'tools', label: 'Tools' },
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
        </Card>
        ) : null}

        {tab === 'tools' ? (
        <div className="parent-more">
          <Card>
            <h3>{t('together')}</h3>
            {plan?.together ? (
              <>
                <p>{plan.together.icon} {plan.together.title}</p>
                <Button onClick={() => void completeMission(plan.together!.id, 'proud', undefined, true)}>{t('parent_tick')}</Button>
              </>
            ) : <p>{t('empty_missions')}</p>}
          </Card>
          <Card>
            <h3>{t('custom_mission')}</h3>
            <input className="field" value={title} placeholder={t('custom_title')} onChange={(event) => setTitle(event.target.value)} />
            <select className="field" value={value} onChange={(event) => setValue(event.target.value)}>
              {VALUES.map((item) => <option key={item} value={item}>{t(`val_${item}`)}</option>)}
            </select>
            <Button onClick={() => { addCustomMission(title, value); setTitle('') }}>{t('add')}</Button>
          </Card>
          <Card>
            <h3>{t('tell_agent')}</h3>
            <textarea className="field" value={note} placeholder={t('tell_placeholder')} onChange={(event) => setNote(event.target.value)} />
            <Button onClick={() => { void tellAgent(note); setSent(true); setNote('') }}>{t('save')}</Button>
            {sent ? <p>{t('tell_sent')}</p> : null}
          </Card>
          <Card>
            <h3>{t('real_rewards')}</h3>
            {rewards.map((reward) => (
              <p key={reward.id}>{reward.title} · {reward.cost} {bag?.redeemed?.includes(reward.id) ? t('redeemed') : ''}</p>
            ))}
            <input className="field" value={rewardTitle} onChange={(event) => setRewardTitle(event.target.value)} />
            <input className="field" inputMode="numeric" value={rewardCost} onChange={(event) => setRewardCost(Number(event.target.value) || 0)} />
            <Button onClick={() => useSettings.getState().setRewards([...rewards, { id: uid('reward'), title: rewardTitle, cost: rewardCost }])}>{t('add')}</Button>
            <Button variant="gold" onClick={() => {
              const reward = rewards[0]
              if (!reward || !bag || bag.coins < reward.cost || bag.redeemed?.includes(reward.id)) return
              useRewards.getState().write(activeId, { ...bag, coins: bag.coins - reward.cost, redeemed: [...bag.redeemed, reward.id] })
            }}>{t('redeem')}</Button>
          </Card>
          <Card>
            <h3>{t('weekly_report')}</h3>
            <div className="row">
              <Button onClick={() => { void downloadPdf() }}>{t('download_report')}</Button>
              <Button variant="ghost" onClick={() => { void sharePdf() }}>{t('share_whatsapp')}</Button>
            </div>
            <h3>{t('email_parent')}</h3>
            {emailConnected ? (
              <>
                <p>{t('email_connected')}</p>
                <div className="row">
                  <Button onClick={() => { void sendTestEmail() }}>{t('email_test')}</Button>
                  <Button variant="gold" onClick={() => { void sendTodayEmail() }}>{t('email_today')}</Button>
                </div>
                <Button variant="ghost" onClick={() => { void disconnectEmail() }}>{t('email_disconnect')}</Button>
              </>
            ) : (
              <>
                <input className="field" type="email" autoComplete="email" inputMode="email" placeholder={t('email_placeholder')} value={emailAddress} onChange={(event) => setEmailAddress(event.target.value)} />
                <label className="tiny">
                  <input type="checkbox" checked={emailConsent} onChange={(event) => setEmailConsent(event.target.checked)} /> {t('email_consent')}
                </label>
                <Button disabled={!emailConsent || !emailAddress.includes('@')} onClick={() => { void saveEmail() }}>{t('email_save')}</Button>
              </>
            )}
            {emailNote ? <p className="tiny">{emailNote}</p> : null}
            <h3>{t('telegram_parent')}</h3>
            {settings.city === 'dubai' || settings.city === 'abu_dhabi' ? (
              tgConnected ? (
                <>
                  <p>{t('telegram_connected')}</p>
                  <Button variant="ghost" onClick={() => { void disconnectTelegram() }}>{t('telegram_disconnect')}</Button>
                </>
              ) : (
                <>
                  <label className="tiny">
                    <input type="checkbox" checked={tgConsent} onChange={(event) => setTgConsent(event.target.checked)} /> {t('telegram_consent')}
                  </label>
                  <Button disabled={!tgConsent} onClick={() => { void connectTelegram() }}>{t('telegram_connect')}</Button>
                </>
              )
            ) : <p>{t('telegram_pakistan')}</p>}
            {tgNote && (settings.city === 'dubai' || settings.city === 'abu_dhabi') ? <p className="tiny">{tgNote}</p> : null}
            <h3>{t('whatsapp_parent')}</h3>
            {waDry ? <p>{t('whatsapp_coming_soon')}</p> : (
              <>
                <input className="field" inputMode="tel" autoComplete="tel" placeholder={t('whatsapp_placeholder')} value={waNumber} onChange={(event) => setWaNumber(event.target.value)} />
                <label className="tiny">
                  <input type="checkbox" checked={waConsent} onChange={(event) => setWaConsent(event.target.checked)} /> {t('whatsapp_consent')}
                </label>
                <Button disabled={!waConsent || waNumber.trim().length < 8} onClick={() => { void saveWhatsApp() }}>{t('whatsapp_save')}</Button>
              </>
            )}
            {waNote ? <p className="tiny">{waNote}</p> : null}
            <Button variant={settings.gamesOn ? 'gold' : 'ghost'} onClick={() => useSettings.getState().setGamesOn(!settings.gamesOn)}>{t('games_toggle')}</Button>
            <label className="tiny" htmlFor="screen-limit">{t('screen_time')}</label>
            <select
              id="screen-limit"
              className="field"
              value={[0, 20, 30, 45, 60, 90].includes(settings.screenLimitMin) ? settings.screenLimitMin : 0}
              onChange={(event) => useSettings.getState().setScreenLimit(Number(event.target.value) || 0)}
            >
              <option value={0}>{t('screen_off')}</option>
              <option value={20}>{t('screen_minutes', { n: 20 })}</option>
              <option value={30}>{t('screen_minutes', { n: 30 })}</option>
              <option value={45}>{t('screen_minutes', { n: 45 })}</option>
              <option value={60}>{t('screen_minutes', { n: 60 })}</option>
              <option value={90}>{t('screen_minutes', { n: 90 })}</option>
            </select>
            <p className="tiny">{t('screen_used', { n: Math.floor(settings.screenUsedSec / 60) })}</p>
            <Button variant={settings.notifications ? 'gold' : 'ghost'} onClick={() => {
              const next = !settings.notifications
              useSettings.getState().setNotifications(next)
              if (next && typeof Notification !== 'undefined') void Notification.requestPermission()
            }}>{t('notifications')}</Button>
          </Card>
          <div className="row">
            {(['en', 'ur', 'roman'] as Lang[]).map((code) => (
              <Button key={code} variant={lang === code ? 'gold' : 'ghost'} onClick={() => { useProfile.getState().setLanguage(code); applyLang(code) }}>{t(`lang_${code}`)}</Button>
            ))}
          </div>
          <Card>
            <h3>{t('add_child')}</h3>
            <input className="field" value={childName} placeholder={t('name_placeholder')} onChange={(event) => setChildName(event.target.value)} />
            <div className="grid-2">
              <Button variant={hero === 'yusuf' ? 'gold' : 'ghost'} onClick={() => setHero('yusuf')}>{t('boy')}</Button>
              <Button variant={hero === 'mariyam' ? 'gold' : 'ghost'} onClick={() => setHero('mariyam')}>{t('girl')}</Button>
            </div>
            <select className="field" value={age} onChange={(event) => setAge(event.target.value as AgeGroup)}>
              {(['5-6', '7-8', '9-10', '11-12'] as AgeGroup[]).map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
            <Button onClick={() => {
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
          <Button onClick={() => { void runDemo().then(() => navigate('/thinking')) }}>{t('demo_mode')}</Button>
          <Button variant="ghost" onClick={() => navigate('/thinking')}>{t('thinking_title')}</Button>
        </div>
        ) : null}
      </div>
    </ScreenShell>
  )
}

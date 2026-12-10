import './parent.css'
import {
  AGENT_API_BASE,
  parentApi,
  type ChildProfile,
  type DailyReport,
  type DraftProfile,
  type NotificationItem,
  type ParentAccount,
  type ParentHadith,
  type WeeklyReport,
  type TodayTaskResponse,
  type PhotoMeta,
} from './api'

type Tab = 'today' | 'interview' | 'mission' | 'weekly' | 'profile'

const root = document.querySelector('#parent-app') as HTMLElement
const LS_PARENT = 'kanz_parent_session'
const LS_PLAY_CHILD = 'kanz_play_child'

type Session = { parent: ParentAccount; pin?: string }

let session: Session | null = loadSession()
let meta: Awaited<ReturnType<typeof parentApi.meta>> | null = null
let children: ChildProfile[] = []
let selectedId: string | null = null
let tab: Tab = 'today'
let error = ''
let busy = false
let notifs: NotificationItem[] = []
let unread = 0
let notifOpen = false
let daily: DailyReport | null = null
let weekly: WeeklyReport | null = null
let draftEdit: DraftProfile | null = null
let interviewMessages: Array<{ role: string; content: string }> = []
let todayTask: TodayTaskResponse | null = null
let photos: PhotoMeta[] = []
let lastCheckNote = ''
let missionDoneLocal = false

function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(LS_PARENT)
    if (!raw) return null
    return JSON.parse(raw) as Session
  } catch {
    return null
  }
}

function saveSession(s: Session | null) {
  if (!s) localStorage.removeItem(LS_PARENT)
  else localStorage.setItem(LS_PARENT, JSON.stringify(s))
  session = s
}

function esc(s: string) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function verifiedHadith(h: ParentHadith | null | undefined): ParentHadith | null {
  if (!h) return null
  // Never show explicitly unverified; game only surfaces bank-verified text.
  if (h.verified === false) return null
  if (!h.arabic?.trim() || !h.english?.trim()) return null
  return h
}

function storyTitle(report: DailyReport | null): string {
  if (!report) return ''
  return (
    report.story_title ||
    report.episode?.title ||
    report.played?.[0] ||
    ''
  )
}

function valuePractised(report: DailyReport | null): string {
  if (!report) return ''
  return (
    report.value_label ||
    report.value_practised ||
    report.episode?.value_label ||
    report.episode?.value ||
    report.value_changes?.[0]?.label ||
    ''
  )
}

function whatHappenedLines(report: DailyReport | null): string[] {
  if (!report) return []
  const lines: string[] = []
  if (report.what_happened?.length) {
    for (const line of report.what_happened) {
      if (line?.trim()) lines.push(line.trim())
    }
  } else {
    const choice = report.episode?.choice || report.choices?.[0]
    if (choice) lines.push(`They chose: ${choice}`)
    const best = report.best_moment || report.episode?.best_moment
    if (best) lines.push(`Best moment: ${best}`)
    for (const c of report.choices || []) {
      if (c && c !== choice && lines.length < 5) lines.push(c)
    }
    for (const v of report.value_changes || []) {
      if (v.reason && lines.length < 5) lines.push(v.reason)
    }
  }
  return lines.slice(0, 5)
}

function reflectionQuestion(report: DailyReport | null): string {
  if (!report) return ''
  return report.reflection_question || report.episode?.reflection_question || ''
}

function parentNote(report: DailyReport | null): string {
  if (!report) return ''
  return report.parent_note || report.episode?.parent_note || report.suggestion || ''
}

function reportHadith(report: DailyReport | null): ParentHadith | null {
  if (!report) return null
  return verifiedHadith(report.hadith) || verifiedHadith(report.episode?.hadith)
}

function hasEpisodeReport(report: DailyReport | null): boolean {
  if (!report) return false
  return Boolean(
    storyTitle(report) ||
      whatHappenedLines(report).length ||
      reflectionQuestion(report) ||
      parentNote(report) ||
      reportHadith(report) ||
      (report.played && report.played.length) ||
      (report.choices && report.choices.length),
  )
}

function missionTitle(): string {
  if (todayTask?.title) return todayTask.title
  const fromReport = daily?.real_life_tasks?.[0]?.task
  if (fromReport) return String(fromReport)
  return ''
}

function missionInstruction(): string {
  if (todayTask?.instruction) return todayTask.instruction
  return ''
}

function isMissionTicked(): boolean {
  if (missionDoneLocal) return true
  const status = String(todayTask?.status || '')
  if (status === 'done' || status === 'confirmed' || status === 'probably_done') return true
  if (daily?.real_life_tasks?.some((t) => t.done)) return true
  return false
}

async function refreshAccount() {
  if (!session) return
  const data = await parentApi.account(session.parent.parent_id)
  session.parent = data.parent
  children = data.children
  if (!selectedId && children[0]) selectedId = children[0].child_id
  if (selectedId && !children.find((c) => c.child_id === selectedId)) {
    selectedId = children[0]?.child_id ?? null
  }
  if (selectedId) localStorage.setItem(LS_PLAY_CHILD, selectedId)
  const n = await parentApi.notifications(session.parent.parent_id)
  notifs = n.items
  unread = n.unread
}

async function loadSelectedExtras() {
  if (!selectedId) {
    daily = null
    weekly = null
    interviewMessages = []
    draftEdit = null
    todayTask = null
    photos = []
    missionDoneLocal = false
    return
  }
  missionDoneLocal = false
  const iv = await parentApi.interview(selectedId)
  interviewMessages = iv.interview.messages || []
  draftEdit = iv.interview.draft_profile || null
  if (iv.child.profile_confirmed) {
    draftEdit = {
      goals: iv.child.goals || [],
      weak_values: iv.child.weak_values || [],
      interests: iv.child.interests || [],
      avoid: iv.child.avoid || [],
      struggles: iv.child.struggles || [],
      routine: iv.child.routine || '',
    }
  }
  try {
    daily = await parentApi.dailyReport(selectedId)
  } catch {
    daily = null
  }
  try {
    weekly = await parentApi.weeklyReport(selectedId)
  } catch {
    weekly = null
  }
  try {
    todayTask = await parentApi.todayTask(selectedId)
  } catch {
    todayTask = null
  }
  try {
    photos = (await parentApi.listPhotos(selectedId)).photos || []
  } catch {
    photos = []
  }
}

function render() {
  if (!session) {
    root.innerHTML = `
      <header class="parent-top">
        <div>
          <p class="eyebrow">For parents</p>
          <h1 class="brand">Kanz ul Akhlaq <span>كنز الأخلاق</span></h1>
          <p class="sub">A calm look at today’s story — no music, just the heart of it.</p>
        </div>
      </header>
      <section class="panel sign-in">
        <h2>Sign in</h2>
        <p class="muted">Your name and a 4-digit PIN. New names create an account on this device’s agent.</p>
        <form id="signin-form" class="row">
          <div class="field"><label>Parent name</label><input name="name" required maxlength="80" placeholder="Ammi Fatima" /></div>
          <div class="field"><label>4-digit PIN</label><input name="pin" required pattern="\\d{4}" maxlength="4" inputmode="numeric" placeholder="1234" /></div>
          <button class="btn" type="submit" ${busy ? 'disabled' : ''}>Continue</button>
        </form>
        ${error ? `<p class="error">${esc(error)}</p>` : ''}
      </section>`
    bindSignIn()
    return
  }

  const child = children.find((c) => c.child_id === selectedId) || null

  root.innerHTML = `
    <header class="parent-top">
      <div>
        <h1 class="brand">Kanz ul Akhlaq <span>كنز الأخلاق</span></h1>
        <p class="sub">Assalamu alaikum, ${esc(session.parent.name)}</p>
      </div>
      <div class="top-actions">
        <div class="bell-wrap">
          <button class="bell" id="btn-bell" title="Notifications" type="button" aria-label="Notifications">✉</button>
          ${unread ? `<span class="badge">${unread}</span>` : ''}
          ${notifOpen ? renderNotifs() : ''}
        </div>
        <button class="btn secondary" id="btn-signout" type="button">Sign out</button>
      </div>
    </header>

    <section class="panel children-panel">
      <h2 class="sr-only">Children</h2>
      <div class="child-list" id="child-list">
        ${
          children.length
            ? children
                .map(
                  (c) => `
          <button type="button" class="child-card ${c.child_id === selectedId ? 'active' : ''}" data-id="${esc(c.child_id)}">
            <div>
              <strong>${esc(c.name)}</strong>
              <span class="muted">Age ${c.age} · ${c.interview_complete ? (c.profile_confirmed ? 'Ready' : 'Confirm profile') : 'Interview needed'}</span>
            </div>
          </button>`
                )
                .join('')
            : `<p class="muted">Add your first child to begin.</p>`
        }
      </div>
      <details class="add-child">
        <summary>Add a child</summary>
        <form id="add-child" class="row" style="margin-top:10px">
          <div class="field"><label>Name</label><input name="name" required /></div>
          <div class="field"><label>Age</label><input name="age" type="number" min="4" max="14" value="8" required /></div>
          <div class="field"><label>Hero</label>
            <select name="hero">${(meta?.heroes || ['Yusuf', 'Mariyam']).map((h) => `<option>${esc(h)}</option>`).join('')}</select>
          </div>
          <div class="field" style="flex-basis:100%">
            <label>Family in the game</label>
            <div class="chips" id="family-chips">
              ${(meta?.family_options || []).map((f) => `<button type="button" class="chip" data-fam="${esc(f)}">${esc(f)}</button>`).join('')}
            </div>
          </div>
          <button class="btn" type="submit">Save child</button>
        </form>
      </details>
      ${error ? `<p class="error">${esc(error)}</p>` : ''}
    </section>

    ${
      child
        ? `
    <nav class="tabs" aria-label="Parent sections">
      ${(['today', 'interview', 'mission', 'weekly', 'profile'] as Tab[])
        .map((t) => `<button type="button" class="tab ${tab === t ? 'on' : ''}" data-tab="${t}">${tabLabel(t)}</button>`)
        .join('')}
    </nav>
    <div id="tab-panel">
      ${renderTab(child)}
    </div>`
        : ''
    }
  `

  bindApp()
}

function tabLabel(t: Tab) {
  return {
    today: 'Today',
    interview: 'Interview',
    mission: 'Mission',
    weekly: 'Week',
    profile: 'Profile',
  }[t]
}

function renderNotifs() {
  if (!notifs.length) {
    return `<div class="notif-panel"><div class="notif-item"><span class="muted">No notifications yet.</span></div></div>`
  }
  return `<div class="notif-panel">${notifs
    .map(
      (n) => `
    <button type="button" class="notif-item ${n.read ? '' : 'unread'}" data-note="${esc(n.id)}">
      <strong>${esc(n.title)}</strong>
      <span class="muted">${esc(n.body)}</span>
      ${
        n.description
          ? `<span class="muted">Agent: ${esc(n.description)}</span>`
          : ''
      }
      ${
        n.photo_id
          ? `<img src="${esc(parentApi.photoUrl(n.photo_id))}" alt="" class="notif-photo" />`
          : ''
      }
    </button>`
    )
    .join('')}</div>`
}

function renderTab(child: ChildProfile) {
  if (tab === 'today') return renderToday(child)
  if (tab === 'interview') return renderInterview(child)
  if (tab === 'mission') return renderMission(child)
  if (tab === 'weekly') return renderWeekly(child)
  return renderProfile(child)
}

function renderValueBars(): string {
  if (!weekly?.chart || !Object.keys(weekly.chart).length) {
    return `<p class="muted soft-line">Weekly value bars appear after a few days of play.</p>`
  }
  const rows = Object.entries(weekly.chart).map(([key, points]) => {
    const last = points[points.length - 1]?.score ?? 50
    const label =
      (weekly!.strongest.find((s) => s.value === key) || weekly!.weakest.find((s) => s.value === key))
        ?.label || key.replace(/_/g, ' ')
    return `
      <div class="value-bar" role="img" aria-label="${esc(label)} ${last} out of 100 this week">
        <div class="value-bar-meta">
          <span class="value-bar-label">${esc(label)}</span>
          <span class="value-bar-score">${last}</span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.max(0, Math.min(100, last))}%"></div></div>
      </div>`
  })
  return `<div class="value-bars">${rows.join('')}</div>`
}

function renderHadithBlock(h: ParentHadith): string {
  return `
    <section class="report-card hadith-card" aria-label="Hadith from today’s story">
      <p class="section-kicker">From today’s story</p>
      <p class="hadith-arabic" lang="ar" dir="rtl">${esc(h.arabic)}</p>
      <p class="hadith-english">${esc(h.english)}</p>
      <p class="hadith-ref">${esc(h.reference || '')}</p>
    </section>`
}

function renderEmptyToday(child: ChildProfile): string {
  return `
    <section class="report-shell empty-state">
      <div class="empty-art" aria-hidden="true"></div>
      <h2 class="empty-title">No story report yet</h2>
      <p class="empty-copy">
        When ${esc(child.name)} finishes today’s episode, you’ll see the choice they made,
        a dinner question, and a tiny home mission — all here, quietly.
      </p>
      <p class="muted">Open the game, play a story, then refresh this page.</p>
    </section>`
}

function renderToday(child: ChildProfile) {
  if (!hasEpisodeReport(daily)) {
    return renderEmptyToday(child)
  }

  const title = storyTitle(daily) || 'Today’s story'
  const value = valuePractised(daily)
  const lines = whatHappenedLines(daily)
  const question = reflectionQuestion(daily)
  const note = parentNote(daily)
  const hadith = reportHadith(daily)
  const mission = missionTitle()
  const missionHint = missionInstruction()
  const ticked = isMissionTicked()

  return `
    <article class="report-shell">
      <header class="report-hero">
        <p class="eyebrow">${esc(daily?.date || 'Today')}</p>
        <h2 class="child-name">${esc(daily?.child_name || child.name)}</h2>
        <p class="story-title">${esc(title)}</p>
        ${
          value
            ? `<p class="value-pill">Value practised · <strong>${esc(value)}</strong></p>`
            : ''
        }
        <div class="week-progress">
          <p class="section-kicker">This week</p>
          ${renderValueBars()}
        </div>
      </header>

      <section class="report-card">
        <h3>What happened</h3>
        ${
          lines.length
            ? `<ul class="happen-list">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`
            : `<p class="muted">A short summary will appear after the episode ends.</p>`
        }
      </section>

      <section class="report-card dinner-card">
        <h3>Talk at dinner</h3>
        ${
          question
            ? `<p class="dinner-q">${esc(question)}</p>`
            : `<p class="muted">No reflection question for this episode.</p>`
        }
        ${note ? `<p class="parent-note">${esc(note)}</p>` : ''}
      </section>

      <section class="report-card mission-card">
        <h3>Try at home</h3>
        ${
          mission
            ? `
          <label class="mission-tick">
            <input type="checkbox" id="mission-tick" ${ticked ? 'checked' : ''} ${ticked ? 'disabled' : ''} />
            <span>
              <strong>${esc(mission)}</strong>
              ${missionHint ? `<span class="muted block">${esc(missionHint)}</span>` : ''}
              ${ticked ? `<span class="ok-line">Done — well done, family.</span>` : ''}
            </span>
          </label>`
            : `<p class="muted">No home mission yet. One appears with the day’s story.</p>`
        }
      </section>

      ${hadith ? renderHadithBlock(hadith) : ''}
    </article>
  `
}

function renderMission(child: ChildProfile) {
  const photosOn = !!child.photo_tasks_enabled
  const y = child.yesterday_task_done
  return `
    <section class="panel">
    <h2>Today’s real-life mission — ${esc(child.name)}</h2>
    <p class="muted">Safe home tasks under 15 minutes. Photo proof is <strong>${photosOn ? 'ON' : 'OFF'}</strong> (off by default).</p>
    <div class="row" style="margin-bottom:12px">
      <button class="btn ${photosOn ? 'secondary' : ''}" id="btn-photo-toggle" type="button">
        ${photosOn ? 'Turn photo tasks off' : 'Turn photo tasks on'}
      </button>
    </div>
    ${
      todayTask
        ? `
      <p><strong>${esc(todayTask.title)}</strong></p>
      <p class="muted">${esc(todayTask.asked_by)} asks · picture hint: ${esc(todayTask.picture_keyword)}</p>
      <p>${esc(todayTask.instruction)}</p>
      <p class="muted">Status: ${esc(String(todayTask.status || 'assigned'))}</p>
      ${
        photosOn
          ? `<form id="mission-photo-form" class="row">
              <div class="field"><label>Upload proof photo</label><input type="file" name="photo" accept="image/*" required /></div>
              <button class="btn" type="submit">Check photo</button>
            </form>`
          : `<p class="muted">Mark done without a photo, or switch photo tasks on.</p>
             <button class="btn secondary" id="btn-mark-done-no-photo" type="button">Mark done (no photo)</button>`
      }
      ${lastCheckNote ? `<p>${esc(lastCheckNote)}</p>` : ''}
      ${
        todayTask.status === 'probably_done' || todayTask.status === 'unclear'
          ? `<div class="row">
              <button class="btn" id="btn-confirm-yes" type="button">Confirm done</button>
              <button class="btn secondary" id="btn-confirm-no" type="button">Ask for another photo</button>
            </div>`
          : ''
      }`
        : `<p class="muted">No mission loaded.</p>`
    }
    ${
      y
        ? `<h3>Yesterday’s thank-you (for next story)</h3>
           <p>${esc(y.thank_you_line || y.title || '')}</p>`
        : ''
    }
    <h3>Photos (parent only)</h3>
    <p class="muted">Stored only on this agent · deletable · not shown in the game.</p>
    <div class="child-list">
      ${
        photos.length
          ? photos
              .map(
                (p) => `
        <div class="child-card" style="cursor:default">
          <div>
            <img src="${esc(parentApi.photoUrl(p.photo_id))}" alt="mission photo" class="mission-thumb" />
            <span class="muted">${esc(p.photo_id)} · ${esc(p.created_at || '')}</span>
          </div>
          <button type="button" class="btn secondary" data-del-photo="${esc(p.photo_id)}">Delete</button>
        </div>`
              )
              .join('')
          : `<p class="muted">No photos yet.</p>`
      }
    </div>
    </section>
  `
}

function renderInterview(child: ChildProfile) {
  const done = child.profile_confirmed
  return `
    <section class="panel">
    <h2>Parent interview — ${esc(child.name)}</h2>
    <p class="muted">${done ? 'Profile confirmed. A short check-in appears once a week.' : 'A short friendly chat so stories fit your child.'}</p>
    <div class="chat" id="chat">
      ${interviewMessages
        .map((m) => `<div class="bubble ${m.role === 'user' ? 'user' : 'assistant'}">${esc(m.content)}</div>`)
        .join('')}
    </div>
    ${
      draftEdit && !child.profile_confirmed
        ? `
      <h2>Confirm profile</h2>
      <form id="confirm-form">
        <div class="field"><label>Goals (comma-separated)</label><input name="goals" value="${esc(draftEdit.goals.join(', '))}" /></div>
        <div class="field"><label>Weak values</label><input name="weak_values" value="${esc(draftEdit.weak_values.join(', '))}" /></div>
        <div class="field"><label>Interests</label><input name="interests" value="${esc(draftEdit.interests.join(', '))}" /></div>
        <div class="field"><label>Avoid</label><input name="avoid" value="${esc(draftEdit.avoid.join(', '))}" /></div>
        <div class="field"><label>Struggles</label><input name="struggles" value="${esc(draftEdit.struggles.join(', '))}" /></div>
        <div class="field"><label>Routine</label><textarea name="routine">${esc(draftEdit.routine)}</textarea></div>
        <button class="btn" type="submit">Confirm profile</button>
      </form>`
        : ''
    }
    <form id="chat-form" class="row" style="margin-top:10px">
      <div class="field"><label>Your message</label><input name="message" placeholder="Honesty and sharing matter most…" ${busy ? 'disabled' : ''} /></div>
      <button class="btn" type="submit" ${busy ? 'disabled' : ''}>Send</button>
    </form>
    </section>
  `
}

function renderWeekly(child: ChildProfile) {
  if (!weekly) {
    return `
      <section class="panel">
      <h2>Weekly report</h2>
      <p class="muted">No weekly data yet.</p>
      <button class="btn" id="btn-seed" type="button">Generate past 6 days (demo)</button>
      </section>
    `
  }
  return `
    <section class="panel">
    <h2>Weekly report — ${esc(weekly.child_name)}</h2>
    <p class="muted">${esc(weekly.week_start)} → ${esc(weekly.week_end)}</p>
    <p>${esc(weekly.summary)}</p>
    <h3>Value chart</h3>
    <div class="chart">
      ${Object.entries(weekly.chart || {})
        .map(([key, points]) => {
          const last = points[points.length - 1]?.score ?? 50
          const label =
            (weekly.strongest.find((s) => s.value === key) || weekly.weakest.find((s) => s.value === key))
              ?.label || key.replace(/_/g, ' ')
          return `
          <div class="chart-row">
            <span>${esc(label)}</span>
            <div>
              <div class="spark">${points.map((p) => `<span style="height:${Math.max(4, p.score / 2)}%"></span>`).join('')}</div>
              <div class="bar-track"><div class="bar-fill" style="width:${last}%"></div></div>
            </div>
            <strong>${last}</strong>
          </div>`
        })
        .join('')}
    </div>
    <h3>Strongest</h3>
    <ul class="list-plain">${weekly.strongest.map((s) => `<li>${esc(s.label)} — ${s.score}/100</li>`).join('')}</ul>
    <h3>Needs practice</h3>
    <ul class="list-plain">${weekly.weakest.map((s) => `<li>${esc(s.label)} — ${s.score}/100</li>`).join('')}</ul>
    <h3>Your goals</h3>
    <ul class="list-plain">${
      weekly.goal_progress.length
        ? weekly.goal_progress.map((g) => `<li>${esc(g.note)}</li>`).join('')
        : '<li class="muted">No goals set yet.</li>'
    }</ul>
    <h3>Next week</h3>
    <p>${esc(weekly.next_week_plan?.suggestion || '')}</p>
    <p class="muted">${esc(weekly.next_week_plan?.home_tip || '')}</p>
    <div class="row">
      <a class="btn" href="${parentApi.weeklyPdfUrl(child.child_id)}" target="_blank" rel="noopener">Download PDF</a>
      <button class="btn secondary" id="btn-seed" type="button">Refresh demo week data</button>
    </div>
    </section>
  `
}

function renderProfile(child: ChildProfile) {
  return `
    <section class="panel">
    <h2>Profile — ${esc(child.name)}</h2>
    <p><strong>Hero:</strong> ${esc(child.hero)} · <strong>Age:</strong> ${child.age}</p>
    <p><strong>Family:</strong> ${esc((child.family_members || []).join(', ') || '—')}</p>
    <p><strong>Goals:</strong> ${esc((child.goals || []).join(', ') || '—')}</p>
    <p><strong>Weak values:</strong> ${esc((child.weak_values || []).join(', ') || '—')}</p>
    <p><strong>Interests:</strong> ${esc((child.interests || []).join(', ') || '—')}</p>
    <p><strong>Avoid:</strong> ${esc((child.avoid || []).join(', ') || '—')}</p>
    <p><strong>Struggles:</strong> ${esc((child.struggles || []).join(', ') || '—')}</p>
    <p><strong>Routine:</strong> ${esc(child.routine || '—')}</p>
    <p><strong>Photo tasks:</strong> ${child.photo_tasks_enabled ? 'ON' : 'OFF'}</p>
    <p><strong>Yesterday’s task fact:</strong> ${esc(child.yesterday_task_done?.thank_you_line || '—')}</p>
    </section>
  `
}

function bindSignIn() {
  const form = document.querySelector('#signin-form') as HTMLFormElement | null
  form?.addEventListener('submit', async (e) => {
    e.preventDefault()
    const fd = new FormData(form)
    const name = String(fd.get('name') || '')
    const pin = String(fd.get('pin') || '')
    error = ''
    busy = true
    render()
    try {
      const res = await parentApi.signIn(name, pin)
      saveSession({ parent: res.parent, pin })
      await refreshAccount()
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
    } finally {
      busy = false
      render()
    }
  })
}

function splitList(raw: string) {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

function bindApp() {
  document.querySelector('#btn-signout')?.addEventListener('click', () => {
    saveSession(null)
    children = []
    selectedId = null
    error = ''
    render()
  })

  document.querySelector('#btn-bell')?.addEventListener('click', () => {
    notifOpen = !notifOpen
    render()
  })

  document.querySelectorAll('[data-note]').forEach((el) => {
    el.addEventListener('click', async () => {
      const id = (el as HTMLElement).dataset.note
      if (!id || !session) return
      await parentApi.markRead(session.parent.parent_id, id)
      await refreshAccount()
      render()
    })
  })

  document.querySelectorAll('[data-id]').forEach((el) => {
    el.addEventListener('click', async () => {
      selectedId = (el as HTMLElement).dataset.id || null
      if (selectedId) localStorage.setItem(LS_PLAY_CHILD, selectedId)
      error = ''
      tab = 'today'
      busy = true
      render()
      try {
        await loadSelectedExtras()
      } catch (err) {
        error = err instanceof Error ? err.message : String(err)
      } finally {
        busy = false
        render()
      }
    })
  })

  document.querySelectorAll('[data-tab]').forEach((el) => {
    el.addEventListener('click', () => {
      tab = ((el as HTMLElement).dataset.tab as Tab) || 'today'
      render()
    })
  })

  document.querySelector('#mission-tick')?.addEventListener('change', async (e) => {
    const box = e.target as HTMLInputElement
    if (!box.checked || !selectedId) return
    const title = missionTitle()
    if (!title) return
    box.disabled = true
    try {
      if (todayTask?.task_id && (todayTask.status === 'probably_done' || todayTask.status === 'unclear')) {
        await parentApi.confirmTask(todayTask.task_id, true)
      } else {
        await parentApi.realLifeTask(selectedId, title)
      }
      missionDoneLocal = true
      await loadSelectedExtras()
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
      box.checked = false
      box.disabled = false
    } finally {
      render()
    }
  })

  const familySelected = new Set<string>()
  document.querySelectorAll('#family-chips .chip').forEach((el) => {
    el.addEventListener('click', () => {
      const fam = (el as HTMLElement).dataset.fam || ''
      if (familySelected.has(fam)) {
        familySelected.delete(fam)
        el.classList.remove('on')
      } else {
        familySelected.add(fam)
        el.classList.add('on')
      }
    })
  })

  const addForm = document.querySelector('#add-child') as HTMLFormElement | null
  addForm?.addEventListener('submit', async (e) => {
    e.preventDefault()
    if (!session) return
    const fd = new FormData(addForm)
    error = ''
    busy = true
    render()
    try {
      const res = await parentApi.addChild(session.parent.parent_id, {
        name: String(fd.get('name') || ''),
        age: Number(fd.get('age') || 8),
        hero: String(fd.get('hero') || 'Yusuf'),
        family_members: [...familySelected],
      })
      selectedId = res.child.child_id
      tab = 'interview'
      await refreshAccount()
      await loadSelectedExtras()
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
    } finally {
      busy = false
      render()
    }
  })

  const chatForm = document.querySelector('#chat-form') as HTMLFormElement | null
  chatForm?.addEventListener('submit', async (e) => {
    e.preventDefault()
    if (!selectedId) return
    const fd = new FormData(chatForm)
    const message = String(fd.get('message') || '').trim()
    if (!message) return
    error = ''
    busy = true
    render()
    try {
      const res = await parentApi.interviewMessage(selectedId, message)
      interviewMessages = res.interview.messages || []
      draftEdit = res.draft_profile || draftEdit
      await refreshAccount()
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
    } finally {
      busy = false
      render()
      document.querySelector('#chat')?.scrollTo({ top: 99999 })
    }
  })

  const confirmForm = document.querySelector('#confirm-form') as HTMLFormElement | null
  confirmForm?.addEventListener('submit', async (e) => {
    e.preventDefault()
    if (!selectedId) return
    const fd = new FormData(confirmForm)
    busy = true
    render()
    try {
      await parentApi.confirmProfile(selectedId, {
        goals: splitList(String(fd.get('goals') || '')),
        weak_values: splitList(String(fd.get('weak_values') || '')),
        interests: splitList(String(fd.get('interests') || '')),
        avoid: splitList(String(fd.get('avoid') || '')),
        struggles: splitList(String(fd.get('struggles') || '')),
        routine: String(fd.get('routine') || ''),
      })
      await refreshAccount()
      await loadSelectedExtras()
      tab = 'profile'
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
    } finally {
      busy = false
      render()
    }
  })

  document.querySelector('#btn-seed')?.addEventListener('click', async () => {
    if (!selectedId) return
    busy = true
    render()
    try {
      await parentApi.seedWeek(selectedId)
      weekly = await parentApi.weeklyReport(selectedId)
      daily = await parentApi.dailyReport(selectedId)
      if (session) await refreshAccount()
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
    } finally {
      busy = false
      render()
    }
  })

  document.querySelector('#btn-photo-toggle')?.addEventListener('click', async () => {
    if (!selectedId) return
    const child = children.find((c) => c.child_id === selectedId)
    const next = !child?.photo_tasks_enabled
    await parentApi.setPhotoTasks(selectedId, next)
    await refreshAccount()
    await loadSelectedExtras()
    render()
  })

  const missionForm = document.querySelector('#mission-photo-form') as HTMLFormElement | null
  missionForm?.addEventListener('submit', async (e) => {
    e.preventDefault()
    if (!todayTask?.task_id) return
    const fd = new FormData(missionForm)
    const file = fd.get('photo')
    if (!(file instanceof File)) return
    busy = true
    lastCheckNote = 'Checking…'
    render()
    try {
      const res = await parentApi.uploadTaskPhoto(todayTask.task_id, file)
      lastCheckNote = `${res.check.result}: ${res.check.description} — ${res.child_message || res.check.child_message}`
      await refreshAccount()
      await loadSelectedExtras()
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
      lastCheckNote = ''
    } finally {
      busy = false
      render()
    }
  })

  document.querySelector('#btn-mark-done-no-photo')?.addEventListener('click', async () => {
    if (!selectedId || !todayTask) return
    await parentApi.realLifeTask(selectedId, todayTask.title)
    lastCheckNote = 'Marked done without a photo.'
    await refreshAccount()
    await loadSelectedExtras()
    render()
  })

  document.querySelector('#btn-confirm-yes')?.addEventListener('click', async () => {
    if (!todayTask?.task_id) return
    await parentApi.confirmTask(todayTask.task_id, true)
    lastCheckNote = 'You confirmed the mission.'
    await refreshAccount()
    await loadSelectedExtras()
    render()
  })

  document.querySelector('#btn-confirm-no')?.addEventListener('click', async () => {
    if (!todayTask?.task_id) return
    await parentApi.confirmTask(todayTask.task_id, false)
    lastCheckNote = 'Asked for another photo — gently.'
    await refreshAccount()
    await loadSelectedExtras()
    render()
  })

  document.querySelectorAll('[data-del-photo]').forEach((el) => {
    el.addEventListener('click', async () => {
      if (!session) return
      const id = (el as HTMLElement).dataset.delPhoto
      if (!id) return
      await parentApi.deletePhoto(id, session.parent.parent_id)
      await loadSelectedExtras()
      render()
    })
  })
}

async function boot() {
  try {
    meta = await parentApi.meta()
  } catch {
    error = `Cannot reach parent API at ${AGENT_API_BASE}. Start the agent, then open this page again.`
    meta = { heroes: ['Yusuf', 'Mariyam'], family_options: [], values: [] }
  }
  if (session) {
    try {
      await refreshAccount()
      await loadSelectedExtras()
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
      saveSession(null)
    }
  }
  render()
}

boot()

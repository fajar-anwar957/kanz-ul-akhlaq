import './parent.css'
import {
  AGENT_API_BASE,
  parentApi,
  type ChildProfile,
  type DailyReport,
  type DraftProfile,
  type NotificationItem,
  type ParentAccount,
  type WeeklyReport,
  type TodayTaskResponse,
  type PhotoMeta,
} from './api'

type Tab = 'interview' | 'mission' | 'daily' | 'weekly' | 'profile'

const root = document.querySelector('#parent-app') as HTMLElement
const LS_PARENT = 'kanz_parent_session'

type Session = { parent: ParentAccount; pin?: string }

let session: Session | null = loadSession()
let meta: Awaited<ReturnType<typeof parentApi.meta>> | null = null
let children: ChildProfile[] = []
let selectedId: string | null = null
let tab: Tab = 'interview'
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

async function refreshAccount() {
  if (!session) return
  const data = await parentApi.account(session.parent.parent_id)
  session.parent = data.parent
  children = data.children
  if (!selectedId && children[0]) selectedId = children[0].child_id
  if (selectedId && !children.find((c) => c.child_id === selectedId)) {
    selectedId = children[0]?.child_id ?? null
  }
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
    return
  }
  const iv = await parentApi.interview(selectedId)
  interviewMessages = iv.interview.messages || []
  draftEdit = iv.interview.draft_profile || null
  if (iv.child.profile_confirmed) draftEdit = {
    goals: iv.child.goals || [],
    weak_values: iv.child.weak_values || [],
    interests: iv.child.interests || [],
    avoid: iv.child.avoid || [],
    struggles: iv.child.struggles || [],
    routine: iv.child.routine || '',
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
          <h1 class="brand">Kanz ul Akhlaq <span>كنز الأخلاق</span></h1>
          <p class="sub">Parent desk · API ${esc(AGENT_API_BASE)}</p>
        </div>
      </header>
      <section class="panel sign-in">
        <h2>Sign in</h2>
        <p class="muted">Enter your name and a 4-digit PIN. New names create an account (stored on this device’s agent).</p>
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
        <p class="sub">Assalamu alaikum, ${esc(session.parent.name)} · API ${esc(AGENT_API_BASE)}</p>
      </div>
      <div class="top-actions">
        <div class="bell-wrap">
          <button class="bell" id="btn-bell" title="Notifications" type="button">🔔</button>
          ${unread ? `<span class="badge">${unread}</span>` : ''}
          ${notifOpen ? renderNotifs() : ''}
        </div>
        <button class="btn secondary" id="btn-signout" type="button">Sign out</button>
      </div>
    </header>

    <section class="panel">
      <h2>Children</h2>
      <div class="child-list" id="child-list">
        ${
          children.length
            ? children
                .map(
                  (c) => `
          <button type="button" class="child-card ${c.child_id === selectedId ? 'active' : ''}" data-id="${esc(c.child_id)}">
            <div>
              <strong>${esc(c.name)}</strong>
              <span class="muted">Age ${c.age} · Hero ${esc(c.hero)} · ${c.interview_complete ? (c.profile_confirmed ? 'Profile ready' : 'Confirm profile') : 'Interview needed'}</span>
            </div>
          </button>`
                )
                .join('')
            : `<p class="muted">Add your first child to begin.</p>`
        }
      </div>
      <details style="margin-top:12px">
        <summary><strong>Add a child</strong></summary>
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
    <nav class="tabs">
      ${(['interview', 'mission', 'daily', 'weekly', 'profile'] as Tab[])
        .map((t) => `<button type="button" class="tab ${tab === t ? 'on' : ''}" data-tab="${t}">${tabLabel(t)}</button>`)
        .join('')}
    </nav>
    <section class="panel" id="tab-panel">
      ${renderTab(child)}
    </section>`
        : ''
    }
  `

  bindApp()
}

function tabLabel(t: Tab) {
  return {
    interview: 'Interview',
    mission: 'Today’s mission',
    daily: 'Daily report',
    weekly: 'Weekly report',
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
          ? `<img src="${esc(parentApi.photoUrl(n.photo_id))}" alt="" style="max-width:100%;margin-top:6px;border-radius:8px" />`
          : ''
      }
    </button>`
    )
    .join('')}</div>`
}

function renderTab(child: ChildProfile) {
  if (tab === 'interview') return renderInterview(child)
  if (tab === 'mission') return renderMission(child)
  if (tab === 'daily') return renderDaily(child)
  if (tab === 'weekly') return renderWeekly(child)
  return renderProfile(child)
}

function renderMission(child: ChildProfile) {
  const photosOn = !!child.photo_tasks_enabled
  const y = child.yesterday_task_done
  return `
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
            <img src="${esc(parentApi.photoUrl(p.photo_id))}" alt="mission photo" style="max-width:160px;border-radius:12px;display:block;margin-bottom:8px" />
            <span class="muted">${esc(p.photo_id)} · ${esc(p.created_at || '')}</span>
          </div>
          <button type="button" class="btn secondary" data-del-photo="${esc(p.photo_id)}">Delete</button>
        </div>`
              )
              .join('')
          : `<p class="muted">No photos yet.</p>`
      }
    </div>
  `
}

function renderInterview(child: ChildProfile) {
  const done = child.profile_confirmed
  return `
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
  `
}

function renderDaily(child: ChildProfile) {
  if (!daily) return `<h2>Daily progress</h2><p class="muted">No report yet for ${esc(child.name)}.</p>`
  return `
    <h2>Daily progress — ${esc(daily.child_name)}</h2>
    <p class="muted">${esc(daily.date)}</p>
    <h3>Played</h3>
    <ul class="list-plain">${daily.played.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
    <h3>Choices</h3>
    <ul class="list-plain">${
      daily.choices.length ? daily.choices.map((c) => `<li>${esc(c)}</li>`).join('') : '<li class="muted">No choices logged today.</li>'
    }</ul>
    <h3>Values</h3>
    <ul class="list-plain">${
      daily.value_changes.length
        ? daily.value_changes
            .map((v) => `<li><strong>${esc(v.label || '')}</strong> ${v.direction === 'up' ? '↑' : '↓'} — ${esc(v.reason || '')}</li>`)
            .join('')
        : '<li class="muted">No value changes today.</li>'
    }</ul>
    <h3>Real-life tasks</h3>
    <ul class="list-plain">${
      daily.real_life_tasks.length
        ? daily.real_life_tasks.map((t) => `<li>${esc(String(t.task || ''))}</li>`).join('')
        : '<li class="muted">None yet.</li>'
    }</ul>
    <p><strong>Suggestion:</strong> ${esc(daily.suggestion)}</p>
    <button class="btn secondary" id="btn-task" type="button">Mark a real-life task done</button>
  `
}

function renderWeekly(child: ChildProfile) {
  if (!weekly) {
    return `
      <h2>Weekly report</h2>
      <p class="muted">No weekly data yet.</p>
      <button class="btn" id="btn-seed" type="button">Generate past 6 days (demo)</button>
    `
  }
  return `
    <h2>Weekly report — ${esc(weekly.child_name)}</h2>
    <p class="muted">${esc(weekly.week_start)} → ${esc(weekly.week_end)}</p>
    <p>${esc(weekly.summary)}</p>
    <h3>Value chart</h3>
    <div class="chart">
      ${Object.entries(weekly.chart || {})
        .map(([key, points]) => {
          const last = points[points.length - 1]?.score ?? 50
          const label = (weekly.strongest.find((s) => s.value === key) || weekly.weakest.find((s) => s.value === key))?.label || key.replace(/_/g, ' ')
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
  `
}

function renderProfile(child: ChildProfile) {
  return `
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
    <p class="muted">Story agents read this via get_child_profile("${esc(child.child_id)}").</p>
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
      error = ''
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
      tab = ((el as HTMLElement).dataset.tab as Tab) || 'interview'
      render()
    })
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

  document.querySelector('#btn-task')?.addEventListener('click', async () => {
    if (!selectedId) return
    const task = window.prompt('What real-life task did they finish?', 'Shared toys with sibling')
    if (!task) return
    await parentApi.realLifeTask(selectedId, task)
    daily = await parentApi.dailyReport(selectedId)
    if (session) await refreshAccount()
    render()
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
  } catch (err) {
    error = `Cannot reach parent API at ${AGENT_API_BASE}. Start the agent on port 8001.`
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

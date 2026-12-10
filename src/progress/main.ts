import './progress.css'

type Child = {
  id: string
  parent_id: string
  name: string
  age: number
  class: string
  concern: string
  target_values: string[]
  reasoning: string
}

type Report = {
  type: string
  period_start: string
  period_end: string
  content: {
    summary?: string
    improved?: string
    needs_work?: string
    tips?: string[]
    urdu?: string
  }
}

type Dash = {
  child: Child
  children: { id: string; name: string }[]
  radar: { value: string; score: number }[]
  weekly: { week_start: string; week_end: string; scores: Record<string, number> }[]
  streaks: { value: string; current_streak: number; best_streak: number; badges: string[] }[]
  reports: { daily: Report | null; weekly: Report | null; monthly: Report | null }
}

const API = location.port === '5173' || location.port === '4173' ? '/agent-api' : 'http://127.0.0.1:8000'
const LS_PARENT = 'kanz_progress_parent'
const LS_CHILD = 'kanz_progress_child'

let parentId = localStorage.getItem(LS_PARENT) || ''
let childId = localStorage.getItem(LS_CHILD) || ''
let error = ''
let dash: Dash | null = null
let showForm = !childId
let root: HTMLElement | null = null
let onBack: (() => void) | null = null

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const detail = typeof body.detail === 'string' ? body.detail : res.statusText
    throw new Error(detail)
  }
  return body as T
}

function drawRadar(canvas: HTMLCanvasElement, items: { value: string; score: number }[]) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const w = canvas.width
  const h = canvas.height
  ctx.clearRect(0, 0, w, h)
  const cx = w / 2
  const cy = h / 2 + 8
  const radius = Math.min(w, h) * 0.34
  const n = Math.max(items.length, 3)
  const ring = (level: number) => {
    ctx.beginPath()
    for (let i = 0; i < n; i++) {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n
      const x = cx + Math.cos(angle) * radius * level
      const y = cy + Math.sin(angle) * radius * level
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.closePath()
  }
  ctx.strokeStyle = 'rgba(12,74,110,0.15)'
  ctx.lineWidth = 1
  for (const level of [0.25, 0.5, 0.75, 1]) {
    ring(level)
    ctx.stroke()
  }
  ctx.beginPath()
  items.forEach((item, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n
    const scale = Math.max(0, Math.min(100, item.score)) / 100
    const x = cx + Math.cos(angle) * radius * scale
    const y = cy + Math.sin(angle) * radius * scale
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  ctx.closePath()
  ctx.fillStyle = 'rgba(13,148,136,0.35)'
  ctx.strokeStyle = '#0d9488'
  ctx.lineWidth = 2
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#0c4a6e'
  ctx.font = '600 14px Baloo 2, sans-serif'
  ctx.textAlign = 'center'
  items.forEach((item, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n
    const x = cx + Math.cos(angle) * (radius + 28)
    const y = cy + Math.sin(angle) * (radius + 22)
    ctx.fillText(`${item.value} ${Math.round(item.score)}`, x, y)
  })
}

function drawLines(canvas: HTMLCanvasElement, weekly: Dash['weekly']) {
  const ctx = canvas.getContext('2d')
  if (!ctx || !weekly.length) return
  const w = canvas.width
  const h = canvas.height
  ctx.clearRect(0, 0, w, h)
  const values = Object.keys(weekly[0].scores)
  const colors = ['#0d9488', '#d97706', '#0369a1', '#7c3aed']
  const left = 36
  const right = 16
  const top = 16
  const bottom = 28
  ctx.strokeStyle = 'rgba(12,74,110,0.15)'
  ctx.beginPath()
  ctx.moveTo(left, top)
  ctx.lineTo(left, h - bottom)
  ctx.lineTo(w - right, h - bottom)
  ctx.stroke()
  values.forEach((value, series) => {
    ctx.beginPath()
    ctx.strokeStyle = colors[series % colors.length]
    ctx.lineWidth = 2.5
    weekly.forEach((week, index) => {
      const x = left + (index * (w - left - right)) / Math.max(1, weekly.length - 1)
      const y = h - bottom - ((week.scores[value] || 0) / 100) * (h - top - bottom)
      if (index === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    })
    ctx.stroke()
  })
  ctx.fillStyle = '#0c4a6e'
  ctx.font = '12px Baloo 2, sans-serif'
  ctx.textAlign = 'center'
  weekly.forEach((week, index) => {
    const x = left + (index * (w - left - right)) / Math.max(1, weekly.length - 1)
    ctx.fillText(week.week_end.slice(5), x, h - 8)
  })
}

function reportBlock(title: string, report: Report | null): string {
  if (!report) return `<section class="panel"><h2>${title}</h2><p class="muted">No report yet.</p></section>`
  const content = report.content || {}
  const tips = (content.tips || []).map((tip) => `<li>${esc(tip)}</li>`).join('')
  return `
    <section class="panel">
      <h2>${title}</h2>
      <p class="muted">${esc(report.period_start)} to ${esc(report.period_end)}</p>
      <p>${esc(content.summary || content.improved || '')}</p>
      <p><strong>What improved.</strong> ${esc(content.improved || '')}</p>
      <p><strong>What needs work.</strong> ${esc(content.needs_work || '')}</p>
      <ul>${tips}</ul>
      ${content.urdu ? `<p class="urdu">${esc(content.urdu)}</p>` : ''}
    </section>`
}

function render() {
  if (!root) return
  const backBtn = onBack
    ? '<button type="button" class="ghost" id="back-game">Back to game</button>'
    : ''
  if (showForm || !dash) {
    root.innerHTML = `
      <main class="wrap">
        <h1>Child progress</h1>
        <p class="lede">Tell us a little about your child. We only keep the name, age, class, and an optional concern.</p>
        <form id="onboard" class="panel">
          <label for="parent_name">Your name</label>
          <input id="parent_name" name="parent_name" maxlength="40" placeholder="Optional" />
          <label for="name">Child's name</label>
          <input id="name" name="name" required maxlength="40" placeholder="Ayesha" />
          <label for="age">Age</label>
          <input id="age" name="age" type="number" min="3" max="16" required />
          <label for="class">Class</label>
          <input id="class" name="class" required placeholder="Class 3" />
          <label for="concern">Anything you want help with (optional)</label>
          <textarea id="concern" name="concern" rows="3" maxlength="280" placeholder="lies a lot"></textarea>
          <label class="check">
            <input id="consent" name="consent" type="checkbox" />
            <span>I agree to store my child's name, age, and class so practice can be tracked.</span>
          </label>
          <p class="error">${esc(error)}</p>
          <div class="row">
            <button type="submit">Save and choose values</button>
            <button type="button" class="ghost" id="demo">Load 30-day demo</button>
            ${childId ? '<button type="button" class="ghost" id="back">Back to dashboard</button>' : ''}
            ${backBtn}
          </div>
        </form>
      </main>`
    root.querySelector('#onboard')?.addEventListener('submit', (event) => {
      event.preventDefault()
      void submitForm(event.target as HTMLFormElement)
    })
    root.querySelector('#demo')?.addEventListener('click', () => void loadDemo())
    root.querySelector('#back')?.addEventListener('click', () => {
      showForm = false
      error = ''
      void refresh()
    })
    root.querySelector('#back-game')?.addEventListener('click', () => onBack?.())
    return
  }

  const child = dash.child
  const options = dash.children
    .map((item) => `<option value="${esc(item.id)}" ${item.id === child.id ? 'selected' : ''}>${esc(item.name)}</option>`)
    .join('')
  root.innerHTML = `
    <main class="wrap">
      <div class="row">
        <h1>${esc(child.name)}</h1>
        <label for="child-select" class="muted">Child</label>
        <select id="child-select">${options}</select>
        <button type="button" class="ghost" id="add-child">Add a child</button>
        ${backBtn}
      </div>
      <p class="lede">Age ${child.age}, ${esc(child.class)}. Focus: ${esc(child.target_values.join(', '))}. ${esc(child.reasoning)}</p>
      <p class="error">${esc(error)}</p>
      <div class="grid">
        <section class="panel">
          <h2>Scores this week</h2>
          <canvas id="radar" width="520" height="360"></canvas>
        </section>
        <section class="panel">
          <h2>Weekly progress</h2>
          <canvas id="lines" width="520" height="360"></canvas>
        </section>
      </div>
      <section class="cards">
        ${dash.streaks
          .map(
            (streak) => `
            <article class="card">
              <h3>${esc(streak.value)}</h3>
              <strong>${streak.current_streak}</strong>
              <span>day streak · best ${streak.best_streak}</span>
              <div>${streak.badges.map((badge) => `<span class="badge">${esc(badge)}</span>`).join('') || '<span class="muted">No badge yet</span>'}</div>
            </article>`,
          )
          .join('')}
      </section>
      <div class="row" style="margin: 8px 0 16px">
        <button type="button" data-kind="daily">New daily report</button>
        <button type="button" data-kind="weekly">New weekly report</button>
        <button type="button" data-kind="monthly">New monthly report</button>
      </div>
      ${reportBlock('Latest daily report', dash.reports.daily)}
      ${reportBlock('Latest weekly report', dash.reports.weekly)}
      ${reportBlock('Latest monthly report', dash.reports.monthly)}
    </main>`

  const radar = root.querySelector<HTMLCanvasElement>('#radar')
  const lines = root.querySelector<HTMLCanvasElement>('#lines')
  if (radar) drawRadar(radar, dash.radar)
  if (lines) drawLines(lines, dash.weekly)
  root.querySelector('#child-select')?.addEventListener('change', (event) => {
    childId = (event.target as HTMLSelectElement).value
    localStorage.setItem(LS_CHILD, childId)
    void refresh()
  })
  root.querySelector('#add-child')?.addEventListener('click', () => {
    showForm = true
    error = ''
    render()
  })
  root.querySelector('#back-game')?.addEventListener('click', () => onBack?.())
  root.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((button) => {
    button.addEventListener('click', () => void makeReport(button.dataset.kind || 'daily'))
  })
}

async function submitForm(form: HTMLFormElement) {
  error = ''
  const data = new FormData(form)
  try {
    const saved = await req<{ parent_id: string; child: Child }>('/progress/onboard', {
      method: 'POST',
      body: JSON.stringify({
        parent_name: String(data.get('parent_name') || ''),
        parent_id: parentId,
        name: String(data.get('name') || ''),
        age: Number(data.get('age')),
        class: String(data.get('class') || ''),
        concern: String(data.get('concern') || ''),
        consent: form.querySelector<HTMLInputElement>('#consent')?.checked === true,
      }),
    })
    parentId = saved.parent_id
    childId = saved.child.id
    localStorage.setItem(LS_PARENT, parentId)
    localStorage.setItem(LS_CHILD, childId)
    showForm = false
    await refresh()
  } catch (err) {
    error = err instanceof Error ? err.message : 'Could not save.'
    render()
  }
}

async function refresh() {
  if (!childId) {
    showForm = true
    render()
    return
  }
  try {
    dash = await req<Dash>(`/progress/dashboard/${childId}`)
    error = ''
    showForm = false
  } catch (err) {
    error = err instanceof Error ? err.message : 'Could not load the dashboard.'
    dash = null
    showForm = true
  }
  render()
}

async function makeReport(kind: string) {
  error = ''
  try {
    await req(`/progress/children/${childId}/reports/${kind}`, { method: 'POST' })
    await refresh()
  } catch (err) {
    error = err instanceof Error ? err.message : 'Could not write the report.'
    render()
  }
}

async function loadDemo() {
  error = ''
  try {
    const seeded = await req<{ parent_id: string; child_id: string }>('/progress/demo/seed', { method: 'POST' })
    parentId = seeded.parent_id
    childId = seeded.child_id
    localStorage.setItem(LS_PARENT, parentId)
    localStorage.setItem(LS_CHILD, childId)
    showForm = false
    await refresh()
  } catch (err) {
    error = err instanceof Error ? err.message : 'Could not load the demo.'
    render()
  }
}

export function mountProgress(el: HTMLElement, opts?: { onBack?: () => void }): void {
  root = el
  onBack = opts?.onBack ?? null
  void refresh()
}

const pageRoot = document.querySelector('#progress-app')
if (pageRoot instanceof HTMLElement) mountProgress(pageRoot)

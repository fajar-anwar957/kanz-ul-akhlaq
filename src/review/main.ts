import './review.css'
import { AGENT_API_BASE } from '../game/agentConfig'

type Summary = {
  recipe_id: string
  title?: string
  value?: string
  hero?: string
  date?: string
  created_at?: string
  status?: string
  critic_score?: number
  fallback_used?: boolean
  fallback_reason?: string
  groq_calls?: number
  pipeline_ms?: number
}

type ReviewRecord = Summary & {
  child_id?: string
  agents_ran?: string[]
  timings_ms?: Record<string, number>
  critic_notes?: {
    scores?: Record<string, number>
    fixes?: string[]
    pass?: boolean
  }
  agent_outputs?: {
    story?: unknown
    mechanics?: unknown
    dialogue?: unknown
  }
  review_note?: string | null
  recipe?: Recipe
}

type Recipe = {
  recipe_id?: string
  title?: string
  value?: string
  value_arabic?: string
  place?: string
  twist?: string
  summary?: string
  intro_text?: string
  situation_text?: string
  reflection_question?: string
  parent_note?: string
  scenes?: Scene[]
  characters?: Array<{ id: string; spot?: string }>
}

type Scene = {
  id: string
  place?: string
  narration?: string
  dialogue?: Array<{ speaker?: string; text: string }>
  steps?: Step[]
  next?: string
  twist?: boolean | string
}

type Step = {
  type: string
  spot?: string
  character?: string
  target?: string
  text?: string
  speaker?: string
  hint?: string
  options?: Array<{
    id?: string
    label?: string
    text?: string
    next?: string
    points?: number | Record<string, number>
    response?: string
  }>
}

const rootEl = document.querySelector<HTMLElement>('#review-app')
if (!rootEl) throw new Error('#review-app missing')
const root: HTMLElement = rootEl

const API = String(AGENT_API_BASE).replace(/\/$/, '')

let meta = { heroes: ['Yusuf', 'Mariyam'], values: [] as string[], review_mode: false }
let list: Summary[] = []
let selectedId: string | null = null
let selected: ReviewRecord | null = null
let generating = false
let showRaw = false
let rejectNote = ''
let genLog: Array<{ label: string; state: 'pending' | 'active' | 'done' }> = []

async function api<T>(path: string, init?: RequestInit, timeoutMs = 20_000): Promise<T> {
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(`${API}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers || {}),
      },
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw new Error(`${path} → ${res.status} ${detail.slice(0, 200)}`)
    }
    return (await res.json()) as T
  } finally {
    window.clearTimeout(timer)
  }
}

function toast(msg: string): void {
  const el = document.createElement('div')
  el.className = 'toast'
  el.textContent = msg
  document.body.appendChild(el)
  window.setTimeout(() => el.remove(), 2800)
}

function fmtDate(s?: string): string {
  if (!s) return '—'
  try {
    return new Date(s).toLocaleString()
  } catch {
    return s
  }
}

function scoreLabel(n?: number | null): string {
  if (typeof n !== 'number' || Number.isNaN(n)) return '—'
  return n.toFixed(1)
}

function optionLabel(o: NonNullable<Step['options']>[number]): string {
  return (o.label || o.text || o.id || 'choice').trim()
}

function optionNext(o: NonNullable<Step['options']>[number]): string {
  return (o.next || 'end').trim()
}

function sceneIsTwist(scene: Scene, recipe: Recipe): boolean {
  if (scene.twist) return true
  const twist = String(recipe.twist || '').toLowerCase()
  if (!twist) return false
  const blob = `${scene.id} ${scene.narration || ''}`.toLowerCase()
  return twist.length > 3 && blob.includes(twist.slice(0, Math.min(12, twist.length)))
}

function renderStoryMap(recipe: Recipe): string {
  const scenes = recipe.scenes || []
  if (!scenes.length) return `<p class="empty">No scenes in this recipe.</p>`

  return `<div class="story-map">${scenes
    .map((scene) => {
      const choiceArrows: string[] = []
      for (const step of scene.steps || []) {
        if (step.type !== 'choice') continue
        for (const opt of step.options || []) {
          choiceArrows.push(
            `→ <strong>${escapeHtml(optionLabel(opt))}</strong> goes to <em>${escapeHtml(optionNext(opt))}</em>`,
          )
        }
      }
      if (scene.next) {
        choiceArrows.push(`continues to <em>${escapeHtml(scene.next)}</em>`)
      }
      if (!choiceArrows.length) {
        choiceArrows.push('→ ending / next scene')
      }
      const twist = sceneIsTwist(scene, recipe) || (recipe.twist && scenes.indexOf(scene) === Math.max(0, scenes.length - 2))
      return `<article class="scene-box ${twist ? 'twist' : ''}">
        <div class="sid">${escapeHtml(scene.id)}${twist ? ' · twist' : ''}</div>
        <div><strong>${escapeHtml(scene.place || recipe.place || 'place')}</strong></div>
        <div class="arrows">${choiceArrows.map((a) => `<span>${a}</span>`).join('')}</div>
      </article>`
    })
    .join('')}</div>
    ${recipe.twist ? `<p><strong>Twist:</strong> ${escapeHtml(String(recipe.twist))}</p>` : ''}`
}

function renderReadable(recipe: Recipe): string {
  const scenes = recipe.scenes || []
  if (!scenes.length) return '<p>No scene text.</p>'
  return scenes
    .map((scene) => {
      const parts: string[] = []
      parts.push(`<h3>Scene “${escapeHtml(scene.id)}”</h3>`)
      if (scene.narration) {
        parts.push(`<p class="line"><em>Narration:</em> ${escapeHtml(scene.narration)}</p>`)
      }
      for (const line of scene.dialogue || []) {
        const who = (line.speaker || '').trim()
        parts.push(
          `<p class="line">${
            who
              ? `<span class="speaker">${escapeHtml(who)}:</span> `
              : '<span class="speaker">Narrator:</span> '
          }${escapeHtml(line.text)}</p>`,
        )
      }
      const steps = scene.steps || []
      if (steps.length) {
        parts.push('<p><strong>Steps & mini-games</strong></p><ul>')
        for (const step of steps) {
          parts.push(`<li>${escapeHtml(describeStep(step))}</li>`)
        }
        parts.push('</ul>')
      }
      return `<div class="readable">${parts.join('')}</div>`
    })
    .join('')
}

function describeStep(step: Step): string {
  switch (step.type) {
    case 'go_to':
      return `Go to the ${step.spot || 'spot'}`
    case 'talk':
      return `Talk to ${step.character || 'friend'}${step.text ? ` — “${step.text}”` : ''}`
    case 'narrate':
      return `Narration${step.speaker ? ` (${step.speaker})` : ''}: ${step.text || ''}`
    case 'choice': {
      const opts = (step.options || [])
        .map((o) => `${optionLabel(o)} → ${optionNext(o)}`)
        .join('; ')
      return `Choice${step.text ? `: ${step.text}` : ''} — ${opts || 'options'}`
    }
    case 'spot_the_problem':
      return `Spot the problem (${step.target || step.hint || 'look carefully'})`
    case 'pick_up':
      return `Pick up ${step.target || step.spot || 'the item'}`
    case 'give_item':
      return `Give item at ${step.spot || step.target || 'spot'}`
    case 'clean':
      return `Clean ${step.spot || step.target || 'the area'}`
    default:
      return `${step.type}${step.text ? `: ${step.text}` : ''}`
  }
}

function renderTrail(record: ReviewRecord): string {
  const timings = record.timings_ms || {}
  const outputs = record.agent_outputs || {}
  const agents = [
    { key: 'story_designer', title: 'Story Designer', data: outputs.story },
    { key: 'game_mechanic_designer', title: 'Game Mechanic Designer', data: outputs.mechanics },
    { key: 'dialogue_writer', title: 'Dialogue Writer', data: outputs.dialogue },
  ]
  const ran = record.agents_ran || []
  const criticMs = Object.entries(timings)
    .filter(([k]) => k.startsWith('critic'))
    .map(([, v]) => v)
    .reduce((a, b) => a + (b || 0), 0)

  const cards = agents
    .map((a) => {
      const ms = timings[a.key]
      const ranIt = ran.some((x: string) => x.startsWith(a.key.split('_')[0]) || x === a.key)
      return `<div class="trail-card">
        <h3>${a.title}${typeof ms === 'number' ? ` · ${ms} ms` : ranIt ? '' : ' · skipped'}</h3>
        <pre>${escapeHtml(pretty(a.data) || '(no output captured)')}</pre>
      </div>`
    })
    .join('')

  const fixes = record.critic_notes?.fixes || []
  const scores = record.critic_notes?.scores
  return `<div class="trail">
    ${cards}
    <div class="trail-card">
      <h3>Critic · score ${scoreLabel(record.critic_score)}${criticMs ? ` · ~${criticMs} ms` : ''}</h3>
      <p>Pass: ${record.critic_notes?.pass ? 'yes' : 'no'}</p>
      ${scores ? `<pre>${escapeHtml(pretty(scores))}</pre>` : ''}
      ${
        fixes.length
          ? `<p><strong>Fixes asked:</strong></p><ul>${fixes
              .map((f) => `<li>${escapeHtml(String(f))}</li>`)
              .join('')}</ul>`
          : '<p>No fix list.</p>'
      }
      <p class="meta">Agents ran: ${(ran || []).map(escapeHtml).join(', ') || '—'} · Groq calls: ${
        record.groq_calls ?? '—'
      } · Pipeline: ${record.pipeline_ms ? `${record.pipeline_ms} ms` : '—'}</p>
    </div>
  </div>`
}

function pretty(v: unknown): string {
  if (v == null) return ''
  if (typeof v === 'string') return v
  try {
    return JSON.stringify(v, null, 2)
  } catch {
    return String(v)
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function render(): void {
  const heroOpts = meta.heroes
    .map((h) => `<option value="${escapeHtml(h)}">${escapeHtml(h)}</option>`)
    .join('')
  const valueOpts = ['', ...meta.values]
    .map((v) =>
      v
        ? `<option value="${escapeHtml(v)}">${escapeHtml(v.replace(/_/g, ' '))}</option>`
        : `<option value="">(auto value)</option>`,
    )
    .join('')

  root.innerHTML = `
    <header class="review-top">
      <div>
        <h1 class="review-brand">Story Review</h1>
        <p class="review-sub">Kanz ul Akhlaq · inspect every agent adventure before children play</p>
        <div class="review-mode-pill ${meta.review_mode ? 'on' : 'off'}">
          REVIEW_MODE: ${meta.review_mode ? 'ON (children get approved only)' : 'OFF (live pipeline)'}
        </div>
      </div>
      <div class="review-actions">
        <select id="gen-hero">${heroOpts}</select>
        <select id="gen-value">${valueOpts}</select>
        <button class="rv-btn" id="btn-generate" ${generating ? 'disabled' : ''}>
          ${generating ? 'Generating…' : 'Generate new'}
        </button>
        <button class="rv-btn ghost" id="btn-refresh">Refresh</button>
        <a class="rv-btn ghost" href="/">Open game</a>
      </div>
    </header>

    ${
      generating
        ? `<div class="gen-status"><div>Agents are working…</div><ol>${genLog
            .map(
              (g) =>
                `<li class="${g.state}">${escapeHtml(g.label)}${
                  g.state === 'done' ? ' ✓' : g.state === 'active' ? ' …' : ''
                }</li>`,
            )
            .join('')}</ol></div>`
        : ''
    }

    <div class="review-layout">
      <aside class="panel">
        <div class="panel-head"><span>Recipes</span><span>${list.length}</span></div>
        <div class="recipe-list">
          ${
            list.length
              ? list
                  .map((r) => {
                    const active = r.recipe_id === selectedId ? 'active' : ''
                    return `<button class="recipe-card ${active}" data-id="${escapeHtml(r.recipe_id)}">
                      <h3>${escapeHtml(r.title || r.recipe_id)}</h3>
                      <div class="meta">
                        <span class="badge ${escapeHtml(r.status || 'new')}">${escapeHtml(r.status || 'new')}</span>
                        ${r.fallback_used ? '<span class="badge fallback">fallback</span>' : ''}
                        <span>${escapeHtml((r.value || '').replace(/_/g, ' ') || '—')}</span>
                        <span>★ ${scoreLabel(r.critic_score)}</span>
                        <span>${escapeHtml(r.date || '')}</span>
                      </div>
                    </button>`
                  })
                  .join('')
              : '<p class="empty">No recipes yet. Generate one.</p>'
          }
        </div>
      </aside>

      <section class="panel">
        <div class="panel-head"><span>Selected adventure</span></div>
        <div class="detail" id="detail">
          ${selected ? renderDetail(selected) : '<p class="empty">Select a recipe on the left.</p>'}
        </div>
      </section>
    </div>
  `

  root.querySelector('#btn-refresh')?.addEventListener('click', () => void boot())
  root.querySelector('#btn-generate')?.addEventListener('click', () => void onGenerate())
  root.querySelectorAll<HTMLButtonElement>('.recipe-card').forEach((btn) => {
    btn.addEventListener('click', () => void select(btn.dataset.id || ''))
  })
  root.querySelector('#btn-approve')?.addEventListener('click', () => void onApprove())
  root.querySelector('#btn-reject')?.addEventListener('click', () => void onReject())
  root.querySelector('#btn-play')?.addEventListener('click', () => onPlay())
  root.querySelector('#btn-raw')?.addEventListener('click', () => {
    showRaw = !showRaw
    render()
  })
  const note = root.querySelector<HTMLInputElement>('#reject-note')
  if (note) {
    note.value = rejectNote
    note.addEventListener('input', () => {
      rejectNote = note.value
    })
  }
}

function renderDetail(record: ReviewRecord): string {
  const recipe = record.recipe || {}
  return `
    <h1 class="detail-title">${escapeHtml(record.title || recipe.title || record.recipe_id)}</h1>
    <div class="meta">
      <span class="badge ${escapeHtml(record.status || 'new')}">${escapeHtml(record.status || 'new')}</span>
      ${record.fallback_used ? '<span class="badge fallback">fallback</span>' : ''}
      <span>${escapeHtml((record.value || '').replace(/_/g, ' '))}</span>
      · ${escapeHtml(record.hero || '')}
      · ${escapeHtml(fmtDate(record.created_at || record.date))}
      · critic ${scoreLabel(record.critic_score)}
    </div>
    ${record.fallback_reason ? `<p><strong>Fallback reason:</strong> ${escapeHtml(String(record.fallback_reason))}</p>` : ''}
    ${record.review_note ? `<p><strong>Review note:</strong> ${escapeHtml(record.review_note)}</p>` : ''}

    <div class="detail-actions">
      <button class="rv-btn ok" id="btn-approve">Approve</button>
      <div class="reject-row">
        <input id="reject-note" placeholder="Reject note (required for judges)" />
        <button class="rv-btn danger" id="btn-reject">Reject</button>
      </div>
      <button class="rv-btn secondary" id="btn-play">Play this in the game</button>
      <button class="rv-btn ghost" id="btn-raw">${showRaw ? 'Hide raw JSON' : 'Show raw JSON'}</button>
    </div>

    <div class="section">
      <h2>Story map</h2>
      ${renderStoryMap(recipe)}
    </div>

    <div class="section">
      <h2>Readable script</h2>
      ${
        recipe.summary || recipe.situation_text || recipe.intro_text
          ? `<p>${escapeHtml(String(recipe.summary || recipe.situation_text || recipe.intro_text))}</p>`
          : ''
      }
      ${renderReadable(recipe)}
      ${
        recipe.reflection_question
          ? `<p><strong>Reflection:</strong> ${escapeHtml(recipe.reflection_question)}</p>`
          : ''
      }
    </div>

    <div class="section">
      <h2>Agent trail</h2>
      ${renderTrail(record)}
    </div>

    ${
      showRaw
        ? `<div class="section"><h2>Raw JSON</h2><textarea class="raw-json" readonly>${escapeHtml(
            pretty(record),
          )}</textarea></div>`
        : ''
    }
  `
}

async function boot(): Promise<void> {
  try {
    meta = await api<typeof meta>('/review/meta')
  } catch {
    meta = { heroes: ['Yusuf', 'Mariyam'], values: [], review_mode: false }
    toast('Agent API offline — start agent/api.py')
  }
  try {
    const data = await api<{ recipes: Summary[]; review_mode?: boolean }>('/review/recipes')
    list = data.recipes || []
    if (typeof data.review_mode === 'boolean') meta.review_mode = data.review_mode
  } catch {
    list = []
  }
  if (selectedId) {
    await select(selectedId, false)
  } else if (list[0]) {
    await select(list[0].recipe_id, false)
  } else {
    selected = null
  }
  render()
}

async function select(id: string, doRender = true): Promise<void> {
  selectedId = id
  try {
    selected = await api<ReviewRecord>(`/review/recipes/${encodeURIComponent(id)}`)
  } catch (err) {
    toast(String(err))
    selected = null
  }
  if (doRender) render()
}

async function onApprove(): Promise<void> {
  if (!selectedId) return
  try {
    selected = await api(`/review/recipes/${encodeURIComponent(selectedId)}/approve`, {
      method: 'POST',
      body: '{}',
    })
    toast('Approved')
    await boot()
  } catch (err) {
    toast(String(err))
  }
}

async function onReject(): Promise<void> {
  if (!selectedId) return
  const note = rejectNote.trim()
  if (!note) {
    toast('Add a reject note')
    return
  }
  try {
    selected = await api(`/review/recipes/${encodeURIComponent(selectedId)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    })
    toast('Rejected')
    rejectNote = ''
    await boot()
  } catch (err) {
    toast(String(err))
  }
}

function onPlay(): void {
  if (!selectedId) return
  const url = `/?recipe=${encodeURIComponent(selectedId)}`
  window.open(url, '_blank')
}

async function onGenerate(): Promise<void> {
  if (generating) return
  const hero = (root.querySelector('#gen-hero') as HTMLSelectElement | null)?.value || 'Yusuf'
  const value = (root.querySelector('#gen-value') as HTMLSelectElement | null)?.value || ''
  generating = true
  genLog = [
    { label: 'Story Designer', state: 'active' },
    { label: 'Game Mechanic Designer', state: 'pending' },
    { label: 'Dialogue Writer', state: 'pending' },
    { label: 'Critic', state: 'pending' },
    { label: 'Save to review desk', state: 'pending' },
  ]
  render()

  // Animate steps while waiting (pipeline is one HTTP call)
  const tick = window.setInterval(() => {
    const i = genLog.findIndex((g) => g.state === 'active')
    if (i >= 0 && i < genLog.length - 1) {
      genLog[i].state = 'done'
      genLog[i + 1].state = 'active'
      render()
    }
  }, 2200)

  try {
    const record = await api<ReviewRecord>(
      '/review/generate',
      {
        method: 'POST',
        body: JSON.stringify({
          hero,
          value: value || null,
          child_id: `review_${Date.now().toString(36)}`,
        }),
      },
      120_000,
    )
    genLog.forEach((g) => {
      g.state = 'done'
    })
    selectedId = record.recipe_id
    selected = record
    toast(record.fallback_used ? 'Generated (fallback)' : 'Generated')
    await boot()
  } catch (err) {
    toast(String(err))
  } finally {
    window.clearInterval(tick)
    generating = false
    genLog = []
    render()
  }
}

void boot()

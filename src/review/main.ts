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

type ReasoningCard = {
  prose?: string
  why_value?: string
  why_place?: string
  why_characters?: string
  story_summary?: string
  twist?: string
  title?: string
  value?: string
  place?: string
  cast?: string[]
  critic_score?: number
  critic_pass?: boolean
  critic_fixes?: string[]
  from_test_lab?: boolean
  child?: {
    name?: string
    age?: number
    hero?: string
    goals?: string[]
    weak_values?: string[]
    strong_values?: string[]
    recent_choices?: string[]
  }
  agents?: {
    coach?: string
    ayesha_story?: string
    fatima_quest?: string
    areeba_action?: string
    aneeqa_spot?: string
    khadija_memory?: string
    story_designer?: string
    mechanic_designer?: string
    dialogue_writer?: string
    critic?: string
  }
  team_credit?: Array<string | { credit?: string; owner?: string; sample?: string; agent?: string }>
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
  reasoning?: ReasoningCard
  agent_outputs?: {
    coach?: unknown
    ayesha?: unknown
    story?: unknown
    quest?: unknown
    action?: unknown
    spot?: unknown
    mechanics?: unknown
    dialogue?: unknown
    memory?: unknown
  }
  team_credit?: ReasoningCard['team_credit']
  validator_passed?: boolean
  review_note?: string | null
  recipe?: Recipe
  play_timeline?: PlayTimeline
}

type PlayTimelineEvent = {
  t?: number
  type?: string
  detail?: string
  planned?: string
  actual?: string
}

type PlayTimeline = {
  recipe_id?: string
  child_id?: string
  hero?: string
  ended?: boolean
  planned_steps?: Array<{ type?: string; spot?: string; character?: string; text?: string }>
  events?: PlayTimelineEvent[]
  points?: number
}

type TestLabProfile = {
  name: string
  age: number
  hero: string
  value: string
  weak_values: string
  strong_values: string
  goals: string
  recent_choices: string
  interests: string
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

type TeamAgentRow = {
  id: string
  owner: string
  job: string
  credit?: string
  tests_status?: string
  tests_passed?: number | null
  tests_flagged?: number | null
  test_count?: number
  sample_output?: unknown
  error?: string
}

let meta = { heroes: ['Yusuf', 'Mariyam'], values: [] as string[], review_mode: false }
let list: Summary[] = []
let selectedId: string | null = null
let selected: ReviewRecord | null = null
let teamAgents: TeamAgentRow[] = []
let generating = false
let showRaw = false
let rejectNote = ''
let genLog: Array<{ label: string; state: 'pending' | 'active' | 'done'; detail?: string }> = []
let showTestLab = true
let testLab: TestLabProfile = {
  name: 'Ayaan',
  age: 10,
  hero: 'Yusuf',
  value: '',
  weak_values: 'sharing, patience',
  strong_values: 'kindness',
  goals: 'Be kinder to siblings; help at home',
  recent_choices: 'Chose to keep the toy yesterday',
  interests: 'animals, football',
}

const TEST_PRESETS: Record<string, TestLabProfile> = {
  ayaan: {
    name: 'Ayaan',
    age: 10,
    hero: 'Yusuf',
    value: 'sharing',
    weak_values: 'sharing, patience',
    strong_values: 'kindness',
    goals: 'Share with Bilal; listen to Ammi',
    recent_choices: 'Kept the ball to himself',
    interests: 'football, yard animals',
  },
  sara: {
    name: 'Sara',
    age: 9,
    hero: 'Mariyam',
    value: 'respect_for_elders',
    weak_values: 'respect_for_elders, gratitude',
    strong_values: 'helping',
    goals: 'Sit with Dada Jan; speak gently',
    recent_choices: 'Ran past Dada Jan without salaam',
    interests: 'stories, drawing',
  },
  hamza: {
    name: 'Noor',
    age: 11,
    hero: 'Mariyam',
    value: 'kindness_to_animals',
    weak_values: 'kindness_to_animals, helping',
    strong_values: 'honesty',
    goals: 'Care for the calf; help in the yard',
    recent_choices: 'Forgot to give water to the animals',
    interests: 'cats, garden',
  },
}

function splitList(s: string): string[] {
  return s
    .split(/[,;\n]/)
    .map((x) => x.trim())
    .filter(Boolean)
}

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
    ${recipe.twist ? `<p><strong>Twist:</strong> ${escapeHtml(twistText(recipe.twist))}</p>` : ''}`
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

function renderTeamAgents(): string {
  const rows = teamAgents.length
    ? teamAgents
    : [
        {
          id: 'fajar_coach',
          owner: 'Fajar',
          job: 'Plans today value and difficulty',
          tests_status: 'unknown',
        },
        {
          id: 'ayesha_story',
          owner: 'Ayesha',
          job: 'Parent listener and story needs',
          tests_status: 'unknown',
        },
        {
          id: 'fatima_quest',
          owner: 'Fatima',
          job: 'Quest steps and moral choice',
          tests_status: 'unknown',
        },
        {
          id: 'areeba_action',
          owner: 'Areeba',
          job: 'Hands-on activities',
          tests_status: 'unknown',
        },
        {
          id: 'aneeqa_spot',
          owner: 'Aneeqa',
          job: 'Spot the problem',
          tests_status: 'unknown',
        },
        {
          id: 'khadija_memory',
          owner: 'Khadija',
          job: 'Memory and parent reports',
          tests_status: 'unknown',
        },
      ]
  return `<div class="team-agents">${rows
    .map((a) => {
      const status = a.tests_status || 'unknown'
      const counts =
        typeof a.tests_passed === 'number'
          ? `${a.tests_passed} passed` +
            (a.tests_flagged ? `, ${a.tests_flagged} flagged` : '') +
            (a.test_count ? ` / ${a.test_count}` : '')
          : a.test_count
            ? `${a.test_count} tests in folder`
            : '—'
      const sample = a.sample_output ? pretty(a.sample_output) : a.error || '(run team status to capture sample)'
      return `<article class="team-card">
        <h3>${escapeHtml(a.owner)} · ${escapeHtml(a.id)}</h3>
        <p>${escapeHtml(a.job)}</p>
        <p class="meta">Tests: <span class="badge ${status === 'pass' ? 'approved' : status === 'fail' ? 'rejected' : 'new'}">${escapeHtml(
          status,
        )}</span> · ${escapeHtml(counts)}</p>
        <pre>${escapeHtml(sample.slice(0, 900))}</pre>
      </article>`
    })
    .join('')}</div>`
}

function renderReasoning(card: ReasoningCard | undefined): string {
  if (!card || (!card.prose && !card.why_value)) {
    return '<p class="empty">No reasoning card on this recipe yet.</p>'
  }
  const child = card.child || {}
  const agents = card.agents || {}
  return `<div class="reasoning-card">
    ${card.from_test_lab ? '<span class="badge fallback">Test Lab</span>' : ''}
    <p class="reasoning-prose">${escapeHtml(card.prose || '')}</p>
    <div class="reasoning-grid">
      <div><h4>Child facts used</h4>
        <ul>
          <li>${escapeHtml(child.name || '—')}${child.age ? `, age ${child.age}` : ''}</li>
          <li>Hero: ${escapeHtml(String(child.hero || '—'))}</li>
          <li>Weak values: ${escapeHtml((child.weak_values || []).join(', ') || '—')}</li>
          <li>Strong values: ${escapeHtml((child.strong_values || []).join(', ') || '—')}</li>
          <li>Parent goals: ${escapeHtml((child.goals || []).join('; ') || '—')}</li>
          <li>Recent choices: ${escapeHtml((child.recent_choices || []).join('; ') || '—')}</li>
        </ul>
      </div>
      <div><h4>Why today</h4>
        <ul>
          <li>${escapeHtml(card.why_value || '')}</li>
          <li>${escapeHtml(card.why_place || '')}</li>
          <li>${escapeHtml(card.why_characters || '')}</li>
          <li>Twist: ${escapeHtml(card.twist || '—')}</li>
        </ul>
      </div>
    </div>
    <h4>Team credit (student agents)</h4>
    <ul class="agent-why">
      <li>${escapeHtml(agents.coach || "Plan by Fajar's Coach Agent")}</li>
      <li>${escapeHtml(agents.ayesha_story || "Story needs by Ayesha's Story Agent")}</li>
      <li>${escapeHtml(agents.fatima_quest || "Quest by Fatima's Quest Agent")}</li>
      <li>${escapeHtml(agents.areeba_action || "Activities by Areeba's Action Agent")}</li>
      <li>${escapeHtml(agents.aneeqa_spot || "Spot the problem by Aneeqa's Spot Agent")}</li>
      <li>${escapeHtml(agents.khadija_memory || "Memory & report by Khadija's Memory Agent")}</li>
    </ul>
    <h4>What each designer did</h4>
    <ul class="agent-why">
      <li><strong>Story Designer:</strong> ${escapeHtml(agents.story_designer || '—')}</li>
      <li><strong>Mechanic Designer:</strong> ${escapeHtml(agents.mechanic_designer || '—')}</li>
      <li><strong>Dialogue Writer:</strong> ${escapeHtml(agents.dialogue_writer || '—')}</li>
      <li><strong>Critic:</strong> ${escapeHtml(agents.critic || '—')}</li>
    </ul>
    ${
      (card.team_credit || []).length
        ? `<p><strong>Credits:</strong> ${escapeHtml(
            (card.team_credit || [])
              .map((c) => (typeof c === 'string' ? c : c.credit || ''))
              .filter(Boolean)
              .join(' · '),
          )}</p>`
        : ''
    }
    ${
      (card.critic_fixes || []).length
        ? `<p><strong>Critic fixes:</strong> ${escapeHtml((card.critic_fixes || []).join('; '))}</p>`
        : ''
    }
  </div>`
}

function renderTrail(record: ReviewRecord): string {
  const timings = record.timings_ms || {}
  const outputs = record.agent_outputs || {}
  const agents = [
    { key: 'fajar_coach', title: "Fajar's Coach", data: outputs.coach },
    { key: 'ayesha_story', title: "Ayesha's Story", data: outputs.ayesha },
    { key: 'story_designer', title: 'Story Designer', data: outputs.story },
    { key: 'fatima_quest', title: "Fatima's Quest", data: outputs.quest },
    { key: 'areeba_action', title: "Areeba's Action", data: outputs.action },
    { key: 'aneeqa_spot', title: "Aneeqa's Spot", data: outputs.spot },
    { key: 'game_mechanic_designer', title: 'Mechanic Designer', data: outputs.mechanics },
    { key: 'dialogue_writer', title: 'Dialogue Writer', data: outputs.dialogue },
    { key: 'khadija_memory', title: "Khadija's Memory", data: outputs.memory },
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
        <button class="rv-btn secondary" id="btn-toggle-lab">${showTestLab ? 'Hide Test Lab' : 'Test Lab'}</button>
        <button class="rv-btn" id="btn-play-test" ${generating ? 'disabled' : ''}>Play test episode</button>
        <button class="rv-btn ghost" id="btn-refresh">Refresh</button>
        <a class="rv-btn ghost" href="/">Open game</a>
      </div>
    </header>

    ${
      showTestLab
        ? `<section class="test-lab panel">
      <div class="panel-head"><span>Test Lab</span><span>watch agents decide</span></div>
      <p class="lab-help">Pick or edit a test child, Generate, watch each agent, then Play with voices.</p>
      <div class="lab-presets">
        <button type="button" class="rv-btn ghost" data-preset="ayaan">Ayaan · sharing</button>
        <button type="button" class="rv-btn ghost" data-preset="sara">Sara · respect</button>
        <button type="button" class="rv-btn ghost" data-preset="hamza">Noor · animals</button>
      </div>
      <div class="lab-grid">
        <label>Name <input id="lab-name" value="${escapeHtml(testLab.name)}" /></label>
        <label>Age <input id="lab-age" type="number" min="5" max="14" value="${testLab.age}" /></label>
        <label>Hero
          <select id="lab-hero">${meta.heroes
            .map(
              (h) =>
                `<option value="${escapeHtml(h)}" ${h === testLab.hero ? 'selected' : ''}>${escapeHtml(h)}</option>`,
            )
            .join('')}</select>
        </label>
        <label>Value
          <select id="lab-value">${valueOpts.replace(
            `value="${escapeHtml(testLab.value)}"`,
            `value="${escapeHtml(testLab.value)}" selected`,
          )}${testLab.value ? '' : ''}</select>
        </label>
        <label class="wide">Weak values <input id="lab-weak" value="${escapeHtml(testLab.weak_values)}" /></label>
        <label class="wide">Strong values <input id="lab-strong" value="${escapeHtml(testLab.strong_values)}" /></label>
        <label class="wide">Parent goals <input id="lab-goals" value="${escapeHtml(testLab.goals)}" /></label>
        <label class="wide">Recent choices <input id="lab-recent" value="${escapeHtml(testLab.recent_choices)}" /></label>
        <label class="wide">Interests <input id="lab-interests" value="${escapeHtml(testLab.interests)}" /></label>
      </div>
      <button class="rv-btn" id="btn-lab-generate" ${generating ? 'disabled' : ''}>
        ${generating ? 'Generating…' : 'Generate from Test Lab'}
      </button>
    </section>`
        : ''
    }

    ${
      generating
        ? `<div class="gen-status"><div>Agents are working…</div><ol>${genLog
            .map(
              (g) =>
                `<li class="${g.state}"><strong>${escapeHtml(g.label)}</strong>${
                  g.state === 'done' ? ' ✓' : g.state === 'active' ? ' …' : ''
                }${g.detail ? `<div class="gen-detail">${escapeHtml(g.detail)}</div>` : ''}</li>`,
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
                        ${sourceBadge(r)}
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

    <section class="panel team-agents-panel">
      <div class="panel-head"><span>Team agents</span><span>${teamAgents.length || 6}</span></div>
      <p class="lab-help">Each specialist, its owner, job, test results and a sample output (for the judges).</p>
      ${renderTeamAgents()}
    </section>
  `

  root.querySelector('#btn-refresh')?.addEventListener('click', () => void boot())
  root.querySelector('#btn-generate')?.addEventListener('click', () => void onGenerate())
  root.querySelector('#btn-toggle-lab')?.addEventListener('click', () => {
    showTestLab = !showTestLab
    render()
  })
  root.querySelector('#btn-lab-generate')?.addEventListener('click', () => void onTestLabGenerate())
  root.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.preset || ''
      if (TEST_PRESETS[key]) {
        testLab = { ...TEST_PRESETS[key] }
        render()
      }
    })
  })
  const syncLabField = (sel: string, apply: (v: string) => void) => {
    const el = root.querySelector<HTMLInputElement | HTMLSelectElement>(sel)
    el?.addEventListener('change', () => apply(el.value))
    el?.addEventListener('input', () => apply(el.value))
  }
  syncLabField('#lab-name', (v) => {
    testLab.name = v
  })
  syncLabField('#lab-age', (v) => {
    testLab.age = Number(v) || 10
  })
  syncLabField('#lab-hero', (v) => {
    testLab.hero = v
  })
  syncLabField('#lab-value', (v) => {
    testLab.value = v
  })
  syncLabField('#lab-weak', (v) => {
    testLab.weak_values = v
  })
  syncLabField('#lab-strong', (v) => {
    testLab.strong_values = v
  })
  syncLabField('#lab-goals', (v) => {
    testLab.goals = v
  })
  syncLabField('#lab-recent', (v) => {
    testLab.recent_choices = v
  })
  syncLabField('#lab-interests', (v) => {
    testLab.interests = v
  })
  const labVal = root.querySelector<HTMLSelectElement>('#lab-value')
  if (labVal && testLab.value) labVal.value = testLab.value

  root.querySelectorAll<HTMLButtonElement>('.recipe-card').forEach((btn) => {
    btn.addEventListener('click', () => void select(btn.dataset.id || ''))
  })
  root.querySelector('#btn-approve')?.addEventListener('click', () => void onApprove())
  root.querySelector('#btn-reject')?.addEventListener('click', () => void onReject())
  root.querySelector('#btn-play')?.addEventListener('click', () => onPlay(false))
  root.querySelector('#btn-play-inspector')?.addEventListener('click', () => onPlay(true))
  root.querySelector('#btn-play-test')?.addEventListener('click', () => void onPlayTestEpisode())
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

function twistText(raw: unknown): string {
  if (raw && typeof raw === 'object') {
    const o = raw as { description?: string; text?: string }
    return String(o.description || o.text || '')
  }
  return String(raw || '')
}

/** Where a story came from. Library stories are hand-written backups, not agent work. */
function sourceOf(r: { source?: string; fallback_used?: boolean; agents_ran?: string[] }): string {
  const src = String(r.source || '').toLowerCase()
  if (src) return src
  if ((r.agents_ran || []).includes('library_pick')) return 'library'
  return r.fallback_used ? 'fallback' : 'agent'
}

function sourceBadge(r: { source?: string; fallback_used?: boolean; agents_ran?: string[] }): string {
  const src = sourceOf(r)
  if (src === 'director') return '<span class="badge ok" title="Written live by the writers\' room">WRITERS\' ROOM</span>'
  if (src === 'library') return '<span class="badge fallback" title="Hand-written backup story, no agent wrote it">LIBRARY</span>'
  if (src === 'fallback') return '<span class="badge fallback">FALLBACK</span>'
  return '<span class="badge ok">AGENT</span>'
}

function renderDetail(record: ReviewRecord): string {
  const recipe = record.recipe || {}
  return `
    <h1 class="detail-title">${escapeHtml(record.title || recipe.title || record.recipe_id)}</h1>
    <div class="meta">
      <span class="badge ${escapeHtml(record.status || 'new')}">${escapeHtml(record.status || 'new')}</span>
      ${
        sourceOf(record) === 'director' || sourceOf(record) === 'library'
          ? sourceBadge(record)
          : record.fallback_used
          ? `<span class="badge fallback">FALLBACK</span>${
              (record as { fallback_kind?: string }).fallback_kind
                ? ` <span class="meta">(${escapeHtml(String((record as { fallback_kind?: string }).fallback_kind))})</span>`
                : ''
            }`
          : '<span class="badge ok">AGENT</span>'
      }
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
      <button class="rv-btn secondary" id="btn-play-inspector">Play with Inspector</button>
      <button class="rv-btn ghost" id="btn-raw">${showRaw ? 'Hide raw JSON' : 'Show raw JSON'}</button>
    </div>

    <div class="section">
      <h2>Why this story</h2>
      ${renderReasoning(record.reasoning)}
    </div>

    <div class="section">
      <h2>Replay timeline</h2>
      ${renderReplay(record.play_timeline)}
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
    const team = await api<{ agents: TeamAgentRow[] }>('/review/team-agents')
    teamAgents = team.agents || []
  } catch {
    teamAgents = []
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

function onPlay(withInspector = false): void {
  if (!selectedId) return
  const qs = new URLSearchParams({ recipe: selectedId })
  if (withInspector) qs.set('inspector', '1')
  window.open(`/?${qs.toString()}`, '_blank')
}

function renderReplay(timeline?: PlayTimeline): string {
  if (!timeline || (!(timeline.events || []).length && !(timeline.planned_steps || []).length)) {
    return '<p class="empty">No play session yet. Play this recipe in the game to record a replay.</p>'
  }
  const planned = (timeline.planned_steps || [])
    .map(
      (p, i) =>
        `<li><strong>${i + 1}. ${escapeHtml(String(p.type || 'step'))}</strong> ${escapeHtml(
          [p.spot, p.character, p.text].filter(Boolean).join(' · '),
        )}</li>`,
    )
    .join('')
  const events = (timeline.events || [])
    .map(
      (e) =>
        `<li><span class="meta">t=${escapeHtml(String(e.t ?? '—'))}</span> · <strong>${escapeHtml(
          String(e.type || 'event'),
        )}</strong> ${escapeHtml(String(e.detail || ''))}${
          e.planned ? ` <span class="meta">(planned: ${escapeHtml(String(e.planned))})</span>` : ''
        }</li>`,
    )
    .join('')
  return `
    <p class="meta">Child ${escapeHtml(String(timeline.child_id || '—'))} · hero ${escapeHtml(
      String(timeline.hero || '—'),
    )} · points ${escapeHtml(String(timeline.points ?? '—'))}${
      timeline.ended ? ' · ended' : ''
    }</p>
    <div class="replay-cols">
      <div><h3>Agent planned</h3><ol>${planned || '<li class="empty">—</li>'}</ol></div>
      <div><h3>Child did</h3><ol>${events || '<li class="empty">—</li>'}</ol></div>
    </div>
  `
}

async function onPlayTestEpisode(): Promise<void> {
  if (generating) return
  generating = true
  showTestLab = true
  genLog = [
    { label: "Fajar's Coach", state: 'active' },
    { label: "Ayesha's Story", state: 'pending' },
    { label: 'Story Designer', state: 'pending' },
    { label: "Fatima's Quest", state: 'pending' },
    { label: "Areeba's Action", state: 'pending' },
    { label: "Aneeqa's Spot", state: 'pending' },
    { label: 'Mechanic Designer', state: 'pending' },
    { label: 'Dialogue Writer', state: 'pending' },
    { label: 'Critic', state: 'pending' },
  ]
  render()
  toast('Generating a test episode…')
  try {
    const body = {
      name: testLab.name,
      age: testLab.age,
      hero: testLab.hero,
      value: testLab.value || undefined,
      weak_values: testLab.weak_values
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      strong_values: testLab.strong_values
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      goals: testLab.goals
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      recent_choices: testLab.recent_choices
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      interests: testLab.interests
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      child_id: `play_test_${Date.now()}`,
    }
    const record = await api<ReviewRecord>('/review/test-lab/generate', {
      method: 'POST',
      body: JSON.stringify(body),
    })
    selectedId = record.recipe_id
    selected = record
    fillGenLogFromRecord(record)
    toast('Opening game with Inspector…')
    const qs = new URLSearchParams({
      recipe: String(record.recipe_id),
      inspector: '1',
    })
    window.open(`/?${qs.toString()}`, '_blank')
    await boot()
  } catch (err) {
    toast(String(err))
    genLog = genLog.map((g) => ({ ...g, state: g.state === 'active' ? 'done' : g.state }))
  } finally {
    generating = false
    render()
  }
}

function fillGenLogFromRecord(record: ReviewRecord): void {
  const outs = record.agent_outputs || {}
  const story = outs.story as { title?: string; premise?: string } | null
  const mech = outs.mechanics as { place?: string; title?: string } | null
  const reason = record.reasoning
  const agents = reason?.agents || {}
  genLog = [
    { label: "Fajar's Coach", state: 'done', detail: agents.coach },
    { label: "Ayesha's Story", state: 'done', detail: agents.ayesha_story },
    {
      label: 'Story Designer',
      state: 'done',
      detail: story?.title
        ? `${story.title}${story.premise ? ` — ${String(story.premise).slice(0, 120)}` : ''}`
        : agents.story_designer,
    },
    { label: "Fatima's Quest", state: 'done', detail: agents.fatima_quest },
    { label: "Areeba's Action", state: 'done', detail: agents.areeba_action },
    { label: "Aneeqa's Spot", state: 'done', detail: agents.aneeqa_spot },
    {
      label: 'Mechanic Designer',
      state: 'done',
      detail: mech?.place
        ? `Place: ${mech.place}${mech.title ? ` · ${mech.title}` : ''}`
        : agents.mechanic_designer,
    },
    {
      label: 'Dialogue Writer',
      state: 'done',
      detail: agents.dialogue_writer || (outs.dialogue ? 'Dialogue polished' : 'Skipped'),
    },
    {
      label: 'Critic',
      state: 'done',
      detail: agents.critic || `Score ${scoreLabel(record.critic_score)}`,
    },
    {
      label: 'Reasoning card saved',
      state: 'done',
      detail: reason?.prose?.slice(0, 160),
    },
  ]
}

async function runGenerate(body: Record<string, unknown>, path = '/review/generate'): Promise<void> {
  if (generating) return
  generating = true
  genLog = [
    { label: "Fajar's Coach", state: 'active', detail: 'Planning value & difficulty…' },
    { label: "Ayesha's Story", state: 'pending' },
    { label: 'Story Designer', state: 'pending' },
    { label: "Fatima's Quest", state: 'pending' },
    { label: "Areeba's Action", state: 'pending' },
    { label: "Aneeqa's Spot", state: 'pending' },
    { label: 'Mechanic Designer', state: 'pending' },
    { label: 'Dialogue Writer', state: 'pending' },
    { label: 'Critic', state: 'pending' },
    { label: 'Reasoning card', state: 'pending' },
  ]
  render()

  const tick = window.setInterval(() => {
    const i = genLog.findIndex((g) => g.state === 'active')
    if (i >= 0 && i < genLog.length - 1) {
      genLog[i].state = 'done'
      genLog[i + 1].state = 'active'
      if (i === 0) genLog[i].detail = genLog[i].detail || 'Drafting premise, cast, twist…'
      if (i === 1) genLog[i].detail = 'Staging scenes at real spots…'
      if (i === 2) genLog[i].detail = 'Writing character voices…'
      if (i === 3) genLog[i].detail = 'Scoring grounded world & choice…'
      render()
    }
  }, 2400)

  try {
    const record = await api<ReviewRecord>(
      path,
      { method: 'POST', body: JSON.stringify(body) },
      180_000,
    )
    fillGenLogFromRecord(record)
    selectedId = record.recipe_id
    selected = record
    toast(record.fallback_used ? 'Generated (fallback)' : 'Generated')
    render()
    await boot()
  } catch (err) {
    toast(String(err))
  } finally {
    window.clearInterval(tick)
    generating = false
    render()
  }
}

async function onGenerate(): Promise<void> {
  const hero = (root.querySelector('#gen-hero') as HTMLSelectElement | null)?.value || 'Yusuf'
  const value = (root.querySelector('#gen-value') as HTMLSelectElement | null)?.value || ''
  await runGenerate({
    hero,
    value: value || null,
    child_id: `review_${Date.now().toString(36)}`,
  })
}

async function onTestLabGenerate(): Promise<void> {
  await runGenerate(
    {
      name: testLab.name,
      age: testLab.age,
      hero: testLab.hero,
      value: testLab.value || null,
      weak_values: splitList(testLab.weak_values),
      strong_values: splitList(testLab.strong_values),
      goals: splitList(testLab.goals),
      recent_choices: splitList(testLab.recent_choices),
      interests: splitList(testLab.interests),
      child_id: `test_lab_${Date.now().toString(36)}`,
    },
    '/review/test-lab/generate',
  )
}

void boot()

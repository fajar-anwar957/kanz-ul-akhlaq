/**
 * In-game Agent Inspector (press I). Shows recipe source, team credit, steps, live events.
 */
import type { SceneRecipe } from '../agent/types'
import type { FallbackCause } from '../agent/AgentClient'

type StepRow = { id: string; type: string; label: string; done: boolean }

export interface InspectorController {
  open(): void
  close(): void
  toggle(): void
  isOpen(): boolean
  setSource(source: 'AGENT' | 'BACKUP' | 'FALLBACK', reason: string, cause?: FallbackCause): void
  setRecipe(
    recipe: SceneRecipe,
    meta: { source: 'AGENT' | 'BACKUP' | 'FALLBACK'; reason: string; cause?: FallbackCause },
  ): void
  setZone(zoneId: string | null, hint?: string): void
  setSteps(steps: StepRow[]): void
  markStepDone(index: number): void
  pushEvent(line: string): void
  pushDirector(line: string): void
  dispose(): void
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const TEAM_LABELS: Array<{ key: string; label: string }> = [
  { key: 'coach', label: 'Coach (Fajar)' },
  { key: 'ayesha', label: 'Story (Ayesha)' },
  { key: 'quest', label: 'Quest (Fatima)' },
  { key: 'action', label: 'Action (Areeba)' },
  { key: 'spot', label: 'Spot (Aneeqa)' },
  { key: 'story', label: 'Story Designer' },
  { key: 'mechanics', label: 'Mechanic Designer' },
  { key: 'dialogue', label: 'Dialogue Writer' },
  { key: 'critic', label: 'Critic' },
  { key: 'memory', label: 'Memory (Khadija)' },
]

export function createAgentInspector(): InspectorController {
  let openState = false
  let source: 'AGENT' | 'BACKUP' | 'FALLBACK' = 'BACKUP'
  let reason = ''
  let cause: FallbackCause | undefined
  let recipe: SceneRecipe | null = null
  let zoneId: string | null = null
  let zoneHint = ''
  let steps: StepRow[] = []
  const events: string[] = []
  const director: string[] = []

  const root = document.createElement('aside')
  root.id = 'agent-inspector'
  root.className = 'agent-inspector hidden'
  root.innerHTML = `<header><h2>Agent Inspector</h2><button type="button" id="insp-close" aria-label="Close">×</button></header><div class="insp-body"></div>`
  document.body.appendChild(root)
  root.querySelector('#insp-close')?.addEventListener('click', () => close())

  if (!document.getElementById('agent-inspector-style')) {
    const style = document.createElement('style')
    style.id = 'agent-inspector-style'
    style.textContent = `
      .agent-inspector {
        position: fixed; top: 12px; right: 12px; width: min(380px, 92vw); max-height: 88vh;
        overflow: auto; z-index: 60; background: rgba(1,40,70,0.92); color: #e3f2fd;
        border-radius: 14px; padding: 12px 14px; font: 13px/1.4 "Baloo 2", system-ui, sans-serif;
        box-shadow: 0 12px 32px rgba(0,0,0,0.35); backdrop-filter: blur(6px);
      }
      .agent-inspector.hidden { display: none; }
      .agent-inspector header { display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; }
      .agent-inspector h2 { margin:0; font-size:1.1rem; }
      .agent-inspector h3 { margin:12px 0 4px; font-size:0.95rem; color:#81d4fa; }
      .agent-inspector #insp-close { background:transparent; border:0; color:#fff; font-size:1.4rem; cursor:pointer; }
      .agent-inspector .badge { display:inline-block; padding:2px 8px; border-radius:999px; font-weight:700; }
      .agent-inspector .badge.agent { background:#2e7d32; }
      .agent-inspector .badge.backup { background:#ef6c00; }
      .agent-inspector .badge.fallback { background:#c62828; }
      .agent-inspector ul { margin:4px 0 0; padding-left:18px; }
      .agent-inspector li.done { color:#a5d6a7; }
      .agent-inspector .muted { color:#90caf9; }
      .agent-inspector pre { white-space:pre-wrap; font-size:11px; background:rgba(0,0,0,0.25); padding:6px; border-radius:8px; max-height:120px; overflow:auto; }
    `
    document.head.appendChild(style)
  }

  function teamCreditHtml(): string {
    const outputs = (recipe as { agent_outputs?: Record<string, unknown>; team_credit?: unknown[] } | null)
      ?.agent_outputs
    const credit = (recipe as { team_credit?: Array<{ credit?: string }> } | null)?.team_credit
    const reasoning = (recipe as { reasoning?: { agents?: Record<string, string> } } | null)?.reasoning
    const lines: string[] = []
    if (Array.isArray(credit) && credit.length) {
      for (const c of credit) {
        if (typeof c === 'string') lines.push(c)
        else if (c?.credit) lines.push(c.credit)
      }
    } else if (reasoning?.agents) {
      for (const [k, v] of Object.entries(reasoning.agents)) {
        if (v) lines.push(`${k}: ${v}`)
      }
    } else if (outputs) {
      for (const row of TEAM_LABELS) {
        if (outputs[row.key] != null) lines.push(`${row.label}: contributed`)
      }
    }
    if (!lines.length) return '<p class="muted">No team credit on this recipe.</p>'
    return `<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`
  }

  function render(): void {
    const body = root.querySelector('.insp-body')
    if (!body) return
    const critic = (recipe as { critic_score?: number } | null)?.critic_score
    body.innerHTML = `
      <p><span class="badge ${
        source === 'AGENT' ? 'agent' : source === 'FALLBACK' ? 'fallback' : 'backup'
      }">${source}</span>
      <span class="muted"> ${esc(reason || '')}${cause ? ` · ${esc(cause)}` : ''}</span></p>
      <h3>Story</h3>
      <p><strong>${esc(recipe?.title || '—')}</strong><br/>
      Value: ${esc(String(recipe?.value || '—').replace(/_/g, ' '))}<br/>
      Place: ${esc(String(recipe?.place || '—'))}<br/>
      Critic: ${typeof critic === 'number' ? critic.toFixed(1) : '—'}</p>
      <h3>Activity zone</h3>
      <p>${zoneId ? esc(zoneId) : '<span class="muted">none</span>'}${
        zoneHint ? `<br/><span class="muted">${esc(zoneHint)}</span>` : ''
      }</p>
      <h3>Team agents</h3>
      ${teamCreditHtml()}
      <h3>Steps</h3>
      <ul>${
        steps.length
          ? steps
              .map(
                (s, i) =>
                  `<li class="${s.done ? 'done' : ''}">${i + 1}. ${esc(s.type)} — ${esc(s.label)}${
                    s.done ? ' ✓' : ''
                  }</li>`,
              )
              .join('')
          : '<li class="muted">No steps yet</li>'
      }</ul>
      <h3>Live events</h3>
      <pre>${esc(events.slice(-12).join('\n') || '(none yet)')}</pre>
      <h3>Live Director</h3>
      <pre>${esc(director.slice(-6).join('\n') || '(none)')}</pre>
    `
  }

  function open() {
    openState = true
    root.classList.remove('hidden')
    render()
  }
  function close() {
    openState = false
    root.classList.add('hidden')
  }

  return {
    open,
    close,
    toggle() {
      if (openState) close()
      else open()
    },
    isOpen: () => openState,
    setSource(src, r, c) {
      source = src
      reason = r
      cause = c
      if (openState) render()
    },
    setRecipe(r, meta) {
      recipe = r
      source = meta.source
      reason = meta.reason
      cause = meta.cause
      const flat: StepRow[] = []
      for (const sc of r.scenes || []) {
        for (const st of sc.steps || []) {
          flat.push({
            id: `${sc.id}:${st.type}`,
            type: st.type,
            label: st.spot || st.character || st.text || st.prompt || st.type,
            done: false,
          })
        }
      }
      steps = flat
      // Preview the first scene's planned zone until RecipePlayer activates it
      const z0 = r.scenes?.[0]?.activity_zone
      if (typeof z0 === 'string') {
        zoneId = z0
        zoneHint = 'Planned activity zone'
      } else if (z0 && typeof z0 === 'object' && z0.id) {
        zoneId = z0.id
        zoneHint = z0.hint || z0.label || 'Planned activity zone'
      }
      if (openState) render()
    },
    setZone(id, hint) {
      zoneId = id
      zoneHint = hint || ''
      if (openState) render()
    },
    setSteps(s) {
      steps = s
      if (openState) render()
    },
    markStepDone(index) {
      if (steps[index]) steps[index].done = true
      if (openState) render()
    },
    pushEvent(line) {
      events.push(`${new Date().toLocaleTimeString()} ${line}`)
      if (openState) render()
    },
    pushDirector(line) {
      director.push(`${new Date().toLocaleTimeString()} ${line}`)
      if (openState) render()
    },
    dispose() {
      root.remove()
    },
  }
}

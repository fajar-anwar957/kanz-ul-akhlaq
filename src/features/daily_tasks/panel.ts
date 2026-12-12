import { AGENT_API_BASE } from '../../game/agentConfig'
import {
  DEFAULT_TASKS,
  STATUS_LABEL,
  type DailyTaskDef,
  type DailyTasksStore,
  type DayRecord,
  type TaskStatus,
} from './types'
import {
  computeStreak,
  countDone,
  getDayRecord,
  lastSevenDays,
  loadStore,
  saveStore,
  setTaskState,
  todayKey,
} from './storage'

const ROOT_ID = 'daily-tasks-root'
const STYLE_ID = 'daily-tasks-styles'
const VERIFY_FAIL_MESSAGE = 'Could not check right now, try again'

let store: DailyTasksStore = loadStore()
let rootEl: HTMLDivElement | null = null
let onCloseCb: (() => void) | null = null
const objectUrls = new Set<string>()
let kindBanner: { text: string; tone: 'ok' | 'retry' | 'error' } | null = null
let kindBannerTimer: ReturnType<typeof setTimeout> | null = null
let verifyingTaskId: string | null = null

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
    #${ROOT_ID} {
      --dt-sky: #7ec8e3;
      --dt-mint: #5ecf9a;
      --dt-leaf: #2f9e6b;
      --dt-sun: #ffd56a;
      --dt-coral: #ff8a6b;
      --dt-ink: #1f3d32;
      --dt-card: #ffffff;
      --dt-soft: #e8f7f0;
      position: fixed;
      inset: 0;
      z-index: 80;
      display: flex;
      align-items: stretch;
      justify-content: center;
      font-family: "Trebuchet MS", "Segoe UI", sans-serif;
      background:
        radial-gradient(ellipse at 20% 0%, rgba(126, 200, 227, 0.55), transparent 55%),
        radial-gradient(ellipse at 90% 10%, rgba(255, 213, 106, 0.45), transparent 45%),
        linear-gradient(165deg, #b8e8d8 0%, #7ec8e3 45%, #ffe6a8 100%);
      overflow: auto;
      -webkit-overflow-scrolling: touch;
    }
    #${ROOT_ID}.hidden { display: none; }
    #${ROOT_ID} * { box-sizing: border-box; }
    #${ROOT_ID} .dt-shell {
      width: min(720px, 100%);
      margin: 0 auto;
      padding: 16px 14px 28px;
      display: flex;
      flex-direction: column;
      gap: 14px;
      min-height: 100%;
    }
    #${ROOT_ID} .dt-top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }
    #${ROOT_ID} .dt-brand {
      color: var(--dt-ink);
    }
    #${ROOT_ID} .dt-brand h1 {
      margin: 0;
      font-size: clamp(1.55rem, 5vw, 2.1rem);
      letter-spacing: 0.02em;
      line-height: 1.15;
      text-shadow: 0 2px 0 rgba(255,255,255,0.45);
    }
    #${ROOT_ID} .dt-brand p {
      margin: 6px 0 0;
      font-size: 0.95rem;
      color: rgba(31, 61, 50, 0.82);
      max-width: 28ch;
    }
    #${ROOT_ID} .dt-close {
      flex-shrink: 0;
      width: 48px;
      height: 48px;
      border: none;
      border-radius: 16px;
      background: rgba(255,255,255,0.88);
      color: var(--dt-ink);
      font-size: 1.4rem;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 6px 16px rgba(31, 61, 50, 0.12);
      touch-action: manipulation;
    }
    #${ROOT_ID} .dt-close:active { transform: scale(0.94); }
    #${ROOT_ID} .dt-progress-card,
    #${ROOT_ID} .dt-streak-card {
      background: var(--dt-card);
      border-radius: 22px;
      padding: 16px 18px;
      box-shadow: 0 10px 24px rgba(31, 61, 50, 0.12);
    }
    #${ROOT_ID} .dt-progress-label {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 8px;
      margin-bottom: 10px;
      color: var(--dt-ink);
      font-weight: 700;
      font-size: 1.05rem;
    }
    #${ROOT_ID} .dt-bar {
      height: 18px;
      border-radius: 999px;
      background: var(--dt-soft);
      overflow: hidden;
      box-shadow: inset 0 2px 4px rgba(31, 61, 50, 0.08);
    }
    #${ROOT_ID} .dt-bar > span {
      display: block;
      height: 100%;
      width: 0%;
      border-radius: inherit;
      background: linear-gradient(90deg, var(--dt-mint), var(--dt-leaf));
      transition: width 0.45s cubic-bezier(0.34, 1.4, 0.64, 1);
    }
    #${ROOT_ID} .dt-streak-row {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 12px;
    }
    #${ROOT_ID} .dt-flame {
      font-size: 2rem;
      line-height: 1;
      filter: drop-shadow(0 3px 0 rgba(255, 138, 107, 0.35));
      animation: dt-flame-bob 1.6s ease-in-out infinite;
    }
    @keyframes dt-flame-bob {
      0%, 100% { transform: translateY(0) scale(1); }
      50% { transform: translateY(-3px) scale(1.06); }
    }
    #${ROOT_ID} .dt-streak-text {
      color: var(--dt-ink);
      font-weight: 800;
      font-size: 1.2rem;
    }
    #${ROOT_ID} .dt-streak-sub {
      color: rgba(31, 61, 50, 0.7);
      font-size: 0.85rem;
      font-weight: 600;
    }
    #${ROOT_ID} .dt-week {
      display: grid;
      grid-template-columns: repeat(7, 1fr);
      gap: 6px;
    }
    #${ROOT_ID} .dt-day {
      text-align: center;
      border-radius: 14px;
      padding: 8px 2px;
      background: var(--dt-soft);
      color: var(--dt-ink);
      font-size: 0.72rem;
      font-weight: 700;
    }
    #${ROOT_ID} .dt-day.done {
      background: linear-gradient(160deg, var(--dt-mint), var(--dt-leaf));
      color: #fff;
      box-shadow: 0 4px 10px rgba(47, 158, 107, 0.28);
    }
    #${ROOT_ID} .dt-day.today {
      outline: 3px solid var(--dt-sun);
      outline-offset: 1px;
    }
    #${ROOT_ID} .dt-day .dot {
      display: block;
      margin: 4px auto 0;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: rgba(31, 61, 50, 0.2);
    }
    #${ROOT_ID} .dt-day.done .dot { background: #fff; }
    #${ROOT_ID} .dt-list {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    #${ROOT_ID} .dt-card {
      background: var(--dt-card);
      border-radius: 22px;
      padding: 14px 14px 16px;
      box-shadow: 0 10px 22px rgba(31, 61, 50, 0.11);
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 12px 14px;
      align-items: start;
      transition: transform 0.25s cubic-bezier(0.34, 1.45, 0.64, 1);
    }
    #${ROOT_ID} .dt-card.bounce {
      animation: dt-bounce 0.55s cubic-bezier(0.34, 1.55, 0.64, 1);
    }
    @keyframes dt-bounce {
      0% { transform: scale(0.92); }
      45% { transform: scale(1.06); }
      100% { transform: scale(1); }
    }
    #${ROOT_ID} .dt-emoji {
      width: 56px;
      height: 56px;
      border-radius: 18px;
      background: linear-gradient(145deg, #fff4d0, #ffe0c2);
      display: grid;
      place-items: center;
      font-size: 1.75rem;
      box-shadow: inset 0 -3px 0 rgba(31, 61, 50, 0.06);
    }
    #${ROOT_ID} .dt-card-main { min-width: 0; }
    #${ROOT_ID} .dt-card-title {
      margin: 0 0 6px;
      color: var(--dt-ink);
      font-size: 1.12rem;
      font-weight: 800;
      line-height: 1.25;
    }
    #${ROOT_ID} .dt-status {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 12px;
      border-radius: 999px;
      font-size: 0.82rem;
      font-weight: 800;
      letter-spacing: 0.01em;
    }
    #${ROOT_ID} .dt-status.todo {
      background: #fff1c9;
      color: #8a5a00;
    }
    #${ROOT_ID} .dt-status.waiting {
      background: #d9ecff;
      color: #1a5f9c;
    }
    #${ROOT_ID} .dt-status.done {
      background: #d4f5e4;
      color: #1d6b48;
    }
    #${ROOT_ID} .dt-actions {
      grid-column: 1 / -1;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
    }
    #${ROOT_ID} .dt-photo-btn {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 48px;
      padding: 12px 18px;
      border: none;
      border-radius: 16px;
      background: linear-gradient(160deg, var(--dt-coral), #ff6b4a);
      color: #fff;
      font-size: 1rem;
      font-weight: 800;
      cursor: pointer;
      box-shadow: 0 8px 16px rgba(255, 107, 74, 0.35);
      touch-action: manipulation;
    }
    #${ROOT_ID} .dt-photo-btn:active { transform: scale(0.96); }
    #${ROOT_ID} .dt-photo-btn:disabled {
      opacity: 0.55;
      cursor: default;
      box-shadow: none;
    }
    #${ROOT_ID} .dt-photo-btn input {
      position: absolute;
      inset: 0;
      opacity: 0;
      cursor: pointer;
      width: 100%;
      height: 100%;
    }
    #${ROOT_ID} .dt-preview {
      width: 72px;
      height: 72px;
      border-radius: 16px;
      object-fit: cover;
      background: var(--dt-soft);
      box-shadow: 0 4px 12px rgba(31, 61, 50, 0.15);
      border: 3px solid #fff;
    }
    #${ROOT_ID} .dt-banner {
      border-radius: 18px;
      padding: 14px 16px;
      font-weight: 800;
      font-size: 1.02rem;
      line-height: 1.35;
      color: var(--dt-ink);
      box-shadow: 0 8px 18px rgba(31, 61, 50, 0.12);
      animation: dt-banner-in 0.35s ease both;
    }
    #${ROOT_ID} .dt-banner.ok {
      background: linear-gradient(160deg, #d4f5e4, #b8f0d2);
    }
    #${ROOT_ID} .dt-banner.retry {
      background: linear-gradient(160deg, #fff1c9, #ffe6a0);
    }
    #${ROOT_ID} .dt-banner.error {
      background: linear-gradient(160deg, #ffe0d6, #ffcfc2);
    }
    @keyframes dt-banner-in {
      from { opacity: 0; transform: translateY(-8px); }
      to { opacity: 1; transform: translateY(0); }
    }
    #${ROOT_ID} .dt-photo-btn.busy {
      opacity: 0.7;
      pointer-events: none;
    }
    #${ROOT_ID} .dt-confetti {
      pointer-events: none;
      position: fixed;
      inset: 0;
      overflow: hidden;
      z-index: 90;
    }
    #${ROOT_ID} .dt-confetti i {
      position: absolute;
      top: -12px;
      width: 10px;
      height: 14px;
      border-radius: 3px;
      opacity: 0.95;
      animation: dt-fall linear forwards;
    }
    @keyframes dt-fall {
      0% { transform: translateY(0) rotate(0deg); opacity: 1; }
      100% { transform: translateY(110vh) rotate(540deg); opacity: 0.2; }
    }
    @media (min-width: 640px) {
      #${ROOT_ID} .dt-shell { padding: 24px 20px 36px; gap: 16px; }
      #${ROOT_ID} .dt-list {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 14px;
      }
      #${ROOT_ID} .dt-card { min-height: 100%; }
    }
  `
  document.head.appendChild(style)
}

function revokePreview(url?: string): void {
  if (!url || !url.startsWith('blob:')) return
  try {
    URL.revokeObjectURL(url)
  } catch {
    /* ignore */
  }
  objectUrls.delete(url)
}

function celebrate(): void {
  if (!rootEl) return
  const layer = document.createElement('div')
  layer.className = 'dt-confetti'
  layer.setAttribute('aria-hidden', 'true')
  const colors = ['#ff8a6b', '#ffd56a', '#5ecf9a', '#7ec8e3', '#ff9ecf', '#fff']
  for (let i = 0; i < 28; i++) {
    const bit = document.createElement('i')
    bit.style.left = `${Math.random() * 100}%`
    bit.style.background = colors[i % colors.length]
    bit.style.animationDuration = `${1.1 + Math.random() * 1.2}s`
    bit.style.animationDelay = `${Math.random() * 0.25}s`
    bit.style.transform = `rotate(${Math.random() * 90}deg)`
    layer.appendChild(bit)
  }
  rootEl.appendChild(layer)
  window.setTimeout(() => layer.remove(), 2200)
}

function showKindMessage(text: string, tone: 'ok' | 'retry' | 'error' = 'retry'): void {
  kindBanner = { text, tone }
  if (kindBannerTimer) clearTimeout(kindBannerTimer)
  kindBannerTimer = setTimeout(() => {
    kindBanner = null
    kindBannerTimer = null
    if (rootEl && !rootEl.classList.contains('hidden')) paint()
  }, 5200)
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result || '')
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(reader.error || new Error('read failed'))
    reader.readAsDataURL(file)
  })
}

function agentBase(): string {
  return String(AGENT_API_BASE || '/agent-api').replace(/\/$/, '')
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function daySnapshot(): DayRecord {
  return getDayRecord(store, todayKey())
}

function renderProgress(day: DayRecord): string {
  const total = DEFAULT_TASKS.length
  const done = countDone(day)
  const pct = total ? Math.round((done / total) * 100) : 0
  return `
    <div class="dt-progress-card">
      <div class="dt-progress-label">
        <span>${done} of ${total} done today</span>
        <span>${pct}%</span>
      </div>
      <div class="dt-bar" role="progressbar" aria-valuenow="${done}" aria-valuemin="0" aria-valuemax="${total}">
        <span style="width:${pct}%"></span>
      </div>
    </div>
  `
}

function renderStreak(): string {
  const streak = computeStreak(store)
  const week = lastSevenDays(store)
  const days = week
    .map(
      (d) => `
      <div class="dt-day${d.done ? ' done' : ''}${d.isToday ? ' today' : ''}" title="${d.key}">
        ${d.label}
        <span class="dot"></span>
      </div>`,
    )
    .join('')
  return `
    <div class="dt-streak-card">
      <div class="dt-streak-row">
        <span class="dt-flame" aria-hidden="true">🔥</span>
        <div>
          <div class="dt-streak-text">${streak} day streak</div>
          <div class="dt-streak-sub">A day counts when you finish at least one task</div>
        </div>
      </div>
      <div class="dt-week">${days}</div>
    </div>
  `
}

function renderCard(task: DailyTaskDef, day: DayRecord): string {
  const state = day.tasks[task.id] || { status: 'todo' as TaskStatus }
  const status = state.status
  const busy = verifyingTaskId === task.id
  const disabled = status === 'done' || busy ? 'disabled' : ''
  const busyClass = busy ? ' busy' : ''
  const btnLabel = busy ? '⏳ Checking…' : '📷 Add photo'
  const preview = state.photoPreview
    ? `<img class="dt-preview" src="${state.photoPreview}" alt="Photo for ${task.title}" />`
    : ''
  return `
    <article class="dt-card" data-task-id="${task.id}" data-status="${status}">
      <div class="dt-emoji" aria-hidden="true">${task.emoji}</div>
      <div class="dt-card-main">
        <h2 class="dt-card-title">${task.title}</h2>
        <span class="dt-status ${status}">${STATUS_LABEL[status]}</span>
      </div>
      <div class="dt-actions">
        <label class="dt-photo-btn${busyClass}">
          ${btnLabel}
          <input type="file" accept="image/*" capture="environment" data-task-id="${task.id}" ${disabled} />
        </label>
        ${preview}
      </div>
    </article>
  `
}

function paint(bounceTaskId?: string): void {
  if (!rootEl) return
  const day = daySnapshot()
  const banner = kindBanner
    ? `<div class="dt-banner ${kindBanner.tone}" role="status">${escapeHtml(kindBanner.text)}</div>`
    : ''
  rootEl.innerHTML = `
    <div class="dt-shell">
      <div class="dt-top">
        <div class="dt-brand">
          <h1>Daily Tasks</h1>
          <p>Little kind deeds for today — snap a photo when you finish!</p>
        </div>
        <button type="button" class="dt-close" aria-label="Close">✕</button>
      </div>
      ${banner}
      ${renderProgress(day)}
      ${renderStreak()}
      <div class="dt-list">
        ${DEFAULT_TASKS.map((t) => renderCard(t, day)).join('')}
      </div>
    </div>
  `

  rootEl.querySelector('.dt-close')?.addEventListener('click', () => closeDailyTasksPanel())

  rootEl.querySelectorAll<HTMLInputElement>('input[type="file"][data-task-id]').forEach((input) => {
    input.addEventListener('change', () => {
      const taskId = input.dataset.taskId
      const file = input.files?.[0]
      if (!taskId || !file) return
      void submitTaskPhoto(taskId, file)
    })
  })

  if (bounceTaskId) {
    const card = rootEl.querySelector<HTMLElement>(`.dt-card[data-task-id="${bounceTaskId}"]`)
    if (card) {
      card.classList.add('bounce')
      window.setTimeout(() => card.classList.remove('bounce'), 600)
    }
  }
}

/**
 * Marks the task "Waiting for check", then asks the unique_task_verifier agent.
 * On verified=true → Done + celebration. On false → kind retry. On error → stay Waiting.
 */
export async function submitTaskPhoto(taskId: string, file: File): Promise<void> {
  const date = todayKey()
  const task = DEFAULT_TASKS.find((t) => t.id === taskId)
  const taskTitle = task?.title || taskId
  const day = getDayRecord(store, date)
  const prev = day.tasks[taskId]
  if (prev?.photoPreview) revokePreview(prev.photoPreview)

  let preview: string | undefined
  try {
    preview = URL.createObjectURL(file)
    objectUrls.add(preview)
  } catch {
    preview = undefined
  }

  setTaskState(store, date, taskId, {
    status: 'waiting',
    photoPreview: preview,
  })
  verifyingTaskId = taskId
  paint()

  let imageBase64 = ''
  try {
    imageBase64 = await fileToBase64(file)
  } catch {
    verifyingTaskId = null
    showKindMessage(VERIFY_FAIL_MESSAGE, 'error')
    paint()
    return
  }

  try {
    const res = await fetch(`${agentBase()}/agents/unique_task_verifier`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        task_title: taskTitle,
        image_base64: imageBase64,
      }),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = (await res.json()) as { verified?: boolean; message?: string }
    verifyingTaskId = null

    if (data.verified === true) {
      const before = daySnapshot().tasks[taskId]?.status
      setTaskState(store, date, taskId, { status: 'done' })
      showKindMessage(
        String(data.message || 'MashaAllah — that looks done!').trim() || 'MashaAllah — that looks done!',
        'ok',
      )
      paint(taskId)
      if (before !== 'done') celebrate()
      return
    }

    // verified=false — stay Waiting so the child can try another photo
    setTaskState(store, date, taskId, { status: 'waiting' })
    showKindMessage(
      String(data.message || 'Almost! Can you try another photo?').trim() ||
        'Almost! Can you try another photo?',
      'retry',
    )
    paint()
  } catch {
    verifyingTaskId = null
    // Keep Waiting for check
    setTaskState(store, date, taskId, { status: 'waiting' })
    showKindMessage(VERIFY_FAIL_MESSAGE, 'error')
    paint()
  }
}

/** Call when a grown-up / agent confirms the task. Triggers confetti + bounce. */
export function markTaskDone(taskId: string): void {
  const date = todayKey()
  const before = daySnapshot().tasks[taskId]?.status
  setTaskState(store, date, taskId, { status: 'done' })
  showKindMessage('MashaAllah — task done!', 'ok')
  paint(taskId)
  if (before !== 'done') celebrate()
}

export function openDailyTasksPanel(opts?: { onClose?: () => void }): void {
  ensureStyles()
  store = loadStore()
  getDayRecord(store, todayKey())
  saveStore(store)
  onCloseCb = opts?.onClose ?? null

  rootEl = document.getElementById(ROOT_ID) as HTMLDivElement | null
  if (!rootEl) {
    rootEl = document.createElement('div')
    rootEl.id = ROOT_ID
    rootEl.setAttribute('role', 'dialog')
    rootEl.setAttribute('aria-label', 'Daily Tasks')
    document.body.appendChild(rootEl)
  }
  rootEl.classList.remove('hidden')
  paint()
}

export function closeDailyTasksPanel(): void {
  if (rootEl) rootEl.classList.add('hidden')
  const cb = onCloseCb
  onCloseCb = null
  cb?.()
}

export function isDailyTasksOpen(): boolean {
  return Boolean(rootEl && !rootEl.classList.contains('hidden'))
}

/** Test helper: mark every task done for today. */
export function completeAllTasksToday(): void {
  const date = todayKey()
  for (const t of DEFAULT_TASKS) {
    setTaskState(store, date, t.id, { status: 'done' })
  }
  paint()
  celebrate()
}

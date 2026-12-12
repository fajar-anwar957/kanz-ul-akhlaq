/**
 * In-game daily mission card + photo upload UI.
 * The game chat will connect these later — do not wire from other game files yet.
 */

export type DailyMissionTask = {
  task_id: string
  title: string
  instruction: string
  asked_by: string
  picture_keyword?: string
  value?: string
  hero?: string
  status?: string
  photo_tasks_required?: boolean
  child_message?: string
}

export type MissionCardHandle = {
  root: HTMLElement
  setStatus: (text: string) => void
  remove: () => void
}

function ensureStyles(): void {
  if (document.getElementById('daily-mission-styles')) return
  const style = document.createElement('style')
  style.id = 'daily-mission-styles'
  style.textContent = `
    .daily-mission-card {
      position: fixed; right: 16px; bottom: 16px; z-index: 40;
      width: min(320px, calc(100vw - 24px));
      background: rgba(255,248,225,0.96);
      color: #01579b;
      border-radius: 18px;
      box-shadow: 0 10px 28px rgba(1,87,155,0.18);
      padding: 14px 16px 16px;
      font-family: 'Baloo 2', 'Segoe UI', sans-serif;
    }
    .daily-mission-card h3 { margin: 0 0 4px; font-size: 1.15rem; }
    .daily-mission-card .asker { margin: 0 0 8px; color: #00897b; font-weight: 700; font-size: 0.92rem; }
    .daily-mission-card .instruction { margin: 0 0 12px; line-height: 1.4; }
    .daily-mission-card .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .daily-mission-card button {
      font: inherit; font-weight: 700; border: none; border-radius: 999px;
      padding: 8px 14px; cursor: pointer;
      background: linear-gradient(180deg, #ffc107, #ff8f00); color: #3e2723;
    }
    .daily-mission-card button.secondary {
      background: #fff; color: #01579b; border: 2px solid rgba(1,87,155,0.2);
    }
    .daily-mission-card .status { margin-top: 10px; font-size: 0.9rem; color: #0277bd; min-height: 1.2em; }
    .daily-mission-card.hidden { display: none; }
  `
  document.head.appendChild(style)
}

/** Show the day's real-life mission card (title, asker, instruction, I did it!). */
export function showDailyMission(task: DailyMissionTask): MissionCardHandle {
  ensureStyles()
  document.getElementById('daily-mission-card')?.remove()

  const root = document.createElement('div')
  root.id = 'daily-mission-card'
  root.className = 'daily-mission-card'
  root.innerHTML = `
    <h3>${escapeHtml(task.title)}</h3>
    <p class="asker">${escapeHtml(task.asked_by)} asks you</p>
    <p class="instruction">${escapeHtml(task.instruction)}</p>
    <div class="actions">
      <button type="button" data-act="did-it">I did it!</button>
      <button type="button" class="secondary" data-act="later">Later</button>
    </div>
    <p class="status" data-status></p>
  `
  document.body.appendChild(root)

  const statusEl = root.querySelector('[data-status]') as HTMLElement
  const setStatus = (text: string) => {
    statusEl.textContent = text
  }

  root.querySelector('[data-act="later"]')?.addEventListener('click', () => {
    root.classList.add('hidden')
  })

  root.querySelector('[data-act="did-it"]')?.addEventListener('click', () => {
    if (task.photo_tasks_required) {
      showPhotoUpload(task)
    } else {
      setStatus('MashaAllah! Tell Ammi or Abbu you finished — they can mark it on the parent page.')
      root.dispatchEvent(new CustomEvent('mission-done', { detail: { task }, bubbles: true }))
    }
  })

  return {
    root,
    setStatus,
    remove: () => root.remove(),
  }
}

/** Open a gentle photo picker for mission proof (when parent enabled photo tasks). */
export function showPhotoUpload(task: DailyMissionTask): MissionCardHandle {
  ensureStyles()
  let root = document.getElementById('daily-mission-card') as HTMLElement | null
  if (!root) {
    const handle = showDailyMission(task)
    root = handle.root
  }

  const actions = root.querySelector('.actions')
  if (actions) {
    actions.innerHTML = `
      <label class="secondary" style="display:inline-flex;align-items:center;gap:8px;padding:8px 14px;border-radius:999px;border:2px solid rgba(1,87,155,0.2);background:#fff;cursor:pointer;font-weight:700">
        Take / choose photo
        <input type="file" accept="image/*" capture="environment" hidden data-photo />
      </label>
      <button type="button" class="secondary" data-act="cancel-photo">Cancel</button>
    `
  }

  const statusEl = root.querySelector('[data-status]') as HTMLElement
  const setStatus = (text: string) => {
    statusEl.textContent = text
  }
  setStatus(task.child_message || 'Snap a photo of what you did — only Ammi/Abbu can see it.')

  root.querySelector('[data-act="cancel-photo"]')?.addEventListener('click', () => {
    showDailyMission(task)
  })

  const input = root.querySelector('[data-photo]') as HTMLInputElement | null
  input?.addEventListener('change', () => {
    const file = input.files?.[0]
    if (!file) return
    setStatus('Checking your photo…')
    root!.dispatchEvent(
      new CustomEvent('mission-photo', {
        detail: { task, file },
        bubbles: true,
      }),
    )
  })

  return {
    root,
    setStatus,
    remove: () => root!.remove(),
  }
}

function escapeHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

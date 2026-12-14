import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { play } from '../../sound'
import { haptic } from '../../haptics'
import {
  computeStreak,
  countDone,
  getDayRecord,
  lastSevenDays,
  loadStore,
  saveStore,
  setTaskState,
  todayKey,
} from '../../lib/dailyTasks/storage'
import {
  DEFAULT_TASKS,
  STATUS_LABEL,
  type DailyTaskDef,
  type DailyTasksStore,
  type TaskDayState,
  type TaskStatus,
} from '../../lib/dailyTasks/types'

const VERIFY_FAIL = 'Could not check right now, try again'

type Banner = { text: string; tone: 'ok' | 'retry' | 'error' }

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

function celebrate(host: HTMLElement | null) {
  if (!host) return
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
    layer.appendChild(bit)
  }
  host.appendChild(layer)
  window.setTimeout(() => layer.remove(), 2200)
}

/** Daily Tasks cards — same logic and look; `embedded` skips page chrome. */
export function DailyTasksPanel({ embedded = false }: { embedded?: boolean }) {
  const navigate = useNavigate()
  const rootRef = useRef<HTMLDivElement>(null)
  const objectUrls = useRef(new Set<string>())
  const [store, setStore] = useState<DailyTasksStore>(() => {
    try {
      const s = loadStore()
      getDayRecord(s, todayKey())
      saveStore(s)
      return { byDate: { ...s.byDate } }
    } catch {
      return { byDate: {} }
    }
  })
  const [banner, setBanner] = useState<Banner | null>(null)
  const [verifyingId, setVerifyingId] = useState<string | null>(null)
  const [bounceId, setBounceId] = useState<string | null>(null)

  const date = todayKey()
  const day = useMemo(() => {
    try {
      return getDayRecord(store, date)
    } catch {
      return { tasks: Object.fromEntries(DEFAULT_TASKS.map((t) => [t.id, { status: 'todo' as TaskStatus }])) }
    }
  }, [store, date])
  const done = countDone(day)
  const total = DEFAULT_TASKS.length
  const pct = total ? Math.round((done / total) * 100) : 0
  const streak = useMemo(() => {
    try {
      return computeStreak(store)
    } catch {
      return 0
    }
  }, [store])
  const week = useMemo(() => {
    try {
      return lastSevenDays(store)
    } catch {
      return []
    }
  }, [store])

  useEffect(() => {
    const urls = objectUrls.current
    return () => {
      for (const url of urls) {
        try {
          URL.revokeObjectURL(url)
        } catch {
          /* ignore */
        }
      }
      urls.clear()
    }
  }, [])

  useEffect(() => {
    if (!banner) return
    const t = window.setTimeout(() => setBanner(null), 5200)
    return () => window.clearTimeout(t)
  }, [banner])

  useEffect(() => {
    if (!bounceId) return
    const t = window.setTimeout(() => setBounceId(null), 600)
    return () => window.clearTimeout(t)
  }, [bounceId])

  const patchTask = useCallback(
    (taskId: string, patch: { status?: TaskStatus; photoPreview?: string }) => {
      setStore((prev) => {
        const next: DailyTasksStore = { byDate: { ...prev.byDate } }
        const existing = next.byDate[date]
        next.byDate[date] = existing
          ? { tasks: { ...existing.tasks } }
          : { tasks: {} }
        setTaskState(next, date, taskId, patch)
        return { byDate: { ...next.byDate } }
      })
    },
    [date],
  )

  async function onPhoto(task: DailyTaskDef, file: File) {
    play('tap')
    haptic(8)

    const prev: TaskDayState | undefined = day.tasks[task.id]
    if (prev?.photoPreview?.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(prev.photoPreview)
      } catch {
        /* ignore */
      }
      objectUrls.current.delete(prev.photoPreview)
    }

    let preview: string | undefined
    try {
      preview = URL.createObjectURL(file)
      objectUrls.current.add(preview)
    } catch {
      preview = undefined
    }

    patchTask(task.id, { status: 'waiting', photoPreview: preview })
    setVerifyingId(task.id)

    let imageBase64 = ''
    try {
      imageBase64 = await fileToBase64(file)
    } catch {
      setVerifyingId(null)
      setBanner({ text: VERIFY_FAIL, tone: 'error' })
      return
    }

    try {
      const res = await fetch('/agent-api/agents/unique_task_verifier', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task_title: task.title,
          image_base64: imageBase64,
        }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as { verified?: boolean; message?: string }
      setVerifyingId(null)

      if (data.verified === true) {
        const before = day.tasks[task.id]?.status
        patchTask(task.id, { status: 'done' })
        setBanner({
          text: String(data.message || 'MashaAllah — that looks done!').trim() || 'MashaAllah — that looks done!',
          tone: 'ok',
        })
        setBounceId(task.id)
        play('success')
        if (before !== 'done') celebrate(rootRef.current)
        return
      }

      patchTask(task.id, { status: 'waiting' })
      setBanner({
        text:
          String(data.message || 'Almost! Can you try another photo?').trim() ||
          'Almost! Can you try another photo?',
        tone: 'retry',
      })
    } catch {
      setVerifyingId(null)
      patchTask(task.id, { status: 'waiting' })
      setBanner({ text: VERIFY_FAIL, tone: 'error' })
    }
  }

  const body = (
    <div className={`daily-tasks${embedded ? ' daily-tasks--embedded' : ''}`} ref={rootRef}>
      <div className="dt-shell">
        {!embedded ? (
          <div className="dt-top">
            <div className="dt-brand">
              <button
                type="button"
                className="dt-back"
                onClick={() => {
                  play('tap')
                  haptic(8)
                  navigate('/')
                }}
              >
                ← Back
              </button>
              <h1>Daily Tasks</h1>
              <p>Little kind deeds for today — snap a photo when you finish!</p>
            </div>
          </div>
        ) : null}

        {banner ? (
          <div className={`dt-banner ${banner.tone}`} role="status">
            {banner.text}
          </div>
        ) : null}

        <div className="dt-progress-card">
          <div className="dt-progress-label">
            <span>
              {done} of {total} done today
            </span>
            <span>{pct}%</span>
          </div>
          <div
            className="dt-bar"
            role="progressbar"
            aria-valuenow={done}
            aria-valuemin={0}
            aria-valuemax={total}
          >
            <span style={{ width: `${pct}%` }} />
          </div>
        </div>

        <div className="dt-streak-card">
          <div className="dt-streak-row">
            <span className="dt-flame" aria-hidden>
              🔥
            </span>
            <div>
              <div className="dt-streak-text">{streak} day streak</div>
              <div className="dt-streak-sub">A day counts when you finish at least one task</div>
            </div>
          </div>
          <div className="dt-week">
            {week.map((d) => (
              <div
                key={d.key}
                className={`dt-day${d.done ? ' done' : ''}${d.isToday ? ' today' : ''}`}
                title={d.key}
              >
                {d.label}
                <span className="dot" />
              </div>
            ))}
          </div>
        </div>

        <div className="dt-list">
          {DEFAULT_TASKS.map((task) => {
            const state: TaskDayState = day.tasks[task.id] || { status: 'todo' }
            const status = state.status
            const busy = verifyingId === task.id
            const disabled = status === 'done' || busy
            return (
              <article
                key={task.id}
                className={`dt-card${bounceId === task.id ? ' bounce' : ''}`}
                data-status={status}
              >
                <div className="dt-emoji" aria-hidden>
                  {task.emoji}
                </div>
                <div className="dt-card-main">
                  <h2 className="dt-card-title">{task.title}</h2>
                  <span className={`dt-status ${status}`}>{STATUS_LABEL[status] || 'To do'}</span>
                </div>
                <div className="dt-actions">
                  <label className={`dt-photo-btn${busy ? ' busy' : ''}`}>
                    {busy ? '⏳ Checking…' : '📷 Add photo'}
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      disabled={disabled}
                      onChange={(e) => {
                        const file = e.target.files?.[0]
                        e.target.value = ''
                        if (file) void onPhoto(task, file)
                      }}
                    />
                  </label>
                  {state.photoPreview ? (
                    <img className="dt-preview" src={state.photoPreview} alt={`Photo for ${task.title}`} />
                  ) : null}
                </div>
              </article>
            )
          })}
        </div>
      </div>
    </div>
  )

  if (embedded) return body

  return (
    <ScreenShell className="daily-tasks-shell companion-rail" tabs>
      {body}
    </ScreenShell>
  )
}

export function DailyTasksScreen() {
  return <DailyTasksPanel />
}

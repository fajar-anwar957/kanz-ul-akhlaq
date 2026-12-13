import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { play } from '../../sound'
import { haptic } from '../../haptics'
import { Card } from '../../design/Card'
import { ReadAloud } from '../../design/ReadAloud'
import { QuestFlow, questTimeLabel, type QuestStep } from '../../design/QuestFlow'
import {
  computeStreak,
  countDone,
  getDayRecord,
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
  type DayRecord,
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

export function DailyTaskBoard() {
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
  const [openId, setOpenId] = useState<string | null>(null)
  const [step, setStep] = useState<QuestStep | null>(null)

  const date = todayKey()
  const day = useMemo(() => {
    try {
      return getDayRecord(store, date)
    } catch {
      const tasks: DayRecord['tasks'] = {}
      for (const task of DEFAULT_TASKS) tasks[task.id] = { status: 'todo' }
      return { tasks }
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
    (taskId: string, patch: { status?: TaskStatus; photoPreview?: string; scheduled?: string }) => {
      setStore((prev) => {
        const next: DailyTasksStore = { byDate: { ...prev.byDate } }
        // deep-ish copy of today's day so React sees a change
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

    const prev = day.tasks[task.id]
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

  return (
      <div className="daily-tasks daily-tasks--embedded" ref={rootRef}>
        <div className="dt-shell">
          <div className="dt-top">
            <div className="dt-brand">
              <h2>Every day</h2>
              <p>Little kind deeds. Tap one, then do it the same way as today’s quests.</p>
            </div>
          </div>

          {banner ? (
            <div className={`dt-banner ${banner.tone}`} role="status">
              {banner.text}
            </div>
          ) : null}

          <p className="tiny quest-progress">
            {done} of {total} done today · {pct}%
            {streak > 0 ? ` · ${streak} day streak` : ''}
          </p>

          <div className="missions-list">
            {DEFAULT_TASKS.map((task) => {
              const state = day.tasks[task.id] || { status: 'todo' as TaskStatus }
              const status = state.status
              const busy = verifyingId === task.id
              const finished = status === 'done'
              const when = questTimeLabel(state.scheduled)
              return (
                <Card key={task.id} className={`quest-card${bounceId === task.id ? ' bounce' : ''}`}>
                  <button
                    type="button"
                    className="quest-title"
                    onClick={() => {
                      if (finished) return
                      if (openId === task.id) {
                        setOpenId(null)
                        setStep(null)
                        return
                      }
                      setOpenId(task.id)
                      setStep('do')
                      play('page')
                    }}
                  >
                    <ReadAloud text={task.title}>
                      <strong>{task.emoji} {task.title}</strong>
                    </ReadAloud>
                  </button>
                  <p>A little kind deed for today.</p>
                  <p className="tiny">Every day</p>
                  {finished ? <p className="quest-chip is-done">{STATUS_LABEL.done}</p> : null}
                  {!finished && when ? <p className="quest-chip">Scheduled · {when}</p> : null}
                  {state.photoPreview && !finished ? (
                    <img className="dt-preview" src={state.photoPreview} alt="" />
                  ) : null}
                  {!finished && openId === task.id ? (
                    <QuestFlow
                      step={step}
                      busy={busy}
                      onDo={() => setStep('choose')}
                      onSchedule={() => setStep('schedule')}
                      onPickTime={(slot) => {
                        patchTask(task.id, { scheduled: slot })
                        setOpenId(null)
                        setStep(null)
                        play('success')
                      }}
                      onMarkDone={() => setStep('photo')}
                      onPhoto={(file) => void onPhoto(task, file)}
                    />
                  ) : null}
                </Card>
              )
            })}
          </div>
        </div>
      </div>
  )
}

export type QuestStep = 'do' | 'choose' | 'schedule' | 'photo'

export const QUEST_TIMES = [
  { id: 'afternoon', label: 'This afternoon' },
  { id: 'dinner', label: 'After dinner' },
  { id: 'bed', label: 'Before sleep' },
] as const

export function questTimeLabel(id: string | undefined): string {
  return QUEST_TIMES.find((slot) => slot.id === id)?.label ?? ''
}

type Props = {
  step: QuestStep | null
  busy?: boolean
  onDo: () => void
  onSchedule: () => void
  onPickTime: (id: string) => void
  onMarkDone: () => void
  onPhoto: (file: File) => void
}

/** Same steps on every quest: Do activity, then Schedule or Mark as done, then a photo. */
export function QuestFlow({ step, busy = false, onDo, onSchedule, onPickTime, onMarkDone, onPhoto }: Props) {
  if (!step) return null

  if (step === 'do') {
    return (
      <button type="button" className="btn quest-do" onClick={onDo}>
        Do activity
      </button>
    )
  }

  if (step === 'choose') {
    return (
      <div className="quest-choices">
        <button type="button" className="btn ghost" onClick={onSchedule}>
          Schedule
        </button>
        <button type="button" className="btn" onClick={onMarkDone}>
          Mark as done
        </button>
      </div>
    )
  }

  if (step === 'schedule') {
    return (
      <div className="quest-choices">
        {QUEST_TIMES.map((slot) => (
          <button key={slot.id} type="button" className="btn ghost" onClick={() => onPickTime(slot.id)}>
            {slot.label}
          </button>
        ))}
      </div>
    )
  }

  return (
    <label className={`btn quest-photo${busy ? ' is-busy' : ''}`}>
      {busy ? 'Checking your photo…' : 'Add a photo'}
      <input
        type="file"
        accept="image/*"
        capture="environment"
        disabled={busy}
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) onPhoto(file)
        }}
      />
    </label>
  )
}

import { play } from '../sound'
import { haptic } from '../haptics'

type Props = {
  label: string
  emoji?: string
  selected?: boolean
  onClick: () => void
}

export function OptionButton({ label, emoji, selected = false, onClick }: Props) {
  return (
    <button
      type="button"
      className={`option ${selected ? 'selected' : ''}`}
      aria-pressed={selected}
      onClick={() => {
        play('tap')
        haptic(8)
        onClick()
      }}
    >
      {emoji ? <span className="option-emoji">{emoji}</span> : null}
      <span>{label}</span>
    </button>
  )
}

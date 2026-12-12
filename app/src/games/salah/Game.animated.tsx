import { GameShell } from '../shell/GameShell'
import { OrderGame, type Step } from '../shell/OrderGame'
import { useT } from '../../i18n'

const STEPS: Step[] = [
  { id: 'takbir', label: 'Takbir', art: '🧍' },
  { id: 'qiyam', label: 'Qiyam', art: '📖' },
  { id: 'ruku', label: 'Ruku', art: '🙇' },
  { id: 'rise', label: 'Rise', art: '🧍' },
  { id: 'sajdah', label: 'Sajdah', art: '🤲' },
  { id: 'sit', label: 'Sit', art: '🪑' },
  { id: 'sajdah2', label: 'Sajdah again', art: '🤲' },
  { id: 'salam', label: 'Salam', art: '🌙' },
]

export function SalahGame() {
  const { t } = useT()
  return (
    <GameShell gameId="salah" title={t('game_salah')} rules={t('rules_salah')} seconds={100}>
      {(api) => (
        <OrderGame
          theme="prayer"
          steps={STEPS.slice(0, api.difficulty === 1 ? 5 : api.difficulty === 2 ? 6 : 8)}
          running={api.running}
          onDone={api.finish}
          onFeedback={api.feedback}
        />
      )}
    </GameShell>
  )
}

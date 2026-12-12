import { GameShell } from '../shell/GameShell'
import { OrderGame, type Step } from '../shell/OrderGame'
import { useT } from '../../i18n'

const STEPS: Step[] = [
  { id: 'niyyah', label: 'Niyyah', art: '🤍' },
  { id: 'hands', label: 'Hands', art: '🤲' },
  { id: 'mouth', label: 'Mouth', art: '💧' },
  { id: 'nose', label: 'Nose', art: '🌬️' },
  { id: 'face', label: 'Face', art: '😊' },
  { id: 'arms', label: 'Arms', art: '💪' },
  { id: 'head', label: 'Head', art: '🧕' },
  { id: 'feet', label: 'Feet', art: '🦶' },
]

export function WuduGame() {
  const { t } = useT()
  return (
    <GameShell gameId="wudu" title={t('game_wudu')} rules={t('rules_wudu')} seconds={100}>
      {(api) => (
        <OrderGame
          theme="water"
          steps={STEPS.slice(0, api.difficulty === 1 ? 5 : api.difficulty === 2 ? 6 : 8)}
          running={api.running}
          onDone={api.finish}
          onFeedback={api.feedback}
        />
      )}
    </GameShell>
  )
}

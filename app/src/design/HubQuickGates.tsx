import { useNavigate } from 'react-router-dom'
import { play } from '../sound'
import { haptic } from '../haptics'

/**
 * Library + Parents — the old Kanz menu actions, as bubbly hub chips
 * sitting under the HUD (same place as the greeting strip).
 */
export function HubQuickGates() {
  const navigate = useNavigate()

  function go(path: string) {
    play('tap')
    haptic(8)
    navigate(path)
  }

  return (
    <div className="hub-quick-gates" role="navigation" aria-label="Library and Parents">
      <button type="button" className="hub-gate hub-gate-library" onClick={() => go('/stories')}>
        <span className="hub-gate-emoji" aria-hidden>
          📚
        </span>
        <span className="hub-gate-copy">
          <strong>Library</strong>
          <small>Stories</small>
        </span>
      </button>
      <button type="button" className="hub-gate hub-gate-parents" onClick={() => go('/parent')}>
        <span className="hub-gate-emoji" aria-hidden>
          👨‍👩‍👧
        </span>
        <span className="hub-gate-copy">
          <strong>Parents</strong>
          <small>Family</small>
        </span>
      </button>
    </div>
  )
}

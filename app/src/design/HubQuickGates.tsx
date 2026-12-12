import { useNavigate } from 'react-router-dom'
import { play } from '../sound'
import { haptic } from '../haptics'

/**
 * Old Kanz main-menu actions as hub chips:
 * Daily Tasks, Library, Progress, Parents.
 */
export function HubQuickGates() {
  const navigate = useNavigate()

  function go(path: string) {
    play('tap')
    haptic(8)
    navigate(path)
  }

  return (
    <div className="hub-quick-gates" role="navigation" aria-label="Main menu">
      <button type="button" className="hub-gate hub-gate-tasks" onClick={() => go('/daily-tasks')}>
        <span className="hub-gate-emoji" aria-hidden>
          ✅
        </span>
        <span className="hub-gate-copy">
          <strong>Daily Tasks</strong>
          <small>Kind deeds</small>
        </span>
      </button>
      <button type="button" className="hub-gate hub-gate-library" onClick={() => go('/stories')}>
        <span className="hub-gate-emoji" aria-hidden>
          📚
        </span>
        <span className="hub-gate-copy">
          <strong>Library</strong>
          <small>Stories</small>
        </span>
      </button>
      <button type="button" className="hub-gate hub-gate-progress" onClick={() => go('/badges')}>
        <span className="hub-gate-emoji" aria-hidden>
          🏆
        </span>
        <span className="hub-gate-copy">
          <strong>Progress</strong>
          <small>Badges</small>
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

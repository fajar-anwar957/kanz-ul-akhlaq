import { useNavigate } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { TopBar } from '../../design/TopBar'
import { MissionsPanel } from '../missions/Missions'
import { DailyTasksPanel } from '../dailyTasks/DailyTasks'
import { play } from '../../sound'
import { haptic } from '../../haptics'

/**
 * Single Quests entry: Quests (missions) + Daily Tasks sections.
 * Reuses existing panels; does not rewrite their logic.
 */
export function QuestsHome() {
  const navigate = useNavigate()

  return (
    <ScreenShell className="companion-rail quests-home-shell" tabs>
      <div className="quests-home">
        <div className="quests-home-top">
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
          <TopBar />
        </div>

        <section className="quests-home-section" aria-labelledby="quests-heading">
          <h2 id="quests-heading" className="quests-home-heading">
            Quests
          </h2>
          <p className="quests-home-sub">Kind deeds for today — tap a card when you are ready.</p>
          <div className="quests-home-missions">
            <MissionsPanel embedded />
          </div>
        </section>

        <div className="quests-home-divider" role="separator" aria-hidden />

        <section className="quests-home-section" aria-labelledby="daily-tasks-heading">
          <h2 id="daily-tasks-heading" className="quests-home-heading">
            Daily Tasks
          </h2>
          <p className="quests-home-sub">Snap a photo when you finish!</p>
          <DailyTasksPanel embedded />
        </section>
      </div>
    </ScreenShell>
  )
}

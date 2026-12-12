import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { TopBar } from '../../design/TopBar'
import { useT } from '../../i18n'
import { useProfile } from '../../state/profile'
import { useDay } from '../../state/day'
import { todayKey } from '../../lib/date'
import { completeStory, ensureToday } from '../../logic/engine'
import { MotionStoryPlayer } from '../../story/MotionStoryPlayer'
import { Button } from '../../design/Button'

export function StoryScreen() {
  const { t } = useT()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const flow = params.get('flow') === '1'
  const child = useProfile((state) => state.children.find((item) => item.id === state.activeId))
  const activeId = useProfile((state) => state.activeId)
  const plan = useDay((state) => state.byChild[activeId]?.[todayKey()])
  const [ready, setReady] = useState(false)
  useEffect(() => { void ensureToday().finally(() => setReady(true)) }, [])
  if (!child) return null
  return (
    <ScreenShell>
      <TopBar />
      <h2>{plan?.story.title ?? t('story_title')}</h2>
      {!ready || !plan ? <div className="skeleton" /> : (
        plan.storyDone ? <p>{t('done')}</p> : (
          <MotionStoryPlayer story={plan.story} hero={child.hero} onDone={(score) => void completeStory(score)} />
        )
      )}
      {flow ? <Button onClick={() => navigate('/play?flow=1')}>{t('next_game')}</Button> : null}
    </ScreenShell>
  )
}

import { useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { TopBar } from '../../design/TopBar'
import { Card } from '../../design/Card'
import { useT } from '../../i18n'
import { LIBRARY_STORIES } from '../../data/libraryStories'
import { completeLibraryStory, ensureToday } from '../../logic/engine'
import { useProfile } from '../../state/profile'

function clearDoneParam() {
  const url = new URL(window.location.href)
  url.searchParams.delete('done')
  url.searchParams.delete('score')
  const next = `${url.pathname}${url.search}${url.hash}`
  window.history.replaceState({}, '', next)
}

export function LibraryStoriesScreen() {
  const { t } = useT()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const child = useProfile((state) => state.children.find((item) => item.id === state.activeId))
  const parentNote = child?.parentMessage && !child.parentMessage.handled ? child.parentMessage.text : ''

  useEffect(() => {
    void ensureToday()
  }, [])

  useEffect(() => {
    const done = params.get('done')
    if (!done) return
    void completeLibraryStory(done).finally(() => {
      clearDoneParam()
    })
  }, [params])

  return (
    <ScreenShell className="companion-rail stories-library">
      <TopBar />
      <h2>{t('stories_title')}</h2>
      <p className="tiny stories-library-lead">{t('stories_pick')}</p>
      <div className="stack stories-library-list">
        {parentNote ? (
          <Card className="tile stories-library-card" onClick={() => navigate('/stories/today')}>
            <div className="row" style={{ gap: 12, alignItems: 'center' }}>
              <span style={{ fontSize: 32 }} aria-hidden>
                ✨
              </span>
              <div>
                <strong>Today's story</strong>
                <p className="tiny">From your parent's note</p>
                <p className="tiny">{parentNote}</p>
              </div>
            </div>
          </Card>
        ) : null}
        {LIBRARY_STORIES.map((story) => (
          <Card
            key={story.id}
            className="tile stories-library-card"
            onClick={() => navigate(`/stories/${encodeURIComponent(story.id)}`)}
          >
            <div className="row" style={{ gap: 12, alignItems: 'center' }}>
              {String(story.picture || '').startsWith('/') ? (
                <img src={story.picture} alt="" width={48} height={48} style={{ borderRadius: 8 }} />
              ) : (
                <span style={{ fontSize: 32 }} aria-hidden>{story.picture || '📖'}</span>
              )}
              <div>
                <strong>{story.title}</strong>
                <p className="tiny">{t(`val_${story.value}`)}</p>
                <p className="tiny">{story.place}</p>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </ScreenShell>
  )
}

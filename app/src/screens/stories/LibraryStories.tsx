import { useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { TopBar } from '../../design/TopBar'
import { Card } from '../../design/Card'
import { useT } from '../../i18n'
import { LIBRARY_STORIES } from '../../data/libraryStories'
import { completeLibraryStory, ensureToday } from '../../logic/engine'

const GAME_URL = import.meta.env.VITE_GAME_URL ?? 'http://localhost:5173'

function clearDoneParam(param: 'storyDone' | 'done') {
  const url = new URL(window.location.href)
  url.searchParams.delete(param)
  const next = `${url.pathname}${url.search}${url.hash}`
  window.history.replaceState({}, '', next)
}

export function LibraryStoriesScreen() {
  const { t } = useT()
  const navigate = useNavigate()
  const [params] = useSearchParams()

  useEffect(() => {
    void ensureToday()
  }, [])

  useEffect(() => {
    const done = params.get('done')
    if (!done) return
    void completeLibraryStory(done).finally(() => {
      clearDoneParam('done')
    })
  }, [params])

  function openStory(id: string) {
    const kidsReturnUrl = `${window.location.origin}/stories?done=${encodeURIComponent(id)}`
    const episode = `/agent-api/library/${id}`
    const href = `${GAME_URL}?episode=${encodeURIComponent(episode)}&return=${encodeURIComponent(kidsReturnUrl)}`
    window.location.href = href
  }

  return (
    <ScreenShell className="companion-rail">
      <TopBar />
      <h2>{t('stories_title')}</h2>
      <p className="tiny">{t('stories_pick')}</p>
      <div className="stack">
        {LIBRARY_STORIES.map((story) => (
          <Card key={story.id} className="tile" onClick={() => openStory(story.id)}>
            <div className="row" style={{ gap: 12, alignItems: 'center' }}>
              {story.picture.startsWith('/') ? (
                <img src={story.picture} alt="" width={48} height={48} style={{ borderRadius: 8 }} />
              ) : (
                <span style={{ fontSize: 32 }} aria-hidden>{story.picture}</span>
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
      <button type="button" className="linkish" onClick={() => navigate('/')}>{t('back')}</button>
    </ScreenShell>
  )
}
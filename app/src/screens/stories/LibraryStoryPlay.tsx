import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { TopBar } from '../../design/TopBar'
import { Button } from '../../design/Button'
import { useT } from '../../i18n'
import { useProfile } from '../../state/profile'
import { storyFromEpisodeId } from '../../agent/offline'
import { MotionStoryPlayer } from '../../story/MotionStoryPlayer'
import { completeLibraryStory } from '../../logic/engine'
import { LIBRARY_STORIES } from '../../data/libraryStories'
import { play } from '../../sound'
import { haptic } from '../../haptics'

const GAME_URL = import.meta.env.VITE_GAME_URL ?? 'http://localhost:5173'

async function gameIsUp(): Promise<boolean> {
  try {
    await fetch(`${GAME_URL}/?embed-probe=1`, { mode: 'no-cors', cache: 'no-store' })
    return true
  } catch {
    return false
  }
}

export function LibraryStoryPlayScreen() {
  const { t } = useT()
  const navigate = useNavigate()
  const { storyId = '' } = useParams()
  const child = useProfile((state) => state.children.find((item) => item.id === state.activeId))
  const meta = LIBRARY_STORIES.find((item) => item.id === storyId)
  const [mode, setMode] = useState<'loading' | 'embed' | 'fallback'>('loading')
  const story = useMemo(
    () => (storyId ? storyFromEpisodeId(storyId, child?.name ?? 'friend') : null),
    [storyId, child?.name],
  )

  const embedSrc = useMemo(() => {
    if (!storyId) return ''
    const episode = `/agent-api/library/${storyId}`
    const returnUrl = `${window.location.origin}/stories?done=${encodeURIComponent(storyId)}`
    const url = new URL(GAME_URL)
    url.searchParams.set('episode', episode)
    url.searchParams.set('return', returnUrl)
    url.searchParams.set('embed', '1')
    return url.toString()
  }, [storyId])

  useEffect(() => {
    let alive = true
    void (async () => {
      const up = await gameIsUp()
      if (!alive) return
      setMode(up ? 'embed' : 'fallback')
    })()
    return () => {
      alive = false
    }
  }, [storyId])

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      const data = event.data
      if (!data || typeof data !== 'object') return
      if ((data as { type?: string }).type !== 'kanz-story-done') return
      const returnUrl = String((data as { returnUrl?: string }).returnUrl || '')
      void completeLibraryStory(storyId).finally(() => {
        if (returnUrl.startsWith(window.location.origin)) {
          navigate(returnUrl.replace(window.location.origin, '') || '/stories', { replace: true })
        } else {
          navigate(`/stories?done=${encodeURIComponent(storyId)}`, { replace: true })
        }
      })
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [navigate, storyId])

  function leaveStory() {
    play('tap')
    haptic(8)
    navigate('/stories')
  }

  if (!child) {
    return (
      <ScreenShell>
        <TopBar />
        <p>{t('no_profile_yet')}</p>
        <Button onClick={() => navigate('/onboarding')}>{t('continue')}</Button>
      </ScreenShell>
    )
  }

  if (mode === 'loading') {
    return (
      <div className="story-embed-shell story-embed-fullscreen">
        <p className="story-embed-boot">{meta?.title ?? 'Story'} — opening…</p>
      </div>
    )
  }

  if (mode === 'embed') {
    return (
      <div className="story-embed-shell story-embed-fullscreen">
        <div className="story-embed-chrome">
          <button type="button" className="themed-back story-embed-back" onClick={leaveStory} aria-label={t('back')}>
            <span className="themed-back-arrow" aria-hidden>
              ←
            </span>
            <span className="themed-back-label">{t('back')}</span>
          </button>
          <div className="story-embed-title-pill">{meta?.title ?? 'Story'}</div>
          <button
            type="button"
            className="hub-gate hub-gate-library story-embed-gate"
            onClick={() => {
              play('tap')
              navigate('/stories')
            }}
          >
            <span className="hub-gate-emoji" aria-hidden>
              📚
            </span>
            <span className="hub-gate-copy">
              <strong>Library</strong>
            </span>
          </button>
        </div>
        <iframe
          className="story-embed-frame"
          title={meta?.title ?? 'Story'}
          src={embedSrc}
          allow="autoplay; fullscreen"
        />
      </div>
    )
  }

  if (!story) {
    return (
      <ScreenShell className="companion-rail">
        <TopBar />
        <h2>{meta?.title ?? 'Story'}</h2>
        <p className="tiny">
          The full agent story needs the 3D game on port 5173. Run <code>npm start</code> from the Gamist folder, then open this story again.
        </p>
        <Button onClick={() => setMode('loading')}>Try again</Button>
        <button type="button" className="linkish" onClick={() => navigate('/stories')}>
          {t('back')}
        </button>
      </ScreenShell>
    )
  }

  return (
    <ScreenShell className="companion-rail">
      <TopBar />
      <h2>{story.title}</h2>
      <p className="tiny">Simple story mode (3D game not running). Tap the scene or Next to continue.</p>
      <MotionStoryPlayer
        story={story}
        hero={child.hero}
        onDone={(score) => {
          void completeLibraryStory(story.story_id).finally(() => {
            navigate(`/stories?done=${encodeURIComponent(story.story_id)}&score=${score}`, { replace: true })
          })
        }}
      />
      <button type="button" className="linkish" onClick={() => navigate('/stories')}>
        {t('back')}
      </button>
    </ScreenShell>
  )
}

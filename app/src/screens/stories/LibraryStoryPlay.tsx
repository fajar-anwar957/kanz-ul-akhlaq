import { useEffect, useMemo, useRef, useState } from 'react'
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
  // Prefer a real network response. no-cors "opaque" success is too optimistic
  // when the game window is closed / hung on boot.
  try {
    const ctrl = new AbortController()
    const timer = window.setTimeout(() => ctrl.abort(), 2500)
    const res = await fetch(`${GAME_URL}/?embed-probe=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: ctrl.signal,
    })
    window.clearTimeout(timer)
    return res.ok || res.type === 'opaque'
  } catch {
    try {
      await fetch(`${GAME_URL}/?embed-probe=${Date.now()}`, { mode: 'no-cors', cache: 'no-store' })
      return true
    } catch {
      return false
    }
  }
}

export function LibraryStoryPlayScreen() {
  const { t } = useT()
  const navigate = useNavigate()
  const { storyId = '' } = useParams()
  const child = useProfile((state) => state.children.find((item) => item.id === state.activeId))
  const isToday = storyId === 'today'
  const [writer, setWriter] = useState('The writers\' room is reading the parent note…')
  const meta = LIBRARY_STORIES.find((item) => item.id === storyId)
  const title = isToday ? "Today's story" : meta?.title ?? 'Story'
  const [mode, setMode] = useState<'loading' | 'embed' | 'fallback'>('loading')
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const story = useMemo(
    () => (storyId ? storyFromEpisodeId(storyId, child?.name ?? 'friend') : null),
    [storyId, child?.name],
  )

  const embedSrc = useMemo(() => {
    if (!storyId) return ''
    const episode = isToday
      ? `/agent-api/director/prepared/${encodeURIComponent(child?.id || '')}?hero=${encodeURIComponent(child?.hero || 'yusuf')}`
      : `/agent-api/library/${storyId}`
    const returnUrl = `${window.location.origin}/stories?done=${encodeURIComponent(storyId)}`
    const url = new URL(GAME_URL)
    url.searchParams.set('episode', episode)
    url.searchParams.set('return', returnUrl)
    url.searchParams.set('embed', '1')
    return url.toString()
  }, [storyId, isToday, child?.id, child?.hero])

  useEffect(() => {
    if (isToday) return
    let alive = true
    void (async () => {
      const up = await gameIsUp()
      if (!alive) return
      setMode(up ? 'embed' : 'fallback')
    })()
    return () => {
      alive = false
    }
  }, [storyId, isToday])

  useEffect(() => {
    if (!isToday || !child) return
    let alive = true
    let jobId = ''
    try {
      const saved = JSON.parse(localStorage.getItem('kanz.directorJob') || '{}') as {
        jobId?: string
        childId?: string
      }
      if (saved.childId === child.id) jobId = saved.jobId || ''
    } catch {
      jobId = ''
    }
    const hero = child.hero || 'yusuf'
    void (async () => {
      const up = await gameIsUp()
      if (!alive) return
      if (!up) {
        setMode('fallback')
        return
      }
      const preparedUrl = `/agent-api/director/prepared/${encodeURIComponent(child.id)}?hero=${encodeURIComponent(hero)}`
      const peek = await fetch(preparedUrl).catch(() => null)
      if (!alive) return
      if (peek?.ok) {
        setMode('embed')
        return
      }
      if (!jobId) {
        setWriter('Save a parent note first. That note is what the writers\' room turns into today\'s story.')
        return
      }
      for (let i = 0; i < 90 && alive; i++) {
        const res = await fetch(`/agent-api/director/status/${jobId}`).catch(() => null)
        if (!res?.ok) break
        const data = (await res.json()) as { stage?: string; done?: boolean }
        setWriter(data.stage ? `Writers' room: ${data.stage}` : 'Writing today\'s story…')
        if (data.done && data.stage === 'done') {
          setMode('embed')
          return
        }
        if (data.done) {
          setWriter('The writers\' room could not finish this note. Send it again from the parent screen.')
          return
        }
        await new Promise((resolve) => window.setTimeout(resolve, 2000))
      }
    })()
    return () => {
      alive = false
    }
  }, [isToday, child])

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

  function nudgeGame() {
    const frame = iframeRef.current
    try {
      frame?.contentWindow?.postMessage({ type: 'kanz-story-go' }, '*')
    } catch {
      /* cross-origin — message still delivers */
    }
    try {
      frame?.focus()
    } catch {
      /* ignore */
    }
  }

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
        <p className="story-embed-boot">{isToday ? writer : `${title} — opening…`}</p>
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
          ref={iframeRef}
          className="story-embed-frame"
          title={title}
          src={embedSrc}
          allow="autoplay; fullscreen"
          onLoad={() => {
            window.setTimeout(() => nudgeGame(), 400)
          }}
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

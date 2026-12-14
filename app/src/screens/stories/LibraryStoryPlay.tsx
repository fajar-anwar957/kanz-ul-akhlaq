import { useEffect, useMemo, useRef, useState } from 'react'
import { faithOn } from '../../lib/faith'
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
import { postParentMessage } from '../../agent/client'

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

function storyBuildLabel(stage?: string): string {
  const name = (stage || '').toLowerCase()
  if (name.includes('listener')) return 'Reading the parent note…'
  if (name.includes('planner')) return 'Planning the story…'
  if (name.includes('scene')) return 'Writing the scenes…'
  if (name.includes('critic')) return 'Checking the story…'
  if (name.includes('assembl')) return 'Getting the game ready…'
  return 'This usually takes a few minutes.'
}

export function LibraryStoryPlayScreen() {
  const { t } = useT()
  const navigate = useNavigate()
  const { storyId = '' } = useParams()
  const child = useProfile((state) => state.children.find((item) => item.id === state.activeId))
  const isToday = storyId === 'today'
  const [writer, setWriter] = useState('Reading the parent note…')
  const meta = LIBRARY_STORIES.find((item) => item.id === storyId)
  const title = isToday ? "Today's story" : meta?.title ?? 'Story'
  const [mode, setMode] = useState<'loading' | 'embed' | 'fallback' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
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
    if (faithOn()) url.searchParams.set('faith', '1')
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

  const note = child?.parentMessage?.text?.trim() || ''
  const childId = child?.id || ''
  const hero = child?.hero || 'yusuf'

  useEffect(() => {
    if (!isToday || !childId) return
    let alive = true
    void (async () => {
      setMode('loading')
      const up = await gameIsUp()
      if (!alive) return
      if (!up) {
        setWriter('The story game is not open yet. Start it, then tap Try again.')
        setMode('error')
        return
      }
      const preparedUrl = `/agent-api/director/prepared/${encodeURIComponent(childId)}?hero=${encodeURIComponent(hero)}`
      const peek = await fetch(preparedUrl).catch(() => null)
      if (!alive) return
      if (peek?.ok) {
        const built = (await peek.json().catch(() => null)) as { parent_message?: string } | null
        const sameNote = !note || (built?.parent_message || '').trim() === note
        if (sameNote) {
          setMode('embed')
          return
        }
      }
      // While the writers' room works on the new story, open the ready story the
      // Storyteller matched to this same note (for Honesty: The Missing Pencil).
      const ready = child?.readyStory
      const noteAt = Date.parse(child?.parentMessage?.at || '')
      const readyAt = Date.parse(ready?.at || '')
      if (ready?.id && note && Number.isFinite(noteAt) && Number.isFinite(readyAt) && Math.abs(noteAt - readyAt) < 5 * 60 * 1000) {
        navigate(`/stories/${encodeURIComponent(ready.id)}`, { replace: true })
        return
      }
      if (!note) {
        setWriter('Save a practice note on the parent screen first. Today\'s story is built from that note.')
        setMode('error')
        return
      }
      let jobId = ''
      let reused = false
      if (attempt === 0) {
        try {
          const saved = JSON.parse(localStorage.getItem('kanz.directorJob') || '{}') as {
            jobId?: string
            childId?: string
            note?: string
          }
          if (saved.childId === childId && saved.note === note && saved.jobId) {
            jobId = saved.jobId
            reused = true
          }
        } catch {
          jobId = ''
        }
      }
      if (!jobId) {
        setWriter('Reading the parent note…')
        jobId = (await postParentMessage(childId, note, hero)) || ''
      }
      if (!alive) return
      if (!jobId) {
        setWriter('The story writer did not answer. Check that the Kanz Agent window is open, then try again.')
        setMode('error')
        return
      }
      for (let i = 0; i < 240 && alive; i++) {
        const ready = await fetch(preparedUrl).catch(() => null)
        if (ready?.ok) {
          const built = (await ready.json().catch(() => null)) as { parent_message?: string } | null
          if (!note || (built?.parent_message || '').trim() === note) {
            setMode('embed')
            return
          }
        }
        const res = await fetch(`/agent-api/director/status/${jobId}`).catch(() => null)
        if (!alive) return
        if (!res?.ok) {
          const fresh = (await postParentMessage(childId, note, hero)) || ''
          if (!fresh) {
            setWriter('The story writer did not answer. Check that the Kanz Agent window is open, then try again.')
            setMode('error')
            return
          }
          jobId = fresh
          continue
        }
        const data = (await res.json()) as {
          stage?: string
          done?: boolean
        }
        setWriter(storyBuildLabel(data.stage))
        if (data.done && data.stage === 'done') {
          setMode('embed')
          return
        }
        if (data.done) {
          try {
            localStorage.removeItem('kanz.directorJob')
          } catch {
            /* ignore */
          }
          // A saved job that already failed must not stick the page on the error.
          // Start a fresh build once. A second failure still shows Try again.
          if (reused) {
            reused = false
            jobId = (await postParentMessage(childId, note, hero)) || ''
            if (!jobId) {
              setWriter('The story writer did not answer. Check that the Kanz Agent window is open, then try again.')
              setMode('error')
              return
            }
            continue
          }
          setWriter('The story could not be finished. Tap Try again.')
          setMode('error')
          return
        }
        await new Promise((resolve) => window.setTimeout(resolve, 2000))
      }
      if (alive) {
        setWriter('The story is still being written. Tap Try again in a moment.')
        setMode('error')
      }
    })()
    return () => {
      alive = false
    }
  }, [isToday, childId, hero, note, attempt])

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
    navigate(isToday ? '/' : '/stories')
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
        <div className="story-build">
          <div className="story-build-track" role="progressbar" aria-label={isToday ? "Building today's story" : 'Opening the story'}>
            <div className="story-build-bar" />
          </div>
          <p className="story-build-title">{isToday ? 'Building today\'s story' : 'Opening the story'}</p>
          <p className="story-build-note">{isToday ? writer : title}</p>
        </div>
        {isToday ? (
          <button type="button" className="themed-back story-embed-back" onClick={leaveStory} aria-label={t('back')}>
            <span className="themed-back-arrow" aria-hidden>←</span>
            <span className="themed-back-label">{t('back')}</span>
          </button>
        ) : null}
      </div>
    )
  }

  if (mode === 'error') {
    return (
      <div className="story-embed-shell story-embed-fullscreen">
        <p className="story-embed-boot">{writer}</p>
        <Button onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
        <button type="button" className="themed-back story-embed-back" onClick={leaveStory} aria-label={t('back')}>
          <span className="themed-back-arrow" aria-hidden>←</span>
          <span className="themed-back-label">{t('back')}</span>
        </button>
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

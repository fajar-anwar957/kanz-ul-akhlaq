import { useEffect, type ReactElement } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { TopBar } from '../../design/TopBar'
import { useT } from '../../i18n'
import { useProfile } from '../../state/profile'
import { useDay } from '../../state/day'
import { useSettings } from '../../state/settings'
import { dayOfYear, todayKey } from '../../lib/date'
import { ensureToday } from '../../logic/engine'
import { LIBRARY_STORIES, type LibraryStory } from '../../data/libraryStories'
import { isGameId, playableGames, unlockedGames, type GameId } from '../../games/unlock'
import { FindBilluGame } from '../../games/find-billu/Game'
import { GoodOrNotGame } from '../../games/good-or-not/Game'
import { WuduGame } from '../../games/wudu/Game'
import { SalahGame } from '../../games/salah/Game'
import { DuaMemoryGame } from '../../games/dua-memory/Game'
import { KitchenGame } from '../../games/kitchen/Game'
import { FarmGame } from '../../games/farm/Game'
import { RunnerGame } from '../../games/runner/Game'
import { LostFoundGame } from '../../games/lost-found/Game'
import { LetterGame } from '../../games/letters/Game'
import { BilalTalk } from '../../design/BilalTalk'
import { bilalStall } from '../../data/bilalTour'
import { play } from '../../sound'
import { haptic } from '../../haptics'

const TITLE: Record<GameId, string> = {
  'find-billu': 'game_find',
  'good-or-not': 'game_good',
  wudu: 'game_wudu',
  salah: 'game_salah',
  'dua-memory': 'game_dua',
  kitchen: 'game_kitchen',
  farm: 'game_farm',
  runner: 'game_run',
  'lost-found': 'game_lost',
  letters: 'game_letters',
}

const ICON: Record<GameId, string> = {
  'find-billu': '🐱',
  'good-or-not': '⚖️',
  wudu: '💧',
  salah: '🕌',
  'dua-memory': '🤲',
  kitchen: '🍲',
  farm: '🐄',
  runner: '🏃',
  'lost-found': '🔎',
  letters: '✍️',
}

const GAMES: Record<GameId, () => ReactElement> = {
  'find-billu': FindBilluGame,
  'good-or-not': GoodOrNotGame,
  wudu: WuduGame,
  salah: SalahGame,
  'dua-memory': DuaMemoryGame,
  kitchen: KitchenGame,
  farm: FarmGame,
  runner: RunnerGame,
  'lost-found': LostFoundGame,
  letters: LetterGame,
}

function Stars({ count }: { count: number }) {
  return (
    <span className="stars" aria-label={`${count} of 3 stars`}>
      {[0, 1, 2].map((index) => (
        <span key={index} className={index < count ? 'star-on' : 'star-off'} aria-hidden />
      ))}
    </span>
  )
}

function StoryArt({ story, size }: { story: LibraryStory; size: number }) {
  if (String(story.picture || '').startsWith('/')) {
    return <img src={story.picture} alt="" width={size} height={size} />
  }
  return (
    <span className="play-story-art__emoji" aria-hidden>
      {story.picture || '📖'}
    </span>
  )
}

function storiesForToday(key: string, readyId?: string) {
  const count = LIBRARY_STORIES.length
  const ready = readyId ? LIBRARY_STORIES.findIndex((story) => story.id === readyId) : -1
  const start = ready >= 0 ? ready : dayOfYear(key) % count
  const featured = LIBRARY_STORIES[start]
  const picks = [1, 2, 3].map((step) => LIBRARY_STORIES[(start + step) % count])
  return { featured, picks }
}

export function PlayScreen() {
  const { t, lang } = useT()
  const navigate = useNavigate()
  const activeId = useProfile((state) => state.activeId)
  const plan = useDay((state) => state.byChild[activeId]?.[todayKey()])
  const gamesOn = useSettings((state) => state.gamesOn)
  const today = todayKey()
  const open = unlockedGames(today, plan?.done.length ?? 0)
  const readyId = useProfile((state) => state.children.find((c) => c.id === state.activeId)?.readyStory?.id)
  const { featured, picks } = storiesForToday(today, readyId)
  useEffect(() => {
    void ensureToday()
  }, [])

  function label(key: string, fallback: string) {
    const value = t(key)
    return !value || value === key ? fallback : value
  }

  function openStory(id: string) {
    play('tap')
    haptic(10)
    navigate(`/stories/${encodeURIComponent(id)}`)
  }

  if (!gamesOn) {
    return (
      <ScreenShell className="companion-rail play-screen">
        <TopBar />
        <BilalTalk text={t('games_off')} auto={false} />
      </ScreenShell>
    )
  }

  return (
    <ScreenShell className="companion-rail play-screen">
      <TopBar />
      <header className="play-header">
        <h2>{t('play_title')}</h2>
        <p className="tiny play-header-lead">{label('play_lead', 'Pick a story or a game. Earn stars with careful hands!')}</p>
      </header>
      <BilalTalk text={bilalStall('game', lang, 'play-open')} auto onceKey="play-open" />

      <section className="play-stories" aria-label={label('stories_title', 'Story time')}>
        <button type="button" className="play-story-feature" onClick={() => openStory(featured.id)}>
          <span className="play-story-art play-story-art--feature">
            <StoryArt story={featured} size={72} />
          </span>
          <span className="play-story-feature__copy">
            <span className="play-story-kicker">{label('story_today_kicker', "Today's tale")}</span>
            <strong>{featured.title}</strong>
            <span className="play-story-hook">{featured.hook}</span>
            <span className="play-story-value">{label(`val_${featured.value}`, featured.value)}</span>
          </span>
          <span className="play-story-go">
            <span aria-hidden>▶</span>
            <span>{label('story_play', 'Play this story')}</span>
          </span>
        </button>
        <div className="play-story-picks">
          {picks.map((story) => (
            <button key={story.id} type="button" className="play-story-pick" onClick={() => openStory(story.id)}>
              <span className="play-story-art play-story-art--pick">
                <StoryArt story={story} size={44} />
              </span>
              <span className="play-story-pick__copy">
                <strong>{story.title}</strong>
                <span>{story.hook}</span>
              </span>
            </button>
          ))}
          <button
            type="button"
            className="play-story-pick play-story-pick--all"
            onClick={() => {
              play('tap')
              haptic(8)
              navigate('/stories')
            }}
          >
            <span className="play-story-art play-story-art--pick" aria-hidden>
              <span className="play-story-art__emoji">📚</span>
            </span>
            <span className="play-story-pick__copy">
              <strong>{label('stories_all', 'All stories')}</strong>
              <span>{label('stories_pick', 'Tap a story. Listen, choose, and see what a kind heart does.')}</span>
            </span>
          </button>
        </div>
      </section>

      <h3 className="play-section-title">{label('games', 'Games')}</h3>
      <div className="game-grid">
        {playableGames().map((id) => {
          const locked = !open.includes(id)
          const stars = plan?.games.find((item) => item.id === id)?.stars ?? 0
          const freeToday = open[0] === id
          return (
            <button
              key={id}
              type="button"
              className={`game-tile${locked ? ' is-locked' : ''}${freeToday ? ' is-free' : ''}`}
              disabled={locked}
              aria-disabled={locked}
              onClick={() => {
                if (locked) return
                play('tap')
                haptic(12)
                navigate(`/play/${id}`)
              }}
            >
              <span className="game-tile__top">
                <span className="game-tile__icon" aria-hidden>
                  {ICON[id]}
                </span>
                {locked ? (
                  <span className="game-tile__lock" aria-label={label('locked', 'Locked')}>
                    🔒
                  </span>
                ) : null}
              </span>
              <strong className="game-tile__title">{t(TITLE[id])}</strong>
              <span className="game-tile__foot">
                {locked ? (
                  <span className="game-tile__hint">{label('finish_missions_unlock', 'Finish a quest to play')}</span>
                ) : (
                  <>
                    <Stars count={stars} />
                    {freeToday ? <span className="game-tile__badge">{t('free_today')}</span> : null}
                  </>
                )}
              </span>
            </button>
          )
        })}
      </div>
    </ScreenShell>
  )
}

export function GamePage() {
  const { gameId } = useParams()
  const activeId = useProfile((state) => state.activeId)
  const plan = useDay((state) => state.byChild[activeId]?.[todayKey()])
  const gamesOn = useSettings((state) => state.gamesOn)
  const open = unlockedGames(todayKey(), plan?.done.length ?? 0)
  if (!gameId || !isGameId(gameId) || !gamesOn || !open.includes(gameId)) return <PlayScreen />
  const View = GAMES[gameId]
  return <View />
}

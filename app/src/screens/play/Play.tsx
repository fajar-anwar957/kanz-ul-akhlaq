import { useEffect, type ReactElement } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { TopBar } from '../../design/TopBar'
import { useT } from '../../i18n'
import { useProfile } from '../../state/profile'
import { useDay } from '../../state/day'
import { useSettings } from '../../state/settings'
import { todayKey } from '../../lib/date'
import { ensureToday } from '../../logic/engine'
import { GAME_IDS, isGameId, unlockedGames, type GameId } from '../../games/unlock'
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

export function PlayScreen() {
  const { t, lang } = useT()
  const navigate = useNavigate()
  const activeId = useProfile((state) => state.activeId)
  const plan = useDay((state) => state.byChild[activeId]?.[todayKey()])
  const gamesOn = useSettings((state) => state.gamesOn)
  const open = unlockedGames(todayKey(), plan?.done.length ?? 0)
  useEffect(() => {
    void ensureToday()
  }, [])

  function label(key: string, fallback: string) {
    const value = t(key)
    return !value || value === key ? fallback : value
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

      <button
        type="button"
        className="stories-play-cta"
        onClick={() => {
          play('tap')
          haptic(10)
          navigate('/stories')
        }}
      >
        <span className="stories-play-cta__icon" aria-hidden>
          📖
        </span>
        <span className="stories-play-cta__copy">
          <strong>{t('stories_title')}</strong>
          <span>{label('stories_play_blurb', 'Open the library and play a kind story.')}</span>
        </span>
        <span className="stories-play-cta__go" aria-hidden>
          ▶
        </span>
      </button>

      <h3 className="play-section-title">{label('games', 'Games')}</h3>
      <div className="game-grid">
        {GAME_IDS.map((id) => {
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
              <span className="game-tile__icon" aria-hidden>
                {ICON[id]}
              </span>
              <strong className="game-tile__title">{t(TITLE[id])}</strong>
              {locked ? null : <Stars count={stars} />}
              {freeToday && !locked ? <span className="game-tile__badge">{t('free_today')}</span> : null}
              {locked ? (
                <span className="game-tile__lock" aria-label={t('locked')}>
                  <span className="lock-badge" aria-hidden>
                    🔒
                  </span>
                  <span className="game-tile__lock-label">{label('finish_missions_unlock', 'Do missions to unlock')}</span>
                </span>
              ) : null}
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

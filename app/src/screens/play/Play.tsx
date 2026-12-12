import { useEffect, type ReactElement } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { TopBar } from '../../design/TopBar'
import { Card } from '../../design/Card'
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

export function PlayScreen() {
  const { t, lang } = useT()
  const navigate = useNavigate()
  const activeId = useProfile((state) => state.activeId)
  const plan = useDay((state) => state.byChild[activeId]?.[todayKey()])
  const gamesOn = useSettings((state) => state.gamesOn)
  const open = unlockedGames(todayKey(), plan?.done.length ?? 0)
  useEffect(() => { void ensureToday() }, [])

  if (!gamesOn) {
    return (
      <ScreenShell className="companion-rail">
        <TopBar />
        <BilalTalk text={t('games_off')} auto={false} />
      </ScreenShell>
    )
  }

  return (
    <ScreenShell className="companion-rail">
      <TopBar />
      <h2>{t('play_title')}</h2>
      <BilalTalk text={bilalStall('game', lang, 'play-open')} auto onceKey="play-open" />
      <Card className="tile stories-tile" onClick={() => navigate('/stories')}>
        <strong>{t('stories_title')}</strong>
        <p className="tiny">{t('stories_play_blurb')}</p>
      </Card>
      <div className="game-grid">
        {GAME_IDS.map((id) => {
          const locked = !open.includes(id)
          const stars = plan?.games.find((item) => item.id === id)?.stars ?? 0
          return (
            <Card key={id} className={locked ? 'tile locked' : 'tile'} onClick={() => { if (!locked) navigate(`/play/${id}`) }}>
              <strong>{t(TITLE[id])}</strong>
              <p className="stars">{locked ? t('locked') : `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}`}</p>
              {open[0] === id ? <p className="tiny">{t('free_today')}</p> : null}
            </Card>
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

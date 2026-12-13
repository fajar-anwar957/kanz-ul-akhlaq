import { useMemo, useState } from 'react'
import { faithOn } from '../../lib/faith'
import { useNavigate } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { TopBar } from '../../design/TopBar'
import { Button } from '../../design/Button'
import { MascotStage } from '../../three/MascotStage'
import { HeroThumb, HERO_THUMB_META } from '../../three/HeroThumb'
import { useT } from '../../i18n'
import { useProfile } from '../../state/profile'
import { emptyWorld, useWorld } from '../../state/world'
import { useDay } from '../../state/day'
import { useRewards } from '../../state/rewards'
import { todayKey } from '../../lib/date'
import { levelFromXp } from '../../lib/level'
import { SHOP, type ShopItem } from '../../data/shop'
import { GARDEN_SLOTS, ROOM_SLOTS } from '../../data/mirror'
import { capChoices, kurtaChoices } from '../../design/tokens'
import { buyItem, placeRoomItem, setWear } from '../../logic/engine'
import { PLAY_HEROES, type PlayHero } from '../../types'
import { play } from '../../sound'
import { haptic } from '../../haptics'
import { EMPTY_STRINGS } from '../../lib/empty'

const SLOT_LABEL: Record<(typeof ROOM_SLOTS)[number], string> = {
  rug: 'Rug',
  lamp: 'Lamp',
  seat: 'Seat',
  wall: 'Wall',
}

function CharacterChangeBlock({ compact = false }: { compact?: boolean }) {
  const { t } = useT()
  const navigate = useNavigate()
  const child = useProfile((state) => state.children.find((item) => item.id === state.activeId))
  const hero = (child?.hero === 'bilal' || child?.hero === 'shamma' || child?.hero === 'yusuf'
    ? child.hero
    : 'yusuf') as PlayHero

  function label(key: string, fallback: string) {
    const value = t(key)
    return !value || value === key ? fallback : value
  }

  function pick(id: PlayHero) {
    play('tap')
    haptic(10)
    useProfile.getState().patchActive({ hero: id })
  }

  const heroName = label(`hero_${hero}`, HERO_THUMB_META[hero].name)

  if (compact) {
    return (
      <section className="room-hero-pick" aria-label={label('change_character', 'Change character')}>
        <h3>{label('change_character', 'Change character')}</h3>
        <div className="room-hero-pick__row">
          {PLAY_HEROES.map((id) => {
            const meta = HERO_THUMB_META[id]
            const selected = hero === id
            return (
              <button
                key={id}
                type="button"
                className={`room-hero-chip is-${id}${selected ? ' is-active' : ''}`}
                onClick={() => pick(id)}
                aria-pressed={selected}
              >
                <span className="room-hero-chip__dot" style={{ background: meta.color }} aria-hidden />
                {label(`hero_${id}`, meta.name)}
              </button>
            )
          })}
        </div>
      </section>
    )
  }

  return (
    <section className="shop-hero-block" aria-label={label('change_character', 'Change character')}>
      <h3>{label('change_character', 'Change character')}</h3>
      <p className="tiny">{label('change_character_lead', 'Pick Yusuf, Bilal, or Shamma.')}</p>
      <p className="tiny">{t('you_are_playing_as', { name: heroName })}</p>
      <div className="shop-hero-row">
        {PLAY_HEROES.map((id) => {
          const meta = HERO_THUMB_META[id]
          const selected = hero === id
          return (
            <button
              key={id}
              type="button"
              className={`shop-hero-chip is-${id}${selected ? ' is-active' : ''}`}
              onClick={() => pick(id)}
              aria-pressed={selected}
              aria-label={label(`hero_${id}`, meta.name)}
            >
              <HeroThumb
                id={id}
                active={selected}
                stageColor={meta.stage}
                className="shop-hero-stage"
              />
              <small>{label(`hero_${id}`, meta.name)}</small>
            </button>
          )
        })}
      </div>
      <Button variant="ghost" onClick={() => navigate('/choose-hero')}>
        {t('play_as', { name: heroName })}
      </Button>
    </section>
  )
}

function emoji(id?: string): string {
  return SHOP.find((item) => item.id === id)?.emoji ?? ''
}

export function RoomScreen() {
  const { t } = useT()
  const navigate = useNavigate()
  const child = useProfile((state) => state.children.find((item) => item.id === state.activeId))
  const activeId = useProfile((state) => state.activeId)
  const world = useWorld((state) => state.byChild[activeId])
  const bag = world ?? emptyWorld()
  const [toast, setToast] = useState('')
  const [mood, setMood] = useState<'idle' | 'cheer' | 'happy'>('idle')

  const ownedRoom = useMemo(
    () => SHOP.filter((item) => item.place === 'room' && bag.owned.includes(item.id)),
    [bag.owned],
  )

  function label(key: string, fallback: string) {
    const value = t(key)
    return !value || value === key ? fallback : value
  }

  function flash(message: string) {
    setToast(message)
    setMood('cheer')
    window.setTimeout(() => {
      setToast('')
      setMood('idle')
    }, 900)
  }

  function cycleSlot(slot: (typeof ROOM_SLOTS)[number]) {
    const options = ownedRoom.filter((item) => item.slot === slot)
    if (!options.length) {
      play('tap')
      haptic(8)
      flash(label('buy_furniture_hint', 'Buy furniture in the Shop first!'))
      navigate('/shop')
      return
    }
    const current = bag.room[slot]
    const index = options.findIndex((item) => item.id === current)
    const next = options[(index + 1) % options.length]
    if (!next) return
    if (placeRoomItem(slot, next.id)) {
      haptic(10)
      flash(t(next.nameKey))
    }
  }

  if (!child) {
    return (
      <ScreenShell className="room-screen">
        <TopBar />
        <h2>{t('room')}</h2>
        <p className="tiny">Pick a hero first, then come dress up!</p>
        <Button onClick={() => navigate('/choose-hero')}>{t('change_character')}</Button>
        <Button variant="ghost" onClick={() => navigate('/')}>{t('back')}</Button>
      </ScreenShell>
    )
  }

  const hero = (child.hero === 'bilal' || child.hero === 'shamma' || child.hero === 'yusuf'
    ? child.hero
    : 'yusuf') as PlayHero

  return (
    <ScreenShell className="room-screen">
      <TopBar />
      <header className="room-header">
        <h2>{t('room')}</h2>
        <p className="tiny">{label('room_lead', 'Dress up, place furniture, and make it yours.')}</p>
      </header>

      <div className="room-stage-card">
        <MascotStage
          hero={hero}
          mood={mood}
          kurta={bag.kurta}
          capColor={bag.capColor}
          capOn={bag.capOn}
          size="md"
          onMascotTap={() => {
            play('tap')
            setMood('happy')
            window.setTimeout(() => setMood('idle'), 700)
          }}
        />
        {toast ? <p className="room-toast" role="status">{toast}</p> : null}
      </div>

      <CharacterChangeBlock compact />

      <section className="room-panel" aria-label={label('furniture', 'Furniture')}>
        <div className="room-panel__head">
          <h3>{label('furniture', 'Furniture')}</h3>
          <p className="tiny">{label('furniture_tap_hint', 'Tap a slot to place what you own.')}</p>
        </div>
        <div className="slot-row room-slots">
          {ROOM_SLOTS.map((slot) => {
            const itemId = bag.room[slot]
            const filled = Boolean(itemId)
            const ownedForSlot = ownedRoom.some((item) => item.slot === slot)
            return (
              <button
                key={slot}
                type="button"
                className={`room-slot${filled ? ' is-filled' : ''}${ownedForSlot ? '' : ' is-empty'}`}
                onClick={() => cycleSlot(slot)}
                aria-label={SLOT_LABEL[slot]}
              >
                {filled ? (
                  <span className="room-slot__emoji" aria-hidden>
                    {emoji(itemId)}
                  </span>
                ) : (
                  <span className="room-slot__lock" aria-hidden>
                    🔒
                  </span>
                )}
                <small>{SLOT_LABEL[slot]}</small>
              </button>
            )
          })}
        </div>
      </section>

      <section className="room-panel" aria-label={label('kurta', 'Kurta colour')}>
        <h3>{t('kurta')}</h3>
        <div className="swatch-row">
          {kurtaChoices.map((color) => (
            <button
              key={color}
              type="button"
              className={`swatch${bag.kurta?.toLowerCase() === color.toLowerCase() ? ' is-active' : ''}`}
              style={{ background: color }}
              onClick={() => {
                setWear({ kurta: color })
                haptic(8)
                flash(label('outfit_updated', 'Outfit updated!'))
              }}
              aria-label={color}
              aria-pressed={bag.kurta?.toLowerCase() === color.toLowerCase()}
            />
          ))}
        </div>
        <h3>{t('cap')}</h3>
        <div className="swatch-row">
          {capChoices.map((color) => (
            <button
              key={color}
              type="button"
              className={`swatch${bag.capOn && bag.capColor?.toLowerCase() === color.toLowerCase() ? ' is-active' : ''}`}
              style={{ background: color }}
              onClick={() => {
                setWear({ capColor: color, capOn: true })
                haptic(8)
                flash(label('outfit_updated', 'Outfit updated!'))
              }}
              aria-label={color}
              aria-pressed={bag.capOn && bag.capColor?.toLowerCase() === color.toLowerCase()}
            />
          ))}
        </div>
        <div className="room-actions">
          <Button
            variant="ghost"
            onClick={() => {
              setWear({ capOn: !(bag.capOn ?? false) })
              haptic(8)
              flash(bag.capOn ? t('cap_off') : t('cap_on'))
            }}
          >
            {bag.capOn ? t('cap_off') : t('cap_on')}
          </Button>
          <Button
            onClick={() => {
              play('tap')
              navigate('/shop')
            }}
          >
            {t('shop')}
          </Button>
        </div>
      </section>
    </ScreenShell>
  )
}

export function GardenScreen() {
  const { t } = useT()
  const navigate = useNavigate()
  const activeId = useProfile((state) => state.activeId)
  const world = useWorld((state) => state.byChild[activeId])
  const prayers = useDay((state) => state.byChild[activeId]?.[todayKey()]?.prayers) ?? EMPTY_STRINGS
  const night = prayers.length >= 5
  return (
    <ScreenShell>
      <TopBar />
      <h2>{t('garden_tab')}</h2>
      <div className={`scene-board ${night ? 'night-sky' : ''}`} style={{ backgroundImage: night ? undefined : 'url(/scenes/garden_day.svg)' }}>
        {(world?.mirror ?? []).map((icon, index) => (
          <span key={`${icon}-${index}`} style={{ position: 'absolute', left: `${10 + (index % 5) * 18}%`, top: `${20 + (index % 3) * 22}%`, fontSize: 28 }}>{icon}</span>
        ))}
      </div>
      <div className="slot-row">
        {GARDEN_SLOTS.map((slot) => <div key={slot} className="slot">{emoji(world?.garden[slot]) || '🔒'}</div>)}
      </div>
      {night && faithOn() ? <p>{t('prayer_done')}</p> : null}
      <Button onClick={() => navigate('/shop')}>{t('shop')}</Button>
    </ScreenShell>
  )
}

export function ShopScreen() {
  const { t } = useT()
  const navigate = useNavigate()
  const activeId = useProfile((state) => state.activeId)
  const owned = useWorld((state) => state.byChild[activeId]?.owned) ?? EMPTY_STRINGS
  const xp = useRewards((state) => state.byChild[activeId]?.xp ?? 0)
  const level = levelFromXp(xp).level
  const cats = ['furniture', 'plants', 'toys', 'clothes', 'hats'] as const
  return (
    <ScreenShell className="shop-screen">
      <TopBar />
      <h2>{t('shop')}</h2>
      <CharacterChangeBlock />
      <Button variant="ghost" onClick={() => navigate('/room')}>
        {t('room')} — {t('kurta')} / {t('cap')}
      </Button>
      {cats.map((cat) => (
        <section key={cat} className="shop-cat">
          <h3>{t(cat === 'plants' ? 'plants_cat' : cat)}</h3>
          <div className="shop-grid">
            {SHOP.filter((item) => item.cat === cat).map((item) => (
              <ShopCard key={item.id} item={item} owned={owned.includes(item.id)} level={level} />
            ))}
          </div>
        </section>
      ))}
    </ScreenShell>
  )
}

function ShopCard({ item, owned, level }: { item: ShopItem; owned: boolean; level: number }) {
  const { t } = useT()
  const [fly, setFly] = useState('')
  const locked = level < item.level
  return (
    <div className={`shop-card card${locked ? ' is-locked' : ''}${owned ? ' is-owned' : ''}`}>
      <div className="shop-card__emoji" aria-hidden>
        {item.emoji}
      </div>
      <strong>{t(item.nameKey)}</strong>
      <p className="shop-card__price">{item.price} 🪙</p>
      {locked ? (
        <span className="shop-card__lock" aria-label={t('need_level')}>
          🔒 {t('need_level')}
        </span>
      ) : (
        <Button
          onClick={() => {
            if (buyItem(item.id)) {
              setFly(item.emoji)
              haptic(12)
            }
          }}
        >
          {owned && item.place !== 'food' ? t('owned') : t('buy')}
        </Button>
      )}
      {fly ? <span className="heart-pop">{fly}</span> : null}
    </div>
  )
}

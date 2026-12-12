import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { TopBar } from '../../design/TopBar'
import { Button } from '../../design/Button'
import { MascotStage } from '../../three/MascotStage'
import { useT } from '../../i18n'
import { useProfile } from '../../state/profile'
import { useWorld } from '../../state/world'
import { useDay } from '../../state/day'
import { useRewards } from '../../state/rewards'
import { todayKey } from '../../lib/date'
import { levelFromXp } from '../../lib/level'
import { SHOP, type ShopItem } from '../../data/shop'
import { GARDEN_SLOTS, ROOM_SLOTS } from '../../data/mirror'
import { capChoices, kurtaChoices } from '../../design/tokens'
import { buyItem, setWear } from '../../logic/engine'

function emoji(id?: string): string {
  return SHOP.find((item) => item.id === id)?.emoji ?? '·'
}

export function RoomScreen() {
  const { t } = useT()
  const navigate = useNavigate()
  const child = useProfile((state) => state.children.find((item) => item.id === state.activeId))
  const activeId = useProfile((state) => state.activeId)
  const world = useWorld((state) => state.byChild[activeId])
  if (!child) return null
  return (
    <ScreenShell>
      <TopBar />
      <h2>{t('room')}</h2>
      <MascotStage hero={child.hero} mood="idle" kurta={world?.kurta} capColor={world?.capColor} capOn={world?.capOn} size="md" />
      <div className="slot-row">
        {ROOM_SLOTS.map((slot) => <div key={slot} className="slot">{emoji(world?.room[slot])}</div>)}
      </div>
      <p className="tiny">{t('kurta')}</p>
      <div className="row">
        {kurtaChoices.map((color) => (
          <button key={color} type="button" className="swatch" style={{ background: color }} onClick={() => setWear({ kurta: color })} aria-label={color} />
        ))}
      </div>
      <p className="tiny">{t('cap')}</p>
      <div className="row">
        {capChoices.map((color) => (
          <button key={color} type="button" className="swatch" style={{ background: color }} onClick={() => setWear({ capColor: color, capOn: true })} aria-label={color} />
        ))}
      </div>
      <Button variant="ghost" onClick={() => setWear({ capOn: !(world?.capOn ?? false) })}>{world?.capOn ? t('cap_off') : t('cap_on')}</Button>
      <Button onClick={() => navigate('/shop')}>{t('shop')}</Button>
    </ScreenShell>
  )
}

export function GardenScreen() {
  const { t } = useT()
  const navigate = useNavigate()
  const activeId = useProfile((state) => state.activeId)
  const world = useWorld((state) => state.byChild[activeId])
  const prayers = useDay((state) => state.byChild[activeId]?.[todayKey()]?.prayers ?? [])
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
        {GARDEN_SLOTS.map((slot) => <div key={slot} className="slot">{emoji(world?.garden[slot])}</div>)}
      </div>
      {night ? <p>{t('prayer_done')}</p> : null}
      <Button onClick={() => navigate('/shop')}>{t('shop')}</Button>
    </ScreenShell>
  )
}

export function ShopScreen() {
  const { t } = useT()
  const activeId = useProfile((state) => state.activeId)
  const owned = useWorld((state) => state.byChild[activeId]?.owned ?? [])
  const xp = useRewards((state) => state.byChild[activeId]?.xp ?? 0)
  const level = levelFromXp(xp).level
  const cats = ['furniture', 'plants', 'toys', 'clothes', 'hats'] as const
  return (
    <ScreenShell>
      <TopBar />
      <h2>{t('shop')}</h2>
      {cats.map((cat) => (
        <section key={cat}>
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
    <div className="card">
      <div>{item.emoji}</div>
      <strong>{t(item.nameKey)}</strong>
      <p>{item.price}</p>
      <Button
        disabled={locked}
        onClick={() => {
          if (buyItem(item.id)) setFly(item.emoji)
        }}
      >
        {locked ? t('need_level') : owned && item.place !== 'food' ? t('owned') : t('buy')}
      </Button>
      {fly ? <span className="heart-pop">{fly}</span> : null}
    </div>
  )
}

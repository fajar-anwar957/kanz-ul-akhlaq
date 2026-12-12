import { useEffect, useMemo, useState } from 'react'
import { CalculationMethod, Coordinates, PrayerTimes } from 'adhan'
import { ScreenShell } from '../../design/ScreenShell'
import { TopBar } from '../../design/TopBar'
import { BilalTalk } from '../../design/BilalTalk'
import { bilalStall } from '../../data/bilalTour'
import { Card } from '../../design/Card'
import { useT } from '../../i18n'
import { useProfile } from '../../state/profile'
import { useDay } from '../../state/day'
import { useRewards } from '../../state/rewards'
import { useSettings } from '../../state/settings'
import { CITIES, cityById } from '../../data/cities'
import { duaOfDay } from '../../data/duas'
import { dayOfYear, formatTime, todayKey } from '../../lib/date'
import { ensureToday, markPrayer } from '../../logic/engine'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Button } from '../../design/Button'

const NAMES = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const

export function PrayersScreen() {
  const { t, lang } = useT()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const flow = params.get('flow') === '1'
  const activeId = useProfile((state) => state.activeId)
  const plan = useDay((state) => state.byChild[activeId]?.[todayKey()])
  const streak = useRewards((state) => state.byChild[activeId]?.prayerStreak ?? 0)
  const cityId = useSettings((state) => state.city)
  const notifications = useSettings((state) => state.notifications)
  const [city, setCity] = useState(cityId)
  const place = cityById(city)
  const times = useMemo(() => {
    const prayer = new PrayerTimes(new Coordinates(place.lat, place.lon), new Date(), CalculationMethod.Karachi())
    return { fajr: prayer.fajr, dhuhr: prayer.dhuhr, asr: prayer.asr, maghrib: prayer.maghrib, isha: prayer.isha }
  }, [place])
  const dua = duaOfDay(dayOfYear(todayKey()))

  useEffect(() => { void ensureToday() }, [])
  useEffect(() => {
    if (!notifications || typeof Notification === 'undefined') return
    const id = window.setInterval(() => {
      const now = Date.now()
      NAMES.forEach((name) => {
        const when = times[name].getTime()
        if (Math.abs(now - when) < 30000 && Notification.permission === 'granted') {
          new Notification(t(name))
        }
      })
    }, 20000)
    return () => window.clearInterval(id)
  }, [notifications, times, t])

  return (
    <ScreenShell>
      <TopBar />
      <BilalTalk text={bilalStall('prayers', lang, 'prayers-open')} auto={false} />
      <label className="tiny">{t('city')}</label>
      <select className="field" value={city} onChange={(event) => { setCity(event.target.value); useSettings.getState().setCity(event.target.value) }}>
        {CITIES.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
      <p>{t('prayer_streak')}: {streak}</p>
      <div className="lamp-row">
        {NAMES.map((name) => {
          const on = plan?.prayers.includes(name)
          return (
            <button key={name} type="button" className={on ? 'lamp on' : 'lamp'} onClick={() => void markPrayer(name)}>
              {t(name)}
              <div className="tiny">{formatTime(times[name])}</div>
            </button>
          )
        })}
      </div>
      <Card>
        <p className="tiny">{t('dua_of_day')}</p>
        <p className="arabic">{dua.arabic}</p>
        <p>{dua.translit}</p>
        <p>{dua.meaning[lang]}</p>
      </Card>
      {flow ? <Button onClick={() => navigate('/')}>{t('next_home')}</Button> : null}
    </ScreenShell>
  )
}

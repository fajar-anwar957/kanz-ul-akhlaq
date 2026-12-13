import { CalculationMethod, Coordinates, PrayerTimes } from 'adhan'
import { cityById } from '../data/cities'
import { formatTime } from '../lib/date'
import { useSettings } from '../state/settings'

export function timezoneForCity(id: string): string {
  if (id === 'dubai' || id === 'abu_dhabi' || id === 'sharjah') return 'Asia/Dubai'
  return 'Asia/Karachi'
}

export function hijriStamp(day = new Date()): string {
  try {
    const fmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
    })
    const parts = fmt.formatToParts(day)
    const read = (type: string) => parts.find((part) => part.type === type)?.value || ''
    const year = read('year')
    const month = read('month')
    const date = read('day')
    if (year && month && date) return `${year}-${month}-${date}`
  } catch {
    /* calendar not available */
  }
  return ''
}

export function todayPath(childId: string, date: string): string {
  const city = cityById(useSettings.getState().city)
  const params = new URLSearchParams({
    child_id: childId,
    date,
    city: city.name,
    lat: String(city.lat),
    lon: String(city.lon),
    tz: timezoneForCity(city.id),
  })
  const hijri = hijriStamp()
  if (hijri) params.set('hijri', hijri)
  try {
    const prayer = new PrayerTimes(new Coordinates(city.lat, city.lon), new Date(), CalculationMethod.Karachi())
    params.set(
      'prayers',
      JSON.stringify({
        fajr: formatTime(prayer.fajr),
        dhuhr: formatTime(prayer.dhuhr),
        asr: formatTime(prayer.asr),
        maghrib: formatTime(prayer.maghrib),
        isha: formatTime(prayer.isha),
      }),
    )
  } catch {
    /* adhan can fail on a bad date; the agent plans without prayer times */
  }
  return `/kids/today?${params.toString()}`
}

import { useSettings } from '../state/settings'

/**
 * Optional family faith features: prayers, the mosque place and its games,
 * duas, hadith and faith missions. The code stays, but they are hidden unless
 * `faithOn` is turned on in settings. Off by default in this prototype.
 */
export const FAITH_GAMES = new Set<string>(['wudu', 'salah', 'dua-memory'])
export const FAITH_PLACES = new Set<string>(['mosque'])
export const FAITH_STORIES = new Set<string>(['lib_009_quiet_masjid'])
export const FAITH_TASKS = new Set<string>(['say_bismillah'])
export const FAITH_MISSIONS = new Set<string>([
  'kin_salam_first',
  'res_salam_dada',
  'res_salam_dadi',
  'res_salam_nana',
  'res_salam_nani',
  'res_ask_dua',
  'gra_dua_food',
  'gra_notice_weather',
  'tog_salah_one',
  'tog_dua_night',
  'ctx_jummah_ready',
  'ctx_ramadan_suhoor',
  'ctx_ramadan_iftar',
  'ctx_ramadan_share',
  'ctx_eid_card_dadi',
  'ctx_eid_card_home',
  'ctx_new_year_thanks',
])

const FAITH_WORDS =
  /\b(salah|salat|namaz|prayer|pray|wudu|dua|mosque|masjid|jummah|quran|hadith|bismillah|alhamdulillah|mashaallah|inshaallah|ramadan|iftar|suhoor|eid|islamic)\b/i

export function faithOn(): boolean {
  return useSettings.getState().faithOn === true
}

export function useFaithOn(): boolean {
  return useSettings((state) => state.faithOn === true)
}

export function isFaithMission(item: { id?: string; title_en?: string; why_en?: string; title?: string }): boolean {
  if (item.id && FAITH_MISSIONS.has(item.id)) return true
  return FAITH_WORDS.test(`${item.title_en ?? item.title ?? ''} ${item.why_en ?? ''}`)
}

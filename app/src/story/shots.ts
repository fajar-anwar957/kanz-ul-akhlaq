export const SHOT_NAMES = [
  'establish_zoom_in',
  'pan_left_to_right',
  'pan_right_to_left',
  'hero_walks_in_left',
  'hero_walks_in_right',
  'closeup_hero',
  'closeup_pet',
  'two_shot',
  'pet_jumps_heart',
  'surprise_shake',
  'thinking_pause',
  'celebrate_confetti',
  'sad_soft_rain',
  'day_to_night_fade',
  'choice_freeze',
] as const

export type ShotName = (typeof SHOT_NAMES)[number]

export const PLACES = [
  'home_kitchen',
  'home_room',
  'home_courtyard',
  'garden',
  'farm',
  'classroom',
  'school_yard',
  'masjid_courtyard',
  'street',
  'park',
  'night_sky',
] as const

export type PlaceName = (typeof PLACES)[number]

export const MOODS = ['happy', 'sad', 'think', 'cheer', 'talk', 'sleep', 'surprised', 'idle'] as const

export type ShotMotion = {
  duration: number
  bgX: [string, string]
  bgScale: [number, number]
  hero: { x: [string, string]; y: [string, string]; scale: [number, number]; opacity?: number }
  pet: { x: [string, string]; y: [string, string]; scale: [number, number] } | null
  shake?: boolean
  rain?: boolean
  confetti?: boolean
  freeze?: boolean
  night?: boolean
}

const still = (x: string, y: string, scale: number) => ({ x: [x, x] as [string, string], y: [y, y] as [string, string], scale: [scale, scale] as [number, number] })

export const SHOTS: Record<ShotName, ShotMotion> = {
  establish_zoom_in: { duration: 6, bgX: ['0%', '0%'], bgScale: [1.05, 1.18], hero: still('18%', '58%', 0.85), pet: still('62%', '70%', 0.7) },
  pan_left_to_right: { duration: 6, bgX: ['-8%', '8%'], bgScale: [1.2, 1.2], hero: { x: ['8%', '30%'], y: ['60%', '58%'], scale: [0.8, 0.85] }, pet: { x: ['18%', '42%'], y: ['74%', '72%'], scale: [0.6, 0.65] } },
  pan_right_to_left: { duration: 6, bgX: ['8%', '-8%'], bgScale: [1.2, 1.2], hero: { x: ['48%', '22%'], y: ['60%', '58%'], scale: [0.8, 0.85] }, pet: { x: ['62%', '36%'], y: ['74%', '72%'], scale: [0.6, 0.65] } },
  hero_walks_in_left: { duration: 5, bgX: ['0%', '0%'], bgScale: [1.08, 1.08], hero: { x: ['-20%', '22%'], y: ['60%', '56%'], scale: [0.7, 0.9] }, pet: still('68%', '72%', 0.62) },
  hero_walks_in_right: { duration: 5, bgX: ['0%', '0%'], bgScale: [1.08, 1.08], hero: { x: ['110%', '58%'], y: ['60%', '56%'], scale: [0.7, 0.9] }, pet: still('18%', '72%', 0.62) },
  closeup_hero: { duration: 5, bgX: ['0%', '0%'], bgScale: [1.3, 1.4], hero: { x: ['50%', '50%'], y: ['58%', '48%'], scale: [1.15, 1.45] }, pet: null },
  closeup_pet: { duration: 5, bgX: ['0%', '0%'], bgScale: [1.25, 1.35], hero: still('12%', '78%', 0.4), pet: { x: ['70%', '52%'], y: ['80%', '58%'], scale: [0.7, 1.3] } },
  two_shot: { duration: 6, bgX: ['0%', '0%'], bgScale: [1.1, 1.12], hero: still('28%', '58%', 0.95), pet: still('66%', '70%', 0.75) },
  pet_jumps_heart: { duration: 5, bgX: ['0%', '0%'], bgScale: [1.1, 1.1], hero: still('24%', '60%', 0.85), pet: { x: ['70%', '48%'], y: ['78%', '46%'], scale: [0.7, 0.9] } },
  surprise_shake: { duration: 4, bgX: ['0%', '0%'], bgScale: [1.12, 1.16], hero: still('40%', '58%', 1), pet: still('62%', '72%', 0.7), shake: true },
  thinking_pause: { duration: 6, bgX: ['0%', '0%'], bgScale: [1.08, 1.1], hero: still('46%', '58%', 1), pet: still('72%', '74%', 0.55) },
  celebrate_confetti: { duration: 6, bgX: ['0%', '0%'], bgScale: [1, 1.08], hero: { x: ['40%', '40%'], y: ['62%', '50%'], scale: [0.9, 1.05] }, pet: { x: ['62%', '58%'], y: ['78%', '64%'], scale: [0.65, 0.8] }, confetti: true },
  sad_soft_rain: { duration: 7, bgX: ['0%', '0%'], bgScale: [1.08, 1.12], hero: still('42%', '64%', 0.9), pet: still('64%', '76%', 0.6), rain: true },
  day_to_night_fade: { duration: 7, bgX: ['0%', '0%'], bgScale: [1.05, 1.15], hero: still('36%', '60%', 0.85), pet: still('60%', '72%', 0.65), night: true },
  choice_freeze: { duration: 8, bgX: ['0%', '0%'], bgScale: [1.08, 1.08], hero: still('32%', '56%', 0.9), pet: still('66%', '70%', 0.65), freeze: true },
}

export function safeShot(name: string): ShotName {
  return (SHOT_NAMES as readonly string[]).includes(name) ? (name as ShotName) : 'two_shot'
}

export function safePlace(name: string): PlaceName {
  return (PLACES as readonly string[]).includes(name) ? (name as PlaceName) : 'home_room'
}

export function safeMood(name: string): string {
  if (name === 'surprised') return 'cheer'
  if ((MOODS as readonly string[]).includes(name)) return name === 'surprised' ? 'cheer' : name
  return 'happy'
}

export function trimLine(input: string): string {
  const clean = input.replace(/\s+/g, ' ').trim()
  if (clean.length <= 140) return clean
  const cut = clean.slice(0, 140)
  const dot = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('!'), cut.lastIndexOf('?'), cut.lastIndexOf('۔'))
  if (dot > 40) return cut.slice(0, dot + 1)
  return `${cut.slice(0, 137).trim()}...`
}

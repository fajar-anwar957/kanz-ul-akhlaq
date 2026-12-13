/** Graphics quality tiers for a bright kids game that stays near 60 fps. */

export type QualityLevel = 'low' | 'medium' | 'high' | 'auto'

export interface QualityProfile {
  level: Exclude<QualityLevel, 'auto'>
  pixelRatioCap: number
  antialias: boolean
  bloom: boolean
  bloomStrength: number
  bloomThreshold: number
  bloomRadius: number
  softAo: boolean
  skyClouds: boolean
  exposure: number
  saturationBoost: number
}

const PROFILES: Record<Exclude<QualityLevel, 'auto'>, QualityProfile> = {
  low: {
    level: 'low',
    pixelRatioCap: 1,
    antialias: false,
    bloom: false,
    bloomStrength: 0,
    bloomThreshold: 1,
    bloomRadius: 0,
    softAo: false,
    skyClouds: false,
    exposure: 1.08,
    saturationBoost: 1.22,
  },
  medium: {
    level: 'medium',
    pixelRatioCap: 1.25,
    antialias: true,
    bloom: true,
    bloomStrength: 0.16,
    bloomThreshold: 0.9,
    bloomRadius: 0.35,
    softAo: false,
    skyClouds: true,
    exposure: 1.08,
    saturationBoost: 1.32,
  },
  high: {
    level: 'high',
    pixelRatioCap: 1.6,
    antialias: true,
    bloom: true,
    bloomStrength: 0.22,
    bloomThreshold: 0.86,
    bloomRadius: 0.42,
    softAo: true,
    skyClouds: true,
    exposure: 1.1,
    saturationBoost: 1.38,
  },
}

const STORAGE_KEY = 'kanz_look_quality_v1'

export function detectQualityLevel(): Exclude<QualityLevel, 'auto'> {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'low' || saved === 'medium' || saved === 'high') return saved
  } catch {
    /* ignore */
  }

  const cores = navigator.hardwareConcurrency || 4
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)

  if (isMobile || cores <= 4 || mem <= 2 || dpr >= 2.5) return 'low'
  if (cores >= 8 && mem >= 6 && !isMobile) return 'high'
  return 'medium'
}

export function getQualityProfile(level: QualityLevel = 'auto'): QualityProfile {
  const resolved = level === 'auto' ? detectQualityLevel() : level
  return { ...PROFILES[resolved] }
}

export function setStoredQuality(level: QualityLevel): void {
  try {
    if (level === 'auto') localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, level)
  } catch {
    /* ignore */
  }
}

/** Lightweight FPS watcher — drops quality if we fall below ~48 fps. */
export function watchFpsAndAdapt(
  getLevel: () => Exclude<QualityLevel, 'auto'>,
  onDowngrade: (next: Exclude<QualityLevel, 'auto'>) => void,
): () => void {
  let frames = 0
  let last = performance.now()
  let raf = 0
  let samples = 0

  const tick = (now: number) => {
    frames++
    const dt = now - last
    if (dt >= 1500) {
      const fps = (frames * 1000) / dt
      frames = 0
      last = now
      samples++
      if (samples >= 2 && fps < 48) {
        const cur = getLevel()
        const next = cur === 'high' ? 'medium' : cur === 'medium' ? 'low' : null
        if (next) {
          setStoredQuality(next)
          onDowngrade(next)
          samples = 0
        }
      }
    }
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
  return () => cancelAnimationFrame(raf)
}

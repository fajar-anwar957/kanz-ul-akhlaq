import { useSettings } from '../state/settings'
import type { GraphicsMode, QualityTier, QualityTierConfig } from './qualityTypes'

export type { GraphicsMode, QualityTier, QualityTierConfig } from './qualityTypes'

export const QUALITY_CONFIG: Record<QualityTier, QualityTierConfig> = {
  high: {
    dprMax: 1.5,
    dprMin: 1,
    shadows: true,
    shadowMap: 1024,
    antialias: true,
    bgAnimFps: 60,
    hubCastMax: 16,
  },
  medium: {
    dprMax: 1,
    dprMin: 1,
    shadows: false,
    shadowMap: 512,
    antialias: false,
    bgAnimFps: 20,
    hubCastMax: 16,
  },
  low: {
    dprMax: 1,
    dprMin: 1,
    shadows: false,
    shadowMap: 512,
    antialias: false,
    bgAnimFps: 12,
    hubCastMax: 16,
  },
}

/** Start light on laptops; AutoTierWatcher steps up when FPS stays high. */
const AUTO_START: QualityTier = 'low'

export function graphicsToTier(mode: GraphicsMode): QualityTier {
  if (mode === 'high') return 'high'
  if (mode === 'medium') return 'medium'
  if (mode === 'low') return 'low'
  return useSettings.getState().qualityTier || AUTO_START
}

export function getQualityConfig(tier?: QualityTier): QualityTierConfig {
  const resolved = tier ?? useActiveTier()
  return QUALITY_CONFIG[resolved]
}

export function useActiveTier(): QualityTier {
  const graphics = useSettings((state) => state.graphics)
  const qualityTier = useSettings((state) => state.qualityTier)
  if (graphics !== 'auto') return graphicsToTier(graphics)
  return qualityTier || AUTO_START
}

/** Module-facing quality API (persisted via settings store). */
export const qualityStore = {
  get currentTier(): QualityTier {
    return useActiveTierFromState()
  },
  get mode(): GraphicsMode {
    return useSettings.getState().graphics
  },
  setMode(mode: GraphicsMode): void {
    useSettings.getState().setGraphics(mode)
  },
  setTier(tier: QualityTier): void {
    useSettings.getState().setQualityTier(tier)
  },
}

function useActiveTierFromState(): QualityTier {
  const { graphics, qualityTier } = useSettings.getState()
  if (graphics !== 'auto') return graphicsToTier(graphics)
  return qualityTier || AUTO_START
}

export function ensureAutoTierDefault(): void {
  const state = useSettings.getState()
  if (state.graphics === 'auto' && !state.qualityTier) {
    state.setQualityTier(AUTO_START)
  }
}
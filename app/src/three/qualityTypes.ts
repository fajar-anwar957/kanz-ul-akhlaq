export type QualityTier = 'high' | 'medium' | 'low'
export type GraphicsMode = 'auto' | 'high' | 'medium' | 'low'

export type QualityTierConfig = {
  dprMax: number
  dprMin: number
  shadows: boolean
  shadowMap: number
  antialias: boolean
  bgAnimFps: number
  /** Max HubCast characters mounted (hero/pets prioritized). */
  hubCastMax: number
}
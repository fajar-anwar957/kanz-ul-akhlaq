import type { HeroActions, HeroActionEvent } from '../game/heroActions'

export interface FeatureJson {
  id: string
  title: string
  goal: string
  hint: string
  place: string
  places?: string[]
  zone?: string
  object_ids?: string[]
  duration_sec?: number
}

export interface FeatureContext {
  hero: HeroActions
  featureId: string
  meta: FeatureJson
  reportProgress: (current: number, total: number, label?: string) => void
  reportSuccess: (detail?: string) => void
  onAction: (fn: (ev: HeroActionEvent) => void) => () => void
  enterPlace: (placeId: string) => Promise<void>
  setPlayerNear: (x: number, y: number, z: number) => void
  step: (n?: number) => void
  spawnMarker: (
    id: string,
    place: string,
    pos: { x: number; y?: number; z: number },
    actions: string[],
    opts?: { type?: string; item?: string; label?: string; color?: number; prop?: string },
  ) => void
  clearMarkers: () => void
}

export interface FeatureModule {
  id: string
  meta: FeatureJson
  start(ctx: FeatureContext): void | Promise<void>
  update?(dt: number, ctx: FeatureContext): void
  autoComplete(ctx: FeatureContext): Promise<boolean>
  stop?(ctx: FeatureContext): void
}

export interface FeatureHostApi {
  start: (id: string) => Promise<boolean>
  stop: () => void
  autoComplete: () => Promise<{ id: string; ok: boolean; error?: string }>
  status: () => {
    active: string | null
    success: boolean
    progress: string
    goal: string
    hintShown: boolean
  }
  list: () => string[]
  _tick: (dt: number) => void
}

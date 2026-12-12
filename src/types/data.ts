export interface Vec3 {
  x: number
  y: number
  z: number
}

export interface CameraConfig {
  mode: 'follow' | 'fixed'
  distance: number
  height: number
  lookAtHeight: number
}

export interface CameraView {
  id: string
  distance: number
  height: number
  lookAtHeight: number
  offset?: Vec3
}

export interface AreaMapInfo {
  label: string
  color: string
  unlocked: boolean
  isPlaceholder: boolean
}

export interface AreaDef {
  id: string
  name: string
  kind: 'placeholder' | 'glb'
  model: string | null
  spawn: Vec3
  camera: CameraConfig
  map: AreaMapInfo
}

export interface WorldDef {
  id: string
  name: string
  startAreaId: string
  spawn: Vec3
  ambientSound: string
  skyColor: string
  groundColor: string
  sun: {
    color: string
    intensity: number
    position: Vec3
  }
}

export type ZoneAction =
  | { type: 'load_area'; areaId: string; entrySpot?: string }
  | { type: 'camera_view'; viewId: string }
  | { type: 'start_scene'; sceneId: string }

export interface ZoneDef {
  id: string
  areaId: string
  label: string
  shape: 'box'
  center: Vec3
  size: Vec3
  action: ZoneAction
}

export interface SpotDef {
  id: string
  areaId: string
  label: string
  position: Vec3
  rotationY: number
}

export interface RecipeObject {
  id: string
  spotId: string
  label: string
  color: string
  offset?: Vec3
}

export interface DialogueLine {
  /** Empty / omitted → narrator style (no name plate). */
  speaker?: string
  portrait?: string
  text: string
  /** When true, force narrator presentation even if speaker is set. */
  narrator?: boolean
}

export interface ChoiceDef {
  id: string
  label: string
  correct: boolean
  stars: number
  response: string
  sound: string
}

export interface RecipeDef {
  id: string
  title: string
  value: string
  valueArabic: string
  task: string
  starsOnComplete: number
  areaId: string
  triggerSpotId: string
  objects: RecipeObject[]
  dialogue: DialogueLine[]
  choices: ChoiceDef[]
  reward: {
    headline: string
    message: string
    value: string
  }
}

export type HeroId = 'yusuf' | 'mariyam'

export type ScreenId =
  | 'loading'
  | 'intro'
  | 'menu'
  | 'settings'
  | 'hero'
  | 'map'
  | 'hud'
  | 'dialogue'
  | 'choice'
  | 'pause'
  | 'reward'

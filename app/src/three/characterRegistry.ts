import type { LogicalAction, MoodName } from './AnimationController'
import { modelUrl } from './AssetCache'

export type CharacterGroup = 'kid' | 'family' | 'adult' | 'animal' | 'other'

export type CharacterEntry = {
  id: string
  label: string
  url: string
  /** Metres, feet to head, after CharacterRoot scales the mesh. */
  targetHeight: number
  group: CharacterGroup
  /**
   * Clip names we have written evidence for.
   * Empty means "open the lab and read the file" — do not invent Mixamo names.
   */
  expectedClips: string[]
  clipsConfirmed: boolean
  rigged: boolean
  aliases?: Partial<Record<LogicalAction | MoodName, string[]>>
  notes: string
}

const familyClips = ['Idle', 'Walk', 'Wave', 'Picking', 'Carrying', 'Kneeling', 'Jump']

/**
 * Every cast GLB the kids app can mount.
 * URLs are served from `app/public/models` (copied from `public/models`).
 */
export const CHARACTER_REGISTRY: CharacterEntry[] = [
  {
    id: 'zuzu',
    label: 'Zuzu',
    url: modelUrl('zuzu.glb'),
    targetHeight: 1.28,
    group: 'kid',
    expectedClips: ['Talking', 'Waving', 'Thinking', 'Pointing_Gesture', 'Jumping_Up', 'Excited', 'Surprised', 'Sad_Idle', 'Sitting_Victory', 'Walking_Left_Turn'],
    clipsConfirmed: true,
    rigged: true,
    notes: 'Official AI mascot. Bright PBR textures; metalness clamped for stage lighting.',
  },
  {
    id: 'bilal',
    label: 'Bilal',
    url: modelUrl('bilal.glb'),
    targetHeight: 1.42,
    group: 'kid',
    expectedClips: ['Idle', 'Walk', 'Talking', 'Wave'],
    clipsConfirmed: true,
    rigged: true,
    notes: 'Boy hero used on the portrait stage. Clips recorded in the 2026-12-11 build note.',
  },
  {
    id: 'yusuf',
    label: 'Yusuf',
    url: modelUrl('yusuf.glb'),
    targetHeight: 1.42,
    group: 'kid',
    expectedClips: ['Idle', 'Walk', 'Run', 'Sit'],
    clipsConfirmed: true,
    rigged: true,
    aliases: {
      Wave: ['Wave', 'Waving', 'Idle'],
      Talking: ['Talking', 'Talk', 'Idle'],
      Happy: ['Run', 'Jump', 'Walk', 'Idle'],
    },
    notes: 'Older boy GLB. Wave and talking on the portrait stage are procedural when those clips are absent.',
  },
  {
    id: 'mariyam',
    label: 'Mariyam',
    url: modelUrl('mariyam_shape.glb'),
    targetHeight: 1.42,
    group: 'kid',
    expectedClips: [],
    clipsConfirmed: true,
    rigged: false,
    notes: 'Shape mesh, not a rig. The portrait stage bobs her. No clip names to map.',
  },
  {
    id: 'shamma',
    label: 'Shamma',
    url: modelUrl('shamma.glb'),
    targetHeight: 1.3,
    group: 'kid',
    expectedClips: ['Idle', 'Catwalk Walking', 'Standing Arguing', 'Waving Gesture'],
    clipsConfirmed: true,
    rigged: true,
    aliases: {
      Walk: ['Catwalk Walking', 'Walk', 'Walking'],
      Wave: ['Waving Gesture', 'Wave', 'Waving'],
      Talking: ['Standing Arguing', 'Talking', 'Talk'],
      Happy: ['Waving Gesture', 'Catwalk Walking'],
    },
    notes: 'Walk maps to Catwalk Walking. Wave maps to Waving Gesture. There is no Talking clip.',
  },
  {
    id: 'hamza',
    label: 'Hamza',
    url: modelUrl('hamza.glb'),
    targetHeight: 1.4,
    group: 'family',
    expectedClips: familyClips,
    clipsConfirmed: true,
    rigged: true,
    notes: 'Textured family model. Skeleton and clips were fitted from the family rig.',
  },
  {
    id: 'ahmad',
    label: 'Ahmad',
    url: modelUrl('ahmad.glb'),
    targetHeight: 1.4,
    group: 'family',
    expectedClips: familyClips,
    clipsConfirmed: true,
    rigged: true,
    notes: 'Family rig: Idle, Walk, Wave, Picking, Carrying, Kneeling, Jump.',
  },
  {
    id: 'ammi',
    label: 'Ammi',
    url: modelUrl('ammi.glb'),
    targetHeight: 1.7,
    group: 'family',
    expectedClips: familyClips,
    clipsConfirmed: true,
    rigged: true,
    notes: 'Textured mother. Animations fitted from the family rig, not a separate Mixamo file.',
  },
  {
    id: 'abbu',
    label: 'Abbu',
    url: modelUrl('abbu.glb'),
    targetHeight: 1.75,
    group: 'family',
    expectedClips: familyClips,
    clipsConfirmed: true,
    rigged: true,
    notes: 'Textured father. Animations fitted from the family rig.',
  },
  {
    id: 'dada_jan',
    label: 'Dada Jan',
    url: modelUrl('dada_jan.glb'),
    targetHeight: 1.7,
    group: 'family',
    expectedClips: familyClips,
    clipsConfirmed: true,
    rigged: true,
    notes: 'Authored family rig.',
  },
  {
    id: 'dadi_jan',
    label: 'Dadi Jan',
    url: modelUrl('dadi_jan.glb'),
    targetHeight: 1.62,
    group: 'family',
    expectedClips: familyClips,
    clipsConfirmed: true,
    rigged: true,
    notes: 'Authored family rig. Slightly shorter than Dada Jan.',
  },
  {
    id: 'aunty_amina',
    label: 'Aunty Amina',
    url: modelUrl('aunty_amina.glb'),
    targetHeight: 1.7,
    group: 'adult',
    expectedClips: ['Idle', 'Walking', 'Talking', 'Waving'],
    clipsConfirmed: true,
    rigged: true,
    notes: 'Walking and Waving are the Walk and Wave clips. Confirmed from the GLB.',
  },
  {
    id: 'uncle_saeed',
    label: 'Uncle Saeed',
    url: modelUrl('uncle_saeed.glb'),
    targetHeight: 1.75,
    group: 'adult',
    expectedClips: [
      'uncle_saeed_breathing_idle',
      'uncle_saeed_carrying',
      'uncle_saeed_jump',
      'uncle_saeed_kneel',
      'uncle_saeed_picking_up',
      'uncle_saeed_walking',
      'uncle_saeed_waving',
    ],
    clipsConfirmed: true,
    rigged: true,
    notes: 'Clip names are prefixed. Idle, Walk, Wave, and Jump still resolve from those words.',
  },
  {
    id: 'billu',
    label: 'Billu',
    url: modelUrl('billu.glb'),
    targetHeight: 0.62,
    group: 'animal',
    expectedClips: ['Idle', 'Walk', 'Trot', 'Run', 'Sit', 'Meow'],
    clipsConfirmed: true,
    rigged: true,
    aliases: {
      Walk: ['Walk', 'Trot'],
      Talking: ['Meow', 'Talking'],
      Wave: ['Meow', 'Wave'],
      Happy: ['Trot', 'Run', 'Walk'],
      Sad: ['Sit'],
      Surprised: ['Meow', 'Jump'],
      Excited: ['Run', 'Trot'],
      Naughty: ['Run', 'Trot'],
    },
    notes: 'Portrait height is 0.62 m so he matches Billu3D. The root world scales this same GLB to 0.25 m.',
  },
  {
    id: 'doggi',
    label: 'Doggi',
    url: modelUrl('doggi.glb'),
    targetHeight: 0.6,
    group: 'animal',
    expectedClips: ['Idle', 'Walk', 'Trot', 'Run', 'Sit', 'Bark'],
    clipsConfirmed: true,
    rigged: true,
    aliases: {
      Walk: ['Walk', 'Trot', 'Run'],
      Talking: ['Bark', 'Talking'],
      Happy: ['Run', 'Walk', 'Trot'],
      Excited: ['Run'],
      Sad: ['Sit'],
      Naughty: ['Run', 'Trot'],
    },
    notes: 'Talking plays Bark. Same locomotion set as Billu, without Meow.',
  },
  {
    id: 'cow',
    label: 'Cow',
    url: modelUrl('cow.glb'),
    targetHeight: 1.1,
    group: 'animal',
    expectedClips: [],
    clipsConfirmed: true,
    rigged: false,
    notes: 'Static mesh, no animation clips. Root-game height 1.1 m. The calf stand-in there is 0.85 m.',
  },
  {
    id: 'chicken',
    label: 'Chicken',
    url: modelUrl('chicken.glb'),
    targetHeight: 0.35,
    group: 'animal',
    expectedClips: [],
    clipsConfirmed: true,
    rigged: false,
    notes: 'Static mesh, no animation clips. Root-game hen height.',
  },
  {
    id: 'thief',
    label: 'Thief',
    url: modelUrl('thief_animated.glb'),
    targetHeight: 1.75,
    group: 'other',
    expectedClips: ['Idle', 'LookAround', 'Running', 'SadIdle', 'SneakWalk'],
    clipsConfirmed: true,
    rigged: true,
    notes: 'Walk plays SneakWalk. Sad plays SadIdle. Excited can play Running. `thief.glb` is the static mesh and is not listed separately.',
  },
]

export function characterById(id: string): CharacterEntry | undefined {
  return CHARACTER_REGISTRY.find((entry) => entry.id === id)
}

export { modelUrl } from './AssetCache'

export const CHARACTER_URLS = CHARACTER_REGISTRY.map((entry) => entry.url)

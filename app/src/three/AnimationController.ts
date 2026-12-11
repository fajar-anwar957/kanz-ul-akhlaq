import * as THREE from 'three'

export const LOGICAL_ACTIONS = ['Idle', 'Walk', 'Talking', 'Wave'] as const
export type LogicalAction = (typeof LOGICAL_ACTIONS)[number]

export const MOOD_NAMES = ['Happy', 'Sad', 'Surprised', 'Excited', 'Naughty'] as const
export type MoodName = (typeof MOOD_NAMES)[number]

export type ClipRequest = LogicalAction | MoodName | string

export type ClipResolve = {
  requested: string
  played: string | null
  /** True when a named alias matched. False when we held Idle or had nothing to play. */
  matched: boolean
}

const DEFAULT_ALIASES: Record<string, string[]> = {
  Idle: ['Idle', 'Stand', 'Standing', 'Breathing'],
  Walk: ['Walk', 'Walking', 'Trot'],
  Talking: ['Talking', 'Talk', 'Speak', 'Meow'],
  Wave: ['Wave', 'Waving', 'Greet'],
  Happy: ['Happy', 'Cheer', 'Cheering', 'Clapping', 'Jump', 'Jumping', 'Wave', 'Waving'],
  Sad: ['Sad', 'Sit', 'Kneeling'],
  Surprised: ['Surprised', 'Surprise', 'Jump', 'Jumping'],
  Excited: ['Excited', 'Cheer', 'Cheering', 'Run', 'Jump', 'Jumping', 'Dancing', 'Dance'],
  Naughty: ['Naughty', 'Dancing', 'Dance', 'Run', 'Trot'],
}

function normalizeKey(name: string): string {
  return name
    .replace(/^mixamo\.com\|/i, '')
    .replace(/^armature\|/i, '')
    .replace(/\|/g, '')
    .trim()
    .toLowerCase()
}

/**
 * Score how well a clip name answers a request.
 * Handles prefixed rigs (`uncle_saeed_walking`) and glued words (`SneakWalk`, `SadIdle`)
 * without treating SadIdle as a plain Idle.
 */
function fuzzyScore(clipNorm: string, requestNorm: string): number {
  if (!requestNorm || requestNorm.length < 3) return 0
  if (requestNorm === 'idle' && clipNorm.includes('sad')) return 0
  const parts = clipNorm.split(/[^a-z0-9]+/).filter(Boolean)
  if (parts.includes(requestNorm)) return 100
  if (parts.some((part) => part.startsWith(requestNorm))) return 80
  if (parts.some((part) => part.length >= 4 && requestNorm.startsWith(part))) return 70
  if (parts.some((part) => part.endsWith(requestNorm) && part.length > requestNorm.length)) return 60
  if (clipNorm.endsWith(requestNorm) && clipNorm.length > requestNorm.length) return 50
  if (clipNorm.startsWith(requestNorm) && clipNorm.length > requestNorm.length) return 40
  return 0
}

/** Freeze hip/root translation to the first frame so the clip stays in place. */
export function stripRootMotion(clip: THREE.AnimationClip): THREE.AnimationClip {
  const clone = clip.clone()
  for (const track of clone.tracks) {
    if (!/\.position$/i.test(track.name)) continue
    if (!/(hips|^root|armature)/i.test(track.name)) continue
    const values = track.values as Float32Array | number[]
    if (values.length < 3) continue
    const x0 = values[0] ?? 0
    const y0 = values[1] ?? 0
    const z0 = values[2] ?? 0
    for (let i = 0; i < values.length; i += 3) {
      values[i] = x0
      values[i + 1] = y0
      values[i + 2] = z0
    }
  }
  return clone
}

/**
 * One mixer for one model. Call update() from a single useFrame.
 * Creating a second controller on the same root will fight this one — don't.
 */
export class AnimationController {
  readonly mixer: THREE.AnimationMixer
  readonly root: THREE.Object3D
  lastResolve: ClipResolve = { requested: 'Idle', played: null, matched: false }

  private actions = new Map<string, THREE.AnimationAction>()
  private byNorm = new Map<string, string>()
  private aliases: Record<string, string[]>
  private current: THREE.AnimationAction | null = null
  private currentName: string | null = null
  private disposed = false

  constructor(root: THREE.Object3D, clips: THREE.AnimationClip[], aliases?: Record<string, string[]>) {
    this.root = root
    this.mixer = new THREE.AnimationMixer(root)
    this.aliases = { ...DEFAULT_ALIASES }
    if (aliases) {
      for (const [key, names] of Object.entries(aliases)) {
        if (names && names.length) this.aliases[key] = names
      }
    }
    this.addClips(clips)
  }

  get clipNames(): string[] {
    return [...this.actions.keys()]
  }

  get activeName(): string | null {
    return this.currentName
  }

  addClips(clips: THREE.AnimationClip[]): void {
    if (this.disposed) return
    for (const clip of clips) {
      if (!clip || this.actions.has(clip.name)) continue
      const action = this.mixer.clipAction(stripRootMotion(clip), this.root)
      action.enabled = true
      action.setEffectiveWeight(1)
      action.setLoop(THREE.LoopRepeat, Infinity)
      action.clampWhenFinished = false
      this.actions.set(clip.name, action)
      const norm = normalizeKey(clip.name)
      if (!this.byNorm.has(norm)) this.byNorm.set(norm, clip.name)
    }
  }

  hasClip(name: string): boolean {
    return this.resolveName(name) != null
  }

  /** True when this action/mood has its own clip, not merely an Idle fallback. */
  hasDedicated(name: string): boolean {
    const names = this.aliases[name] ?? [name]
    return names.some((candidate) => this.resolveName(candidate) != null)
  }

  play(name: string, fade = 0.24): ClipResolve {
    const resolved = this.resolveName(name)
    if (!resolved) {
      this.lastResolve = { requested: name, played: this.currentName, matched: false }
      return this.lastResolve
    }
    this.crossfadeTo(resolved, fade)
    this.lastResolve = { requested: name, played: resolved, matched: true }
    return this.lastResolve
  }

  playLogical(action: LogicalAction, fade = 0.24): ClipResolve {
    return this.playFirst(this.aliases[action] ?? [action], action, fade)
  }

  playMood(mood: MoodName, fade = 0.24): ClipResolve {
    return this.playFirst(this.aliases[mood] ?? [mood], mood, fade)
  }

  playFirst(names: string[], requested: string, fade = 0.24): ClipResolve {
    for (const name of names) {
      const resolved = this.resolveName(name)
      if (!resolved) continue
      this.crossfadeTo(resolved, fade)
      this.lastResolve = { requested, played: resolved, matched: true }
      return this.lastResolve
    }
    const idle = this.resolveName('Idle') ?? this.resolveName('idle')
    if (idle) {
      this.crossfadeTo(idle, fade)
      this.lastResolve = { requested, played: idle, matched: false }
      return this.lastResolve
    }
    this.lastResolve = { requested, played: this.currentName, matched: false }
    return this.lastResolve
  }

  update(delta: number): void {
    if (this.disposed) return
    this.mixer.update(delta)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.mixer.stopAllAction()
    this.mixer.uncacheRoot(this.root)
    this.actions.clear()
    this.byNorm.clear()
    this.current = null
    this.currentName = null
  }

  private resolveName(name: string): string | null {
    if (this.actions.has(name)) return name
    const norm = normalizeKey(name)
    const exact = this.byNorm.get(norm)
    if (exact) return exact
    let best: { name: string; score: number } | null = null
    for (const clipName of this.actions.keys()) {
      const score = fuzzyScore(normalizeKey(clipName), norm)
      if (score <= 0) continue
      if (!best || score > best.score) best = { name: clipName, score }
    }
    return best?.name ?? null
  }

  private crossfadeTo(name: string, fade: number): void {
    const next = this.actions.get(name)
    if (!next || this.disposed) return
    if (this.current === next) return
    next.enabled = true
    next.setEffectiveWeight(1)
    next.setLoop(THREE.LoopRepeat, Infinity)
    next.clampWhenFinished = false
    const prev = this.current
    if (prev && prev !== next) {
      next.reset().play()
      prev.crossFadeTo(next, fade, false)
    } else {
      next.reset().fadeIn(Math.max(0.05, fade)).play()
    }
    this.current = next
    this.currentName = name
  }
}

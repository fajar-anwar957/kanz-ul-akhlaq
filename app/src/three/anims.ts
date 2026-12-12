import * as THREE from 'three'
import type { AnimationController } from './AnimationController'
import type { Mood } from '../types'

export const EXTRA_CLIPS = ['Waving', 'Jumping', 'Clapping', 'Cheering', 'Thinking', 'Talking', 'Sad', 'Dancing', 'Wave']

export const MOOD_CLIPS: Record<Mood, string[]> = {
  idle: ['Idle'],
  happy: ['Walk', 'Idle'],
  cheer: ['Wave', 'Waving', 'Cheering', 'Clapping', 'Jumping', 'Dancing', 'Idle'],
  talk: ['Talking', 'Idle'],
  think: ['Thinking', 'Idle'],
  sad: ['Sad', 'Sit', 'Idle'],
  sleep: ['Sit', 'Idle'],
}

export function findBone(root: THREE.Object3D, part: string): THREE.Bone | null {
  let found: THREE.Bone | null = null
  root.traverse((obj) => {
    const bone = obj as THREE.Bone
    if (bone.isBone && bone.name.toLowerCase().includes(part.toLowerCase())) {
      if (!found || bone.name.length < found.name.length) found = bone
    }
  })
  return found
}

/** @deprecated CharacterRoot measures and grounds models. Kept for older callers. */
export function fitHeight(root: THREE.Object3D, height: number): THREE.Box3 {
  root.position.set(0, 0, 0)
  root.scale.set(1, 1, 1)
  root.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(root)
  const size = new THREE.Vector3()
  box.getSize(size)
  const scale = height / (size.y || 1)
  root.scale.setScalar(scale)
  root.updateMatrixWorld(true)
  const fitted = new THREE.Box3().setFromObject(root)
  const center = new THREE.Vector3()
  fitted.getCenter(center)
  root.position.x -= center.x
  root.position.z -= center.z
  root.position.y -= fitted.min.y
  root.updateMatrixWorld(true)
  return new THREE.Box3().setFromObject(root)
}

export function clipFits(clip: THREE.AnimationClip, root: THREE.Object3D): boolean {
  const names = new Set<string>()
  root.traverse((obj) => names.add(obj.name))
  return clip.tracks.some((track) => names.has(track.name.split('.')[0] ?? ''))
}

/**
 * Optional files in `/models/anims`. A clip is kept only when the file exists
 * and its tracks name bones on this model. Missing files are skipped.
 */
export async function loadExtraClips(root: THREE.Object3D): Promise<THREE.AnimationClip[]> {
  const found: THREE.AnimationClip[] = []
  for (const name of EXTRA_CLIPS) {
    const url = `/models/anims/${name}.fbx`
    try {
      const head = await fetch(url, { method: 'HEAD' })
      if (!head.ok) continue
      const mod = await import('three/examples/jsm/loaders/FBXLoader.js')
      const loader = new mod.FBXLoader()
      const fbx = await loader.loadAsync(url)
      const clip = fbx.animations[0]
      if (!clip || !clipFits(clip, root)) continue
      clip.name = name
      found.push(clip)
    } catch {
      /* extra clips are optional */
    }
  }
  return found
}

/** Add compatible extra FBX clips onto the single mixer. Returns how many were added. */
export async function attachExtraClips(controller: AnimationController, root: THREE.Object3D): Promise<number> {
  const clips = await loadExtraClips(root)
  controller.addClips(clips)
  return clips.length
}

/** @deprecated Prefer AnimationController.playFirst so a model never gets two mixers. */
export function playNamed(
  actions: Record<string, THREE.AnimationAction | null>,
  names: string[],
): THREE.AnimationAction | null {
  const action = names.map((name) => actions[name]).find((item) => item) ?? null
  if (!action) return null
  Object.values(actions).forEach((item) => {
    if (item && item !== action) item.fadeOut(0.2)
  })
  action.reset().fadeIn(0.2).play()
  return action
}

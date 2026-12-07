import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { fitCharacterHeight } from '../engine/character'
import { characterHeights, capsuleCenterOffset, capsuleHalfHeight } from './movementSettings'
import { colorForCharacter } from './softCharacter'
import {
  applyStandInLook,
  resolveCharacterModelUrl,
  resolveStandInKey,
} from './characterModels'
import { loadGltf } from '../world/gltfLoader'
import { sound } from '../audio/sound'

export type NpcAnim =
  | 'idle'
  | 'walk'
  | 'run'
  | 'talk'
  | 'wave'
  | 'sit'
  | 'nod'
  | 'point'
  | 'trot'
  | 'surprised'
  | 'laugh'
  | 'sad'

export type NpcBehavior =
  | { kind: 'idle' }
  | { kind: 'patrol'; points: Array<{ x: number; y: number; z: number }>; speed?: number }
  | { kind: 'sit' }
  | { kind: 'talk_pair' } // faces a partner id set via setTalkPartner
  | { kind: 'follow' } // follow hero

/** @deprecated Use resolveCharacterModelUrl from characterModels. */
const MODEL_URLS: Record<string, string> = {
  bilal: '/models/bilal.glb',
  yusuf: '/models/yusuf.glb',
  mariyam: '/models/mariyam_shape.glb',
  aunty_amina: '/models/aunty_amina.glb',
  'aunty amina': '/models/aunty_amina.glb',
  professor_aslam: '/models/professor_aslam.glb',
  'professor aslam': '/models/professor_aslam.glb',
  billu: '/models/billu.glb',
  doggi: '/models/doggi.glb',
  dogi: '/models/doggi.glb',
  shamma: '/models/shamma.glb',
  uncle_saeed: '/models/uncle_saeed.glb',
  'uncle saeed': '/models/uncle_saeed.glb',
  thief: '/models/thief_animated.glb',
  'the thief': '/models/thief_animated.glb',
  cow: '/models/cow.glb',
  chicken: '/models/chicken.glb',
  hen: '/models/chicken.glb',
}

const CHILD_IDS = /bilal|yusuf|mariyam|hamza|hiba|zara|shamma|ali|friend|classmate|brother|sister/i
const ANIMAL_IDS = /billu|doggi|dogi|hen|calf|cow|chicken|kitten|cat|dog\b/i
const KITTEEN_IDS = /billu|kitten|cat\b/i
const DOG_IDS = /doggi|dogi|\bdog\b/i
const COW_IDS = /cow|calf/i
const HEN_IDS = /hen|chicken/i

/** Per-character height overrides (metres). */
const HEIGHT_BY_ID: Record<string, number> = {
  professor_aslam: 1.75,
  'professor aslam': 1.75,
  uncle_saeed: 1.75,
  'uncle saeed': 1.75,
  aunty_amina: 1.7,
  'aunty amina': 1.7,
  shamma: 1.3,
  billu: 0.25,
  doggi: 0.6,
  dogi: 0.6,
  cow: 1.1,
  calf: 0.85,
  chicken: 0.35,
  hen: 0.35,
  thief: 1.75,
  'the thief': 1.75,
  'masked man': 1.75,
}

export interface NpcActor {
  id: string
  root: THREE.Group
  update(
    dt: number,
    opts: {
      heroPos: THREE.Vector3
      camPos: THREE.Vector3
      talking?: boolean
      follow?: boolean
      animateBudget: { used: number; max: number }
    },
  ): void
  setBehavior(b: NpcBehavior): void
  setTalkPartner(pos: THREE.Vector3 | null): void
  play(anim: NpcAnim, fade?: number): void
  /** Walk to a world spot then idle (optional callback). */
  walkTo(spot: { x: number; y: number; z: number }, onArrive?: () => void): void
  /** Leave sit behaviour and stand. */
  stand(): void
  /** Brief reaction: surprised | laugh | sad (falls back to talk/idle). */
  react(kind: 'surprised' | 'laugh' | 'sad'): void
  dispose(): void
}

/**
 * Animated story / background character with a real GLB.
 * Returns null when no model exists — never spawns a capsule dummy.
 * Soft-steps aside when the hero walks into them (never blocks the path).
 */
export async function createNpcActor(
  id: string,
  spawn: { x: number; y: number; z: number },
  opts?: { child?: boolean; modelUrl?: string; physics?: RAPIER.World; height?: number },
): Promise<NpcActor | null> {
  const key = String(id ?? '').trim().toLowerCase()
  const child = opts?.child ?? CHILD_IDS.test(key)
  const animal = ANIMAL_IDS.test(key)
  const isKitten = KITTEEN_IDS.test(key)
  const isDog = DOG_IDS.test(key)
  const isCow = COW_IDS.test(key)
  const isHen = HEN_IDS.test(key)
  const targetHeight =
    opts?.height ??
    HEIGHT_BY_ID[key] ??
    HEIGHT_BY_ID[key.replace(/\s+/g, '_')] ??
    (isKitten
      ? characterHeights.kitten
      : isDog
        ? characterHeights.dog
        : isHen
          ? 0.35
          : isCow
            ? 1.1
            : child
              ? characterHeights.child
              : characterHeights.adult)
  const url = resolveCharacterModelUrl(id, opts?.modelUrl)
  if (!url) {
    console.warn(`[npcActor] skip "${id}" — no GLB (needs a model)`)
    return null
  }

  let gltf
  try {
    gltf = await loadGltf(url)
  } catch (err) {
    console.warn(`[npcActor] skip "${id}" — failed to load ${url}`, err)
    return null
  }

  const root = new THREE.Group()
  root.name = `npc-${id}`
  root.userData.characterId = id
  root.userData.modelUrl = url
  root.position.set(spawn.x, spawn.y, spawn.z)

  // Kinematic capsule that moves with the NPC (invisible collider only)
  let npcBody: RAPIER.RigidBody | null = null
  const physics = opts?.physics ?? null
  if (physics && !animal) {
    const halfH = child ? capsuleHalfHeight() * 0.85 : capsuleHalfHeight()
    const radius = child ? 0.22 : 0.25
    const center = child ? targetHeight / 2 : capsuleCenterOffset()
    npcBody = physics.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(spawn.x, spawn.y + center, spawn.z)
        .lockRotations(),
    )
    physics.createCollider(
      RAPIER.ColliderDesc.capsule(halfH, radius).setFriction(0).setRestitution(0),
      npcBody,
    )
    root.userData.npcCenter = center
  }

  let mixer: THREE.AnimationMixer | null = null
  const actions = new Map<string, THREE.AnimationAction>()
  let currentAction: string | null = null
  let hips: THREE.Object3D | null = null
  const hipsBind = new THREE.Vector3()
  const model = gltf.scene
  fitCharacterHeight(model, targetHeight)
  const standIn = applyStandInLook(id, model)
  const labelHeight = standIn ? targetHeight * standIn.scale : targetHeight
  model.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = false
      obj.receiveShadow = false
      obj.frustumCulled = !isKitten
    }
    if (obj instanceof THREE.SkinnedMesh) {
      obj.frustumCulled = !isKitten
      obj.skeleton?.bones.forEach((b) => {
        b.frustumCulled = false
      })
    }
  })
  let visual: THREE.Object3D = model
  root.add(model)
  // Floating name label when this character is using a stand-in model
  if (resolveStandInKey(id)) {
    const label = makeNameSprite(id)
    label.position.y = labelHeight + 0.28
    root.add(label)
    root.userData.standInLabel = label
  }
  hips = findHips(model)
  if (hips) hipsBind.copy(hips.position)
  let hasClips = false
  let frozen = false
  let soundCooldown = 2 + Math.random() * 3
  let breathT = Math.random() * Math.PI * 2

  if (gltf.animations.length > 0) {
    hasClips = true
    mixer = new THREE.AnimationMixer(model)
    for (const clip of gltf.animations) {
      const mapped = normalizeAnimName(clip.name)
      const inPlace = stripRootMotion(clip)
      const action = mixer.clipAction(inPlace)
      action.enabled = true
      action.setEffectiveWeight(1)
      action.setLoop(THREE.LoopRepeat, Infinity)
      if (!actions.has(mapped)) actions.set(mapped, action)
      actions.set(clip.name.trim().toLowerCase(), action)
    }
    if (!actions.has('run') && actions.has('walk')) {
      actions.set('run', actions.get('walk')!)
    }
    if (!actions.has('walk') && actions.has('trot')) {
      actions.set('walk', actions.get('trot')!)
    }
    if (!actions.has('talk') && actions.has('idle')) {
      actions.set('talk', actions.get('idle')!)
    }
  }

  let behavior: NpcBehavior = { kind: 'idle' }
  let patrolIndex = 0
  let patrolWait = 0
  let waveCooldown = 0
  let nodTimer = 0
  let walkToTarget: { x: number; y: number; z: number } | null = null
  let walkToDone: (() => void) | null = null
  let talkPartner: THREE.Vector3 | null = null
  let facingYaw = 0
  let bob = 0
  let reactTimer = 0
  let idleVariantT = 2 + Math.random() * 4
  const moveSpeed = animal ? (isKitten ? 0.9 : 1.35) : 1.15

  function play(anim: NpcAnim, fade = 0.2): void {
    if (anim === 'nod' && !actions.has('nod')) {
      nodTimer = 1.4
      if (actions.has('talk')) anim = 'talk'
      else anim = 'idle'
    }
    if (anim === 'point' && !actions.has('point')) {
      nodTimer = 0
      anim = 'talk'
    }
    if (anim === 'trot' && !actions.has('trot')) {
      anim = actions.has('walk') ? 'walk' : 'run'
    }
    if (anim === 'surprised' && !actions.has('surprised')) {
      anim = actions.has('wave') ? 'wave' : actions.has('talk') ? 'talk' : 'idle'
      reactTimer = 1.2
    }
    if (anim === 'laugh' && !actions.has('laugh')) {
      anim = actions.has('talk') ? 'talk' : 'idle'
      reactTimer = 1.4
    }
    if (anim === 'sad' && !actions.has('sad')) {
      anim = actions.has('sit') ? 'sit' : actions.has('idle') ? 'idle' : 'talk'
      reactTimer = 1.6
    }
    const next = actions.get(anim)
    if (!next) return
    if (currentAction === anim) return
    const prev = currentAction ? actions.get(currentAction) : null
    next.enabled = true
    next.setEffectiveWeight(1)
    if (prev && prev !== next) {
      next.reset().play()
      prev.crossFadeTo(next, fade, false)
    } else {
      next.reset().fadeIn(fade).play()
    }
    currentAction = anim
  }

  if (hasClips) play('idle', 0)

  function react(kind: 'surprised' | 'laugh' | 'sad'): void {
    play(kind)
  }

  function setBehavior(b: NpcBehavior): void {
    behavior = b
    patrolIndex = 0
    patrolWait = 0
  }

  function setTalkPartner(pos: THREE.Vector3 | null): void {
    talkPartner = pos
  }

  function faceToward(x: number, z: number, dt: number, turnSpeed = 6): void {
    const dx = x - root.position.x
    const dz = z - root.position.z
    if (Math.hypot(dx, dz) < 0.05) return
    const desired = Math.atan2(dx, dz)
    let d = desired - facingYaw
    while (d > Math.PI) d -= Math.PI * 2
    while (d < -Math.PI) d += Math.PI * 2
    facingYaw += d * Math.min(1, turnSpeed * dt)
    root.rotation.y = facingYaw
  }

  function stepAside(hero: THREE.Vector3, dt: number): void {
    const dx = root.position.x - hero.x
    const dz = root.position.z - hero.z
    const dist = Math.hypot(dx, dz)
    if (dist > 1.05 || dist < 0.001) return
    // Soft push away so the hero never gets stuck on an NPC
    const push = (1.15 - dist) * 2.2 * dt
    root.position.x += (dx / dist) * push
    root.position.z += (dz / dist) * push
  }

  function update(
    dt: number,
    opts: {
      heroPos: THREE.Vector3
      camPos: THREE.Vector3
      talking?: boolean
      follow?: boolean
      animateBudget: { used: number; max: number }
    },
  ): void {
    const distCam = opts.camPos.distanceTo(root.position)
    const distHero = opts.heroPos.distanceTo(root.position)

    // Billu is a heavy mesh — freeze & hide when far from camera
    if (isKitten) {
      const far = distCam > 14
      if (far && !frozen) {
        frozen = true
        root.visible = false
        mixer?.timeScale && (mixer.timeScale = 0)
      } else if (!far && frozen) {
        frozen = false
        root.visible = true
        if (mixer) mixer.timeScale = 1
      }
      if (frozen) return
    }

    const shouldAnimate =
      distCam < 18 && opts.animateBudget.used < opts.animateBudget.max

    stepAside(opts.heroPos, dt)
    waveCooldown = Math.max(0, waveCooldown - dt)
    soundCooldown = Math.max(0, soundCooldown - dt)

    // Soft animal vocalizations when near the hero
    if (animal && distHero < 4.5 && soundCooldown <= 0) {
      if (isKitten) sound.playMeow(0.14)
      else if (isDog) sound.playBark(0.16)
      soundCooldown = 4 + Math.random() * 5
    }

    // Follow overrides patrol when requested
    const mode: NpcBehavior =
      opts.follow || behavior.kind === 'follow'
        ? { kind: 'follow' }
        : behavior

    if (opts.talking) {
      faceToward(opts.heroPos.x, opts.heroPos.z, dt, 8)
      if (shouldAnimate) play('talk')
    } else if (mode.kind === 'follow') {
      const dx = opts.heroPos.x - root.position.x
      const dz = opts.heroPos.z - root.position.z
      const d = Math.hypot(dx, dz)
      if (d > 1.6) {
        const sp = Math.min(moveSpeed * 1.35, d * 1.1)
        root.position.x += (dx / d) * sp * dt
        root.position.z += (dz / d) * sp * dt
        faceToward(opts.heroPos.x, opts.heroPos.z, dt)
        if (shouldAnimate) {
          if (animal && d > 2.2 && d < 4 && actions.has('trot')) play('trot')
          else play(d > 3.5 && actions.has('run') ? 'run' : 'walk')
        }
      } else {
        faceToward(opts.heroPos.x, opts.heroPos.z, dt)
        if (shouldAnimate) play(animal && actions.has('sit') ? 'sit' : 'idle')
      }
    } else if (mode.kind === 'patrol' && mode.points.length >= 2) {
      if (patrolWait > 0) {
        patrolWait -= dt
        if (shouldAnimate) play(animal && actions.has('sit') ? 'sit' : 'idle')
      } else {
        const pt = mode.points[patrolIndex % mode.points.length]
        const dx = pt.x - root.position.x
        const dz = pt.z - root.position.z
        const d = Math.hypot(dx, dz)
        const sp = mode.speed ?? moveSpeed
        if (d < 0.35) {
          patrolIndex++
          patrolWait = 1.2 + Math.random() * 1.5
          if (shouldAnimate) play(animal && actions.has('sit') ? 'sit' : 'idle')
        } else {
          root.position.x += (dx / d) * sp * dt
          root.position.z += (dz / d) * sp * dt
          root.position.y = pt.y
          faceToward(pt.x, pt.z, dt)
          if (shouldAnimate) {
            if (animal && sp > 1.2 && actions.has('trot')) play('trot')
            else play('walk')
          }
        }
      }
    } else if (walkToTarget) {
      const dx = walkToTarget.x - root.position.x
      const dz = walkToTarget.z - root.position.z
      const d = Math.hypot(dx, dz)
      const sp = moveSpeed * 1.1
      if (d < 0.3) {
        root.position.y = walkToTarget.y
        const done = walkToDone
        walkToTarget = null
        walkToDone = null
        setBehavior({ kind: 'idle' })
        if (shouldAnimate) play(animal && actions.has('sit') ? 'sit' : 'idle')
        done?.()
      } else {
        root.position.x += (dx / d) * sp * dt
        root.position.z += (dz / d) * sp * dt
        root.position.y = walkToTarget.y
        faceToward(walkToTarget.x, walkToTarget.z, dt)
        if (shouldAnimate) play('walk')
      }
    } else if (mode.kind === 'sit') {
      if (shouldAnimate) play(actions.has('sit') ? 'sit' : 'idle')
    } else if (nodTimer > 0) {
      nodTimer -= dt
      if (shouldAnimate) play(actions.has('nod') ? 'nod' : 'talk')
      if (nodTimer <= 0) play('idle')
    } else if (currentAction === 'point' && shouldAnimate) {
      const act = actions.get('point')
      if (act && act.time > 1.8) play('idle')
    } else if (mode.kind === 'talk_pair' && talkPartner) {
      faceToward(talkPartner.x, talkPartner.z, dt)
      if (shouldAnimate) play(actions.has('talk') ? 'talk' : 'idle')
    } else if (reactTimer > 0) {
      reactTimer -= dt
      faceToward(opts.heroPos.x, opts.heroPos.z, dt, 5)
      if (reactTimer <= 0 && shouldAnimate) play('idle')
    } else {
      // Idle variations + look at hero + occasional wave
      idleVariantT -= dt
      if (distHero < 3 && waveCooldown <= 0 && actions.has('wave') && !opts.talking) {
        if (shouldAnimate) play('wave')
        faceToward(opts.heroPos.x, opts.heroPos.z, dt, 8)
        waveCooldown = 5.5
      } else if (currentAction === 'wave') {
        faceToward(opts.heroPos.x, opts.heroPos.z, dt)
        const act = actions.get('wave')
        if (act && act.time > 1.6) play('idle')
      } else {
        if (idleVariantT <= 0 && shouldAnimate && !animal) {
          idleVariantT = 3.5 + Math.random() * 5
          const roll = Math.random()
          if (roll < 0.25 && actions.has('nod')) play('nod')
          else if (roll < 0.4 && actions.has('wave')) {
            play('wave')
            waveCooldown = 4
          } else play('idle')
        } else if (shouldAnimate) {
          play(animal && actions.has('sit') ? 'sit' : 'idle')
        }
        if (distHero < 5) faceToward(opts.heroPos.x, opts.heroPos.z, dt, 3)
      }
    }

    if (shouldAnimate && mixer) {
      opts.animateBudget.used++
      const act = currentAction ? actions.get(currentAction) : null
      if (act && (currentAction === 'walk' || currentAction === 'run' || currentAction === 'trot')) {
        act.setEffectiveTimeScale(currentAction === 'run' ? 1.25 : 1)
      } else if (act) {
        act.setEffectiveTimeScale(1)
      }
      mixer.update(dt)
      if (hips) hips.position.copy(hipsBind)
    } else if (!hasClips) {
      // Procedural breathing / head sway for static models (e.g. Professor Aslam)
      breathT += dt
      const breath = Math.sin(breathT * 1.6) * 0.012
      const headNod = Math.sin(breathT * 0.7) * 0.04
      visual.scale.y = 1 + breath
      visual.rotation.x = headNod * 0.15
      if (mode.kind === 'patrol' || mode.kind === 'follow') {
        bob += dt * 10
        visual.position.y = Math.abs(Math.sin(bob)) * 0.05
      } else {
        visual.position.y = THREE.MathUtils.lerp(visual.position.y, breath * 0.4, 0.15)
      }
    }

    if (npcBody) {
      const center = (root.userData.npcCenter as number) || 0.7
      npcBody.setNextKinematicTranslation({
        x: root.position.x,
        y: root.position.y + center,
        z: root.position.z,
      })
    }
  }

  function walkTo(spot: { x: number; y: number; z: number }, onArrive?: () => void): void {
    walkToTarget = { ...spot }
    walkToDone = onArrive ?? null
    patrolWait = 0
  }

  function stand(): void {
    if (behavior.kind === 'sit') setBehavior({ kind: 'idle' })
    play('idle', 0.2)
  }

  function dispose(): void {
    mixer?.stopAllAction()
    mixer = null
    actions.clear()
    if (npcBody && physics) {
      physics.removeRigidBody(npcBody)
      npcBody = null
    }
    root.parent?.remove(root)
    disposeObject(root)
  }

  return {
    id,
    root,
    update,
    setBehavior,
    setTalkPartner,
    play,
    walkTo,
    stand,
    react,
    dispose,
  }
}

export function normalizeAnimName(name: string): NpcAnim | string {
  const n = name.trim().toLowerCase().replace(/[_\s]+/g, ' ')
  if (n.includes('meow') || n.includes('bark')) return 'talk'
  if (n.includes('trot')) return 'trot'
  if (n.includes('sneak')) return 'walk'
  if (n.includes('lookaround') || n.includes('look around') || n.includes('sadidle') || n.includes('sad idle')) {
    return 'idle'
  }
  if (n.includes('catwalk') || (n.includes('walking') && !n.includes('arguing'))) return 'walk'
  if (n.includes('arguing') || n.includes('standing arguing')) return 'talk'
  if (n.includes('waving') || n.includes('wave') || n.includes('greet') || n.includes('hello')) return 'wave'
  if (n.includes('breathing') || (n.includes('idle') && !n.includes('sad'))) return 'idle'
  if (n.includes('idle') || (n.includes('stand') && !n.includes('arguing'))) return 'idle'
  if (n.includes('run') || n.includes('sprint') || n.includes('running')) return 'run'
  if (n.includes('walk') || n.includes('loco')) return 'walk'
  if (n.includes('talk') || n.includes('speak') || n.includes('chat') || n.includes('clap')) return 'talk'
  if (n.includes('sit') || n.includes('kneel')) return 'sit'
  if (n.includes('nod')) return 'nod'
  if (n.includes('point')) return 'point'
  if (n.includes('surpris') || n.includes('shock') || n.includes('gasp')) return 'surprised'
  if (n.includes('laugh') || n.includes('giggle') || n.includes('happy')) return 'laugh'
  if (n.includes('sad') || n.includes('cry') || n.includes('upset')) return 'sad'
  if (n.includes('carry') || n.includes('picking')) return 'idle'
  if (n.includes('jump')) return 'run'
  return n
}

function stripRootMotion(clip: THREE.AnimationClip): THREE.AnimationClip {
  const clone = clip.clone()
  for (const track of clone.tracks) {
    if (!/\.position$/i.test(track.name)) continue
    if (!/(hips|^root|armature)/i.test(track.name)) continue
    const values = track.values as Float32Array | number[]
    if (values.length < 3) continue
    const x0 = values[0]
    const y0 = values[1]
    const z0 = values[2]
    for (let i = 0; i < values.length; i += 3) {
      values[i] = x0
      values[i + 1] = y0
      values[i + 2] = z0
    }
  }
  return clone
}

function findHips(root: THREE.Object3D): THREE.Object3D | null {
  let found: THREE.Object3D | null = null
  root.traverse((obj) => {
    if (found) return
    if (/hips/i.test(obj.name)) found = obj
  })
  return found
}

/** Billboard name label for stand-in cast members. */
function makeNameSprite(name: string): THREE.Sprite {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 64
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, 256, 64)
  ctx.fillStyle = 'rgba(20,24,18,0.72)'
  ctx.beginPath()
  ctx.roundRect(8, 12, 240, 40, 12)
  ctx.fill()
  ctx.fillStyle = '#fff8e7'
  ctx.font = '600 22px Georgia, serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(name, 128, 34)
  const tex = new THREE.CanvasTexture(canvas)
  tex.needsUpdate = true
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
  })
  const sprite = new THREE.Sprite(mat)
  sprite.scale.set(1.1, 0.28, 1)
  sprite.name = `name-label-${name}`
  return sprite
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose()
      const m = obj.material
      if (Array.isArray(m)) m.forEach((x) => x.dispose())
      else m.dispose()
    }
  })
}

export function isChildCharacter(id: string): boolean {
  return CHILD_IDS.test(id)
}

export { colorForCharacter, MODEL_URLS, HEIGHT_BY_ID }

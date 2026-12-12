import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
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
  | 'cry'
  | 'worried'
  | 'happy'
  | 'angry'
  | 'thinking'

/** Named story emotions the story player can call via playEmotion / play / react. */
export type StoryEmotion = 'cry' | 'worried' | 'happy' | 'angry' | 'thinking'

export const STORY_EMOTIONS: StoryEmotion[] = [
  'cry',
  'worried',
  'happy',
  'angry',
  'thinking',
]

export type AmbientActivity =
  | 'shop'
  | 'read'
  | 'kitchen'
  | 'play_ball'
  | 'sweep'
  | 'bench_talk'

export type NpcBehavior =
  | { kind: 'idle' }
  | { kind: 'patrol'; points: Array<{ x: number; y: number; z: number }>; speed?: number }
  | { kind: 'sit' }
  | { kind: 'talk_pair' }
  | { kind: 'follow' }
  | {
      kind: 'activity'
      activity: AmbientActivity
      points?: Array<{ x: number; y: number; z: number }>
      speed?: number
    }

/** @deprecated Use resolveCharacterModelUrl from characterModels. */
const MODEL_URLS: Record<string, string> = {
  bilal: '/models/bilal.glb',
  yusuf: '/models/yusuf.glb',
  mariyam: '/models/mariyam_shape.glb',
  aunty_amina: '/models/aunty_amina.glb',
  'aunty amina': '/models/aunty_amina.glb',
  teacher_amina: '/models/aunty_amina.glb',
  'teacher amina': '/models/aunty_amina.glb',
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

type LoadedGltf = Awaited<ReturnType<typeof loadGltf>>
const gltfCache = new Map<string, Promise<LoadedGltf>>()

function loadCachedGltf(url: string): Promise<LoadedGltf> {
  let hit = gltfCache.get(url)
  if (!hit) {
    hit = loadGltf(url).catch((err) => {
      gltfCache.delete(url)
      throw err
    })
    gltfCache.set(url, hit)
  }
  return hit
}

/** Warm cast GLBs so the first shot does not hitch. Safe to call more than once. */
export async function preloadNpcModels(ids: string[]): Promise<void> {
  const urls = new Set<string>()
  for (const id of ids) {
    const url = resolveCharacterModelUrl(id)
    if (url) urls.add(url)
  }
  await Promise.all(
    [...urls].map(async (url) => {
      try {
        await loadCachedGltf(url)
      } catch {
        /* A missing model is skipped when the cast is spawned. */
      }
    }),
  )
}

const CHILD_IDS = /bilal|yusuf|mariyam|hamza|hiba|zara|shamma|ali|friend|classmate|brother|sister/i
const ANIMAL_IDS = /billu|doggi|dogi|hen|calf|cow|chicken|kitten|cat|dog\b/i
const KITTEEN_IDS = /billu|kitten|cat\b/i
const DOG_IDS = /doggi|dogi|\bdog\b/i
const COW_IDS = /cow|calf/i
const HEN_IDS = /hen|chicken/i

/** Per-character height overrides (metres). */
const HEIGHT_BY_ID: Record<string, number> = {
  uncle_saeed: 1.75,
  'uncle saeed': 1.75,
  aunty_amina: 1.7,
  'aunty amina': 1.7,
  teacher_amina: 1.7,
  'teacher amina': 1.7,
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
  /** Hide ambient copy while a story cast member with the same id is active. */
  setHidden(hidden: boolean): void
  play(anim: NpcAnim, fade?: number): void
  /** Story emotions by name: cry | worried | happy | angry | thinking. `hold` keeps the pose for a whole line. */
  playEmotion(emotion: StoryEmotion, fade?: number, hold?: boolean): void
  /** Face a ground point immediately (cutscene blocking). */
  faceSpot(x: number, z: number): void
  /**
   * Hold story performance: no greetings, no idle fidgets.
   * Walks and the current emotion stay until this is turned off.
   */
  setPerforming(on: boolean): void
  walkTo(
    spot: { x: number; y: number; z: number },
    onArrive?: () => void,
    maxSeconds?: number,
  ): void
  stand(): void
  react(kind: 'surprised' | 'laugh' | 'sad' | StoryEmotion): void
  dispose(): void
}

interface BoneRef {
  bone: THREE.Object3D
  bind: THREE.Euler
}

interface RigBones {
  head: BoneRef | null
  neck: BoneRef | null
  spine: BoneRef | null
  leftShoulder: BoneRef | null
  rightShoulder: BoneRef | null
  leftArm: BoneRef | null
  rightArm: BoneRef | null
  leftForeArm: BoneRef | null
  rightForeArm: BoneRef | null
  leftHand: BoneRef | null
  rightHand: BoneRef | null
}

/**
 * Animated story / background character with a real GLB.
 * Returns null when no model exists or the GLB has no animation clips (avoids T-pose).
 */
export async function createNpcActor(
  id: string,
  spawn: { x: number; y: number; z: number },
  opts?: { child?: boolean; modelUrl?: string; physics?: RAPIER.World; height?: number },
): Promise<NpcActor | null> {
  const key = String(id ?? '').trim().toLowerCase()
  if (/professor.?aslam|^aslam$/.test(key)) {
    console.warn(`[npcActor] skip "${id}" — character removed`)
    return null
  }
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

  let gltf: LoadedGltf
  try {
    gltf = await loadCachedGltf(url)
  } catch (err) {
    console.warn(`[npcActor] skip "${id}" — failed to load ${url}`, err)
    return null
  }

  // Never show a T-pose: models without clips are not spawned
  if (!gltf.animations || gltf.animations.length === 0) {
    console.warn(`[npcActor] skip "${id}" — no animations (would T-pose)`)
    return null
  }

  const root = new THREE.Group()
  root.name = `npc-${id}`
  root.userData.characterId = id
  root.userData.modelUrl = url
  root.position.set(spawn.x, spawn.y, spawn.z)
  root.userData.storyHeight = targetHeight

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
  const model = cloneSkinned(gltf.scene) as THREE.Group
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
  root.add(model)
  if (resolveStandInKey(id)) {
    const label = makeNameSprite(id)
    label.position.y = labelHeight + 0.28
    root.add(label)
    root.userData.standInLabel = label
  }
  hips = findHips(model)
  if (hips) hipsBind.copy(hips.position)
  const rig = findRigBones(model)

  let frozen = false
  let hidden = false
  let soundCooldown = 2 + Math.random() * 3

  function applyVisibility(): void {
    root.visible = !hidden && !frozen
  }

  function setHidden(next: boolean): void {
    hidden = next
    applyVisibility()
  }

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

  let behavior: NpcBehavior = { kind: 'idle' }
  let patrolIndex = 0
  let patrolWait = 0
  let waveCooldown = 0
  let wavedOnce = false
  let nodTimer = 0
  let walkToTarget: { x: number; y: number; z: number } | null = null
  let walkToDone: (() => void) | null = null
  let walkMaxSeconds = 0
  let walkStartedAt = 0
  let performing = false
  let holdEmotion = false
  let talkPartner: THREE.Vector3 | null = null
  let facingYaw = 0
  let reactTimer = 0
  let idleVariantT = 2 + Math.random() * 4
  let activityPhase = 0
  let activityTimer = 1.5 + Math.random() * 2
  let procEmotion: StoryEmotion | null = null
  let procEmotionT = 0
  let procWaveT = 0
  let sobCooldown = 0
  let pendingActivity: { activity: AmbientActivity; phase: number; phaseT: number } | null =
    null
  const moveSpeed = animal ? (isKitten ? 0.9 : 1.35) : 1.15
  const homePos = { x: spawn.x, y: spawn.y, z: spawn.z }

  function playClip(anim: string, fade = 0.2, once = false): boolean {
    const next = actions.get(anim)
    if (!next) return false
    if (currentAction === anim && !once) return true
    const prev = currentAction ? actions.get(currentAction) : null
    next.enabled = true
    next.setEffectiveWeight(1)
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity)
    next.clampWhenFinished = once
    next.timeScale = anim === 'talk' ? 0.85 : 1
    if (prev && prev !== next) {
      next.reset().play()
      prev.crossFadeTo(next, fade, false)
    } else {
      next.reset().fadeIn(fade).play()
    }
    currentAction = anim
    return true
  }

  function play(anim: NpcAnim, fade = 0.2): void {
    if (isStoryEmotion(anim)) {
      playEmotion(anim, fade, performing)
      return
    }
    if (anim === 'nod' && !actions.has('nod')) {
      nodTimer = 1.4
      anim = actions.has('talk') ? 'talk' : 'idle'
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
      reactTimer = performing ? 999 : 1.4
      procEmotion = 'happy'
      procEmotionT = performing ? 1e6 : 0.7
      holdEmotion = performing || holdEmotion
    }
    if (anim === 'sad' && !actions.has('sad')) {
      anim = actions.has('sit') ? 'sit' : actions.has('idle') ? 'idle' : 'talk'
      reactTimer = performing ? 999 : 1.6
      procEmotion = 'cry'
      procEmotionT = performing ? 1e6 : 1.8
      holdEmotion = performing || holdEmotion
    }
    if (anim === 'wave' && !actions.has('wave')) {
      procWaveT = 0.9
      playClip('idle', fade)
      return
    }
    playClip(anim, fade)
  }

  function playEmotion(emotion: StoryEmotion, fade = 0.25, hold = false): void {
    holdEmotion = hold
    procEmotion = emotion
    procEmotionT = hold
      ? 1e6
      : emotion === 'happy'
        ? 0.7
        : emotion === 'cry'
          ? 2.4
          : emotion === 'worried'
            ? 2.2
            : 2.0
    sobCooldown = 0
    // Prefer a matching clip when present
    const clipName =
      emotion === 'cry'
        ? actions.has('cry')
          ? 'cry'
          : actions.has('sad')
            ? 'sad'
            : null
        : emotion === 'happy'
          ? actions.has('happy')
            ? 'happy'
            : actions.has('laugh')
              ? 'laugh'
              : actions.has('jump')
                ? 'jump'
                : null
          : actions.has(emotion)
            ? emotion
            : null
    if (clipName) {
      playClip(clipName, fade, emotion === 'happy')
    } else {
      playClip('idle', fade)
    }
    if (emotion === 'cry') playSoftSob()
  }

  function playSoftSob(): void {
    // Soft descending sob — procedural, no extra asset
    sound.playTone(320, 0.18, 0.08, 'sine', 180)
    window.setTimeout(() => sound.playTone(280, 0.22, 0.06, 'sine', 150), 160)
  }

  play('idle', 0)

  function react(kind: 'surprised' | 'laugh' | 'sad' | StoryEmotion): void {
    if (isStoryEmotion(kind)) playEmotion(kind)
    else play(kind)
  }

  function setBehavior(b: NpcBehavior): void {
    behavior = b
    patrolIndex = 0
    patrolWait = 0
    activityPhase = 0
    activityTimer = 0.8 + Math.random()
  }

  function setTalkPartner(pos: THREE.Vector3 | null): void {
    talkPartner = pos
  }

  function faceSpot(x: number, z: number): void {
    const dx = x - root.position.x
    const dz = z - root.position.z
    if (Math.hypot(dx, dz) < 0.02) return
    facingYaw = Math.atan2(dx, dz)
    root.rotation.y = facingYaw
  }

  function setPerforming(on: boolean): void {
    performing = on
    if (!on) {
      holdEmotion = false
      if (procEmotionT > 0.6) procEmotionT = 0.6
      walkMaxSeconds = 0
    }
  }

  function stepWalk(dt: number, shouldAnimate: boolean): void {
    if (!walkToTarget) return
    const dx = walkToTarget.x - root.position.x
    const dz = walkToTarget.z - root.position.z
    const d = Math.hypot(dx, dz)
    let sp = moveSpeed * 1.1
    if (walkMaxSeconds > 0) {
      const elapsed = (performance.now() - walkStartedAt) / 1000
      const remain = Math.max(0.05, walkMaxSeconds - elapsed)
      sp = Math.max(sp, d / remain)
    }
    const timedOut =
      walkMaxSeconds > 0 && (performance.now() - walkStartedAt) / 1000 >= walkMaxSeconds
    if (d < 0.28 || timedOut) {
      root.position.set(walkToTarget.x, walkToTarget.y, walkToTarget.z)
      const done = walkToDone
      walkToTarget = null
      walkToDone = null
      walkMaxSeconds = 0
      if (!performing) {
        setBehavior({ kind: 'idle' })
        if (shouldAnimate) play(animal && actions.has('sit') ? 'sit' : 'idle')
      } else if (talkPartner) {
        faceSpot(talkPartner.x, talkPartner.z)
      }
      done?.()
    } else {
      root.position.x += (dx / d) * sp * dt
      root.position.z += (dz / d) * sp * dt
      root.position.y = walkToTarget.y
      faceToward(walkToTarget.x, walkToTarget.z, dt, 8)
      if (shouldAnimate) play('walk')
    }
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
    const push = (1.15 - dist) * 2.2 * dt
    root.position.x += (dx / dist) * push
    root.position.z += (dz / dist) * push
  }

  function maybeGreetHero(hero: THREE.Vector3, dt: number, shouldAnimate: boolean): boolean {
    const distHero = root.position.distanceTo(hero)
    if (distHero >= 4.2) return false
    faceToward(hero.x, hero.z, dt, 7)
    if (!wavedOnce && waveCooldown <= 0 && !animal) {
      wavedOnce = true
      waveCooldown = 12
      if (shouldAnimate) play('wave')
      return true
    }
    return currentAction === 'wave'
  }

  function resetProcBones(): void {
    for (const ref of Object.values(rig)) {
      if (!ref) continue
      ref.bone.rotation.set(ref.bind.x, ref.bind.y, ref.bind.z)
    }
  }

  function applyProcEmotion(dt: number): void {
    if (!procEmotion) return
    if (!holdEmotion) {
      if (procEmotionT <= 0) {
        procEmotion = null
        resetProcBones()
        return
      }
      procEmotionT -= dt
    }
    const t = holdEmotion ? performance.now() * 0.001 : procEmotionT
    const e = procEmotion
    sobCooldown = Math.max(0, sobCooldown - dt)

    // Keep a base idle clip under procedural overlays
    if (e === 'cry') {
      // Sad pose: head down, shoulders shake
      if (rig.head) rig.head.bone.rotation.x = rig.head.bind.x + 0.35
      if (rig.neck) rig.neck.bone.rotation.x = rig.neck.bind.x + 0.12
      const shake = Math.sin(t * 14) * 0.12
      if (rig.leftShoulder) {
        rig.leftShoulder.bone.rotation.z = rig.leftShoulder.bind.z - 0.25 + shake
      }
      if (rig.rightShoulder) {
        rig.rightShoulder.bone.rotation.z = rig.rightShoulder.bind.z + 0.25 - shake
      }
      if (rig.spine) rig.spine.bone.rotation.x = rig.spine.bind.x + 0.08
      if (sobCooldown <= 0) {
        playSoftSob()
        sobCooldown = 0.85
      }
    } else if (e === 'worried') {
      // Looks around, hand to head
      const look = Math.sin(t * 2.2) * 0.55
      if (rig.head) {
        rig.head.bone.rotation.y = rig.head.bind.y + look
        rig.head.bone.rotation.x = rig.head.bind.x + 0.1
      }
      if (rig.rightArm) {
        rig.rightArm.bone.rotation.x = rig.rightArm.bind.x - 1.4
        rig.rightArm.bone.rotation.z = (rig.rightArm.bind.z || 0) - 0.5
      }
      if (rig.rightForeArm) {
        rig.rightForeArm.bone.rotation.x = rig.rightForeArm.bind.x - 0.9
      }
    } else if (e === 'happy') {
      if (holdEmotion) {
        root.position.y = homePos.y + Math.abs(Math.sin(t * 8)) * 0.05
        if (rig.leftArm) rig.leftArm.bone.rotation.z = (rig.leftArm.bind.z || 0) + 0.45
        if (rig.rightArm) rig.rightArm.bone.rotation.z = (rig.rightArm.bind.z || 0) - 0.45
      } else {
        const u = 1 - Math.max(0, t) / 0.7
        root.position.y = homePos.y + Math.sin(Math.min(1, u) * Math.PI) * 0.28
        if (rig.leftArm) rig.leftArm.bone.rotation.z = (rig.leftArm.bind.z || 0) + 0.6
        if (rig.rightArm) rig.rightArm.bone.rotation.z = (rig.rightArm.bind.z || 0) - 0.6
        if (t <= 0) root.position.y = homePos.y
      }
    } else if (e === 'angry') {
      // Arms crossed
      if (rig.spine) rig.spine.bone.rotation.x = rig.spine.bind.x - 0.06
      if (rig.leftArm) {
        rig.leftArm.bone.rotation.x = rig.leftArm.bind.x - 1.1
        rig.leftArm.bone.rotation.z = (rig.leftArm.bind.z || 0) + 0.85
        rig.leftArm.bone.rotation.y = (rig.leftArm.bind.y || 0) + 0.4
      }
      if (rig.rightArm) {
        rig.rightArm.bone.rotation.x = rig.rightArm.bind.x - 1.1
        rig.rightArm.bone.rotation.z = (rig.rightArm.bind.z || 0) - 0.85
        rig.rightArm.bone.rotation.y = (rig.rightArm.bind.y || 0) - 0.4
      }
      if (rig.leftForeArm) rig.leftForeArm.bone.rotation.x = -1.2
      if (rig.rightForeArm) rig.rightForeArm.bone.rotation.x = -1.2
      if (rig.head) rig.head.bone.rotation.x = rig.head.bind.x - 0.08
    } else if (e === 'thinking') {
      // Hand on chin
      if (rig.head) {
        rig.head.bone.rotation.x = rig.head.bind.x + 0.15
        rig.head.bone.rotation.y = rig.head.bind.y + 0.2
      }
      if (rig.rightArm) {
        rig.rightArm.bone.rotation.x = rig.rightArm.bind.x - 1.55
        rig.rightArm.bone.rotation.z = (rig.rightArm.bind.z || 0) - 0.35
        rig.rightArm.bone.rotation.y = (rig.rightArm.bind.y || 0) + 0.25
      }
      if (rig.rightForeArm) {
        rig.rightForeArm.bone.rotation.x = rig.rightForeArm.bind.x - 1.35
      }
      if (rig.rightHand) {
        rig.rightHand.bone.rotation.x = (rig.rightHand.bind.x || 0) - 0.3
      }
    }

    if (!holdEmotion && procEmotionT <= 0) {
      procEmotion = null
      resetProcBones()
      if (e === 'happy') root.position.y = homePos.y
    }
  }

  function applyProcWave(dt: number): void {
    if (procWaveT <= 0) return
    procWaveT -= dt
    const w = Math.sin((0.9 - procWaveT) * 10) * 0.55
    if (rig.rightArm) {
      rig.rightArm.bone.rotation.z = (rig.rightArm.bind.z || 0) - 1.4
      rig.rightArm.bone.rotation.x = (rig.rightArm.bind.x || 0) - 0.3 + w * 0.4
    }
    if (rig.rightForeArm) {
      rig.rightForeArm.bone.rotation.x = (rig.rightForeArm.bind.x || 0) - 0.4
    }
    if (procWaveT <= 0) resetProcBones()
  }

  function queueActivityPose(activity: AmbientActivity, phase: number, phaseT: number): void {
    if (animal) return
    pendingActivity = { activity, phase, phaseT }
  }

  function applyActivityPose(activity: AmbientActivity, phase: number, phaseT: number): void {
    if (animal) return
    if (activity === 'shop') {
      // Arrange shelf (reach) then serve (talk-ish)
      if (phase % 2 === 0) {
        if (rig.rightArm) {
          rig.rightArm.bone.rotation.x = -1.2 - Math.sin(phaseT * 3) * 0.25
          rig.rightArm.bone.rotation.z = -0.4
        }
        if (rig.leftArm) {
          rig.leftArm.bone.rotation.x = -0.8
        }
      } else {
        if (rig.rightArm) {
          rig.rightArm.bone.rotation.x = -0.6
          rig.rightArm.bone.rotation.z = -0.2 + Math.sin(phaseT * 5) * 0.15
        }
        if (rig.head) rig.head.bone.rotation.y = Math.sin(phaseT * 1.5) * 0.2
      }
    } else if (activity === 'read') {
      if (rig.head) {
        rig.head.bone.rotation.x = 0.35
        rig.head.bone.rotation.y = Math.sin(phaseT * 0.4) * 0.08
      }
      if (rig.leftArm) {
        rig.leftArm.bone.rotation.x = -1.0
        rig.leftArm.bone.rotation.z = 0.35
      }
      if (rig.rightArm) {
        rig.rightArm.bone.rotation.x = -1.05
        rig.rightArm.bone.rotation.z = -0.3
      }
      if (rig.spine) rig.spine.bone.rotation.x = 0.12
    } else if (activity === 'kitchen') {
      const stir = Math.sin(phaseT * 4) * 0.35
      if (rig.rightArm) {
        rig.rightArm.bone.rotation.x = -1.0 + stir
        rig.rightArm.bone.rotation.z = -0.35
      }
      if (rig.leftArm) {
        rig.leftArm.bone.rotation.x = -0.7
      }
      if (rig.head) rig.head.bone.rotation.x = 0.18
    } else if (activity === 'sweep') {
      const sweep = Math.sin(phaseT * 2.8) * 0.7
      if (rig.rightArm) {
        rig.rightArm.bone.rotation.x = -0.9
        rig.rightArm.bone.rotation.y = sweep
        rig.rightArm.bone.rotation.z = -0.5
      }
      if (rig.spine) rig.spine.bone.rotation.y = sweep * 0.25
      if (rig.head) rig.head.bone.rotation.x = 0.2
    } else if (activity === 'play_ball') {
      // reach / kick hint while pausing
      if (rig.rightArm) {
        rig.rightArm.bone.rotation.x = -1.3 + Math.sin(phaseT * 6) * 0.2
      }
      if (rig.leftArm) {
        rig.leftArm.bone.rotation.x = -0.5
      }
    } else if (activity === 'bench_talk') {
      if (rig.head) {
        rig.head.bone.rotation.y = Math.sin(phaseT * 1.2) * 0.25
        rig.head.bone.rotation.x = 0.05
      }
      if (rig.rightArm) {
        rig.rightArm.bone.rotation.x = -0.4 + Math.sin(phaseT * 3) * 0.2
        rig.rightArm.bone.rotation.z = -0.25
      }
    }
  }

  function updateActivity(
    dt: number,
    shouldAnimate: boolean,
    heroBusy: boolean,
  ): void {
    if (behavior.kind !== 'activity') return
    const act = behavior.activity
    const points = behavior.points ?? []
    const sp = behavior.speed ?? moveSpeed

    activityTimer -= dt
    if (activityTimer <= 0) {
      activityPhase++
      activityTimer =
        act === 'play_ball'
          ? 1.2 + Math.random() * 1.4
          : act === 'shop'
            ? 2.2 + Math.random() * 2
            : act === 'sweep'
              ? 1.8 + Math.random() * 1.5
              : 2.5 + Math.random() * 2.5
    }

    if (heroBusy) return

    if (act === 'play_ball' && points.length >= 2) {
      const pt = points[patrolIndex % points.length]
      const dx = pt.x - root.position.x
      const dz = pt.z - root.position.z
      const d = Math.hypot(dx, dz)
      if (d < 0.4) {
        patrolIndex++
        if (shouldAnimate) play(actions.has('talk') ? 'talk' : 'idle')
        queueActivityPose(act, activityPhase, activityTimer)
      } else {
        root.position.x += (dx / d) * sp * 1.15 * dt
        root.position.z += (dz / d) * sp * 1.15 * dt
        root.position.y = pt.y
        faceToward(pt.x, pt.z, dt)
        if (shouldAnimate) play('run')
      }
      return
    }

    if (act === 'sweep' && points.length >= 2) {
      const pt = points[patrolIndex % points.length]
      const dx = pt.x - root.position.x
      const dz = pt.z - root.position.z
      const d = Math.hypot(dx, dz)
      if (d < 0.35) {
        patrolIndex++
        patrolWait = 1.5
      }
      if (patrolWait > 0) {
        patrolWait -= dt
        if (shouldAnimate) play('idle')
        queueActivityPose(act, activityPhase, activityTimer)
      } else if (d >= 0.35) {
        root.position.x += (dx / d) * sp * 0.7 * dt
        root.position.z += (dz / d) * sp * 0.7 * dt
        root.position.y = pt.y
        faceToward(pt.x, pt.z, dt)
        if (shouldAnimate) play('walk')
        queueActivityPose(act, activityPhase, activityTimer)
      }
      return
    }

    if (act === 'shop' && points.length >= 2) {
      // Alternate between shelf spot and counter
      const target = points[activityPhase % points.length]
      const dx = target.x - root.position.x
      const dz = target.z - root.position.z
      const d = Math.hypot(dx, dz)
      if (d > 0.35) {
        root.position.x += (dx / d) * sp * 0.85 * dt
        root.position.z += (dz / d) * sp * 0.85 * dt
        root.position.y = target.y
        faceToward(target.x, target.z, dt)
        if (shouldAnimate) play('walk')
      } else {
        if (shouldAnimate) {
          play(activityPhase % 2 === 1 && actions.has('talk') ? 'talk' : 'idle')
        }
        queueActivityPose(act, activityPhase, activityTimer)
      }
      return
    }

    // Stationary loops: read, kitchen, bench_talk
    if (act === 'read' || act === 'kitchen' || act === 'bench_talk') {
      if (shouldAnimate) {
        if (act === 'bench_talk') play(actions.has('talk') ? 'talk' : 'idle')
        else if (act === 'read') play(actions.has('sit') ? 'sit' : 'idle')
        else play('idle')
      }
      queueActivityPose(act, activityPhase, activityTimer)
      if (act === 'bench_talk' && talkPartner) {
        faceToward(talkPartner.x, talkPartner.z, dt, 3)
      }
    }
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

    if (isKitten) {
      const far = distCam > 14
      if (far && !frozen) {
        frozen = true
        applyVisibility()
        if (mixer) mixer.timeScale = 0
      } else if (!far && frozen) {
        frozen = false
        applyVisibility()
        if (mixer) mixer.timeScale = 1
      }
      if (frozen) return
    }

    if (hidden) return

    const shouldAnimate = distCam < 18 && opts.animateBudget.used < opts.animateBudget.max

    if (!performing) stepAside(opts.heroPos, dt)
    waveCooldown = Math.max(0, waveCooldown - dt)
    soundCooldown = Math.max(0, soundCooldown - dt)

    if (animal && distHero < 4.5 && soundCooldown <= 0) {
      if (isKitten) sound.playMeow(0.14)
      else if (isDog) sound.playBark(0.16)
      soundCooldown = 4 + Math.random() * 5
    }

    const mode: NpcBehavior =
      opts.follow || behavior.kind === 'follow' ? { kind: 'follow' } : behavior

    const greeting =
      !performing && !opts.talking && maybeGreetHero(opts.heroPos, dt, shouldAnimate)

    if (performing) {
      if (walkToTarget) stepWalk(dt, true)
      else if (talkPartner) faceToward(talkPartner.x, talkPartner.z, dt, 8)
    } else if (opts.talking) {
      faceToward(opts.heroPos.x, opts.heroPos.z, dt, 8)
      if (shouldAnimate) play('talk')
    } else if (greeting) {
      // wave handled inside maybeGreetHero
      if (currentAction === 'wave') {
        const act = actions.get('wave')
        if (act && act.time > 1.6) play('idle')
      }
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
    } else if (mode.kind === 'activity') {
      updateActivity(dt, shouldAnimate, false)
      if (distHero < 5) faceToward(opts.heroPos.x, opts.heroPos.z, dt, 2.5)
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
      if (distHero < 5) faceToward(opts.heroPos.x, opts.heroPos.z, dt, 2)
    } else if (walkToTarget) {
      stepWalk(dt, shouldAnimate)
    } else if (mode.kind === 'sit') {
      if (shouldAnimate) play(actions.has('sit') ? 'sit' : 'idle')
      if (distHero < 5) faceToward(opts.heroPos.x, opts.heroPos.z, dt, 3)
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
      queueActivityPose('bench_talk', 0, performance.now() * 0.001)
    } else if (reactTimer > 0) {
      reactTimer -= dt
      faceToward(opts.heroPos.x, opts.heroPos.z, dt, 5)
      if (reactTimer <= 0 && shouldAnimate && !procEmotion) play('idle')
    } else {
      idleVariantT -= dt
      if (shouldAnimate) {
        if (idleVariantT <= 0 && !animal) {
          idleVariantT = 3.5 + Math.random() * 5
          const roll = Math.random()
          if (roll < 0.25 && actions.has('nod')) play('nod')
          else play('idle')
        } else {
          play(animal && actions.has('sit') ? 'sit' : 'idle')
        }
      }
      if (distHero < 5) faceToward(opts.heroPos.x, opts.heroPos.z, dt, 3)
    }

    if ((performing || shouldAnimate) && mixer) {
      opts.animateBudget.used++
      const act = currentAction ? actions.get(currentAction) : null
      if (act && (currentAction === 'walk' || currentAction === 'run' || currentAction === 'trot')) {
        act.setEffectiveTimeScale(currentAction === 'run' ? 1.25 : 1)
      } else if (act) {
        act.setEffectiveTimeScale(1)
      }
      mixer.update(dt)
      if (hips) hips.position.copy(hipsBind)
      // Procedural overlays after mixer so they stick this frame
      if (!animal) {
        if (pendingActivity && !procEmotion && procWaveT <= 0) {
          const p = pendingActivity
          pendingActivity = null
          applyActivityPose(p.activity, p.phase, p.phaseT)
        }
        applyProcEmotion(dt)
        applyProcWave(dt)
      }
    } else if (!animal && (procEmotion || procWaveT > 0 || pendingActivity)) {
      if (pendingActivity && !procEmotion && procWaveT <= 0) {
        const p = pendingActivity
        pendingActivity = null
        applyActivityPose(p.activity, p.phase, p.phaseT)
      }
      applyProcEmotion(dt)
      applyProcWave(dt)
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

  function walkTo(
    spot: { x: number; y: number; z: number },
    onArrive?: () => void,
    maxSeconds?: number,
  ): void {
    walkToTarget = { ...spot }
    walkToDone = onArrive ?? null
    walkMaxSeconds = maxSeconds && maxSeconds > 0 ? maxSeconds : 0
    walkStartedAt = performance.now()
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
    setHidden,
    faceSpot,
    setPerforming,
    play,
    playEmotion,
    walkTo,
    stand,
    react,
    dispose,
  }
}

function isStoryEmotion(name: string): name is StoryEmotion {
  return (
    name === 'cry' ||
    name === 'worried' ||
    name === 'happy' ||
    name === 'angry' ||
    name === 'thinking'
  )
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
  if (n.includes('laugh') || n.includes('giggle')) return 'laugh'
  if (n === 'happy' || n.includes('cheer') || n.includes('joy')) return 'happy'
  if (n.includes('cry') || n.includes('weep') || n.includes('sob')) return 'cry'
  if (n.includes('worried') || n.includes('anxious') || n.includes('nervous')) return 'worried'
  if (n.includes('angry') || n.includes('mad') || n.includes('cross')) return 'angry'
  if (n.includes('think') || n.includes('ponder') || n.includes('chin')) return 'thinking'
  if (n.includes('sad') || n.includes('upset')) return 'sad'
  if (n.includes('carry') || n.includes('picking')) return 'idle'
  if (n.includes('jump')) return 'happy'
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

function boneRef(bone: THREE.Object3D | null): BoneRef | null {
  if (!bone) return null
  return {
    bone,
    bind: new THREE.Euler(bone.rotation.x, bone.rotation.y, bone.rotation.z),
  }
}

function findBoneByPatterns(root: THREE.Object3D, patterns: RegExp[]): THREE.Object3D | null {
  let found: THREE.Object3D | null = null
  root.traverse((obj) => {
    if (found) return
    const n = obj.name
    for (const p of patterns) {
      if (p.test(n)) {
        found = obj
        return
      }
    }
  })
  return found
}

function findRigBones(root: THREE.Object3D): RigBones {
  return {
    head: boneRef(findBoneByPatterns(root, [/head$/i, /mixamorig:?head$/i])),
    neck: boneRef(findBoneByPatterns(root, [/neck$/i, /mixamorig:?neck$/i])),
    spine: boneRef(
      findBoneByPatterns(root, [/spine2$/i, /spine1$/i, /spine$/i, /mixamorig:?spine/i]),
    ),
    leftShoulder: boneRef(
      findBoneByPatterns(root, [/leftshoulder/i, /mixamorig:?leftshoulder/i, /shoulder_l/i]),
    ),
    rightShoulder: boneRef(
      findBoneByPatterns(root, [/rightshoulder/i, /mixamorig:?rightshoulder/i, /shoulder_r/i]),
    ),
    leftArm: boneRef(
      findBoneByPatterns(root, [/leftarm$/i, /mixamorig:?leftarm$/i, /upperarm_l/i]),
    ),
    rightArm: boneRef(
      findBoneByPatterns(root, [/rightarm$/i, /mixamorig:?rightarm$/i, /upperarm_r/i]),
    ),
    leftForeArm: boneRef(
      findBoneByPatterns(root, [/leftforearm/i, /mixamorig:?leftforearm/i, /lowerarm_l/i]),
    ),
    rightForeArm: boneRef(
      findBoneByPatterns(root, [/rightforearm/i, /mixamorig:?rightforearm/i, /lowerarm_r/i]),
    ),
    leftHand: boneRef(findBoneByPatterns(root, [/lefthand$/i, /mixamorig:?lefthand$/i])),
    rightHand: boneRef(findBoneByPatterns(root, [/righthand$/i, /mixamorig:?righthand$/i])),
  }
}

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

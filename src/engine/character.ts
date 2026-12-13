import * as THREE from 'three'
import type { HeroId } from '../types/data'
import {
  characterHeights,
  type CharacterHeightClass,
  movementSettings,
} from '../game/movementSettings'
import { loadGltf } from '../world/gltfLoader'

const HERO_COLORS: Record<HeroId, { body: string; accent: string; hair: string }> = {
  yusuf: { body: '#4FC3F7', accent: '#0288D1', hair: '#5D4037' },
  mariyam: { body: '#F48FB1', accent: '#C2185B', hair: '#3E2723' },
}

/** GLB paths under /public/models — null keeps the placeholder. */
const HERO_MODELS: Record<HeroId, string | null> = {
  yusuf: '/models/yusuf.glb',
  mariyam: '/models/mariyam_shape.glb',
}

/** Heroes are children unless overridden. */
const HERO_HEIGHT_CLASS: Record<HeroId, CharacterHeightClass> = {
  yusuf: 'child',
  mariyam: 'child',
}

/** Named story emotions — call via playEmotion('cry' | 'worried' | 'happy' | 'angry' | 'thinking'). */
export type HeroStoryEmotion = 'cry' | 'worried' | 'happy' | 'angry' | 'thinking'

export const HERO_STORY_EMOTIONS: HeroStoryEmotion[] = [
  'cry',
  'worried',
  'happy',
  'angry',
  'thinking',
]

export class Character {
  root = new THREE.Group()
  mesh: THREE.Group
  heroId: HeroId
  heightClass: CharacterHeightClass
  targetHeight: number
  private bob = 0
  private mixer: THREE.AnimationMixer | null = null
  private actions = new Map<string, THREE.AnimationAction>()
  private currentAction: string | null = null
  private hips: THREE.Object3D | null = null
  private hipsBind = new THREE.Vector3()
  private actionMode: 'locomotion' | 'sit' | 'wave' | 'jump' | 'talk' | 'emotion' = 'locomotion'
  private oneShotTimer = 0
  private sitPoseBlend = 0
  private emotion: HeroStoryEmotion | null = null
  private emotionT = 0
  private rigBones: ReturnType<typeof collectHeroBones> | null = null
  private baseY = 0

  constructor(heroId: HeroId, heightClass?: CharacterHeightClass) {
    this.heroId = heroId
    this.heightClass = heightClass ?? HERO_HEIGHT_CLASS[heroId] ?? 'child'
    this.targetHeight = characterHeights[this.heightClass]
    this.mesh = buildPlaceholderHero(heroId, this.targetHeight)
    this.root.add(this.mesh)
  }

  /** Load the hero GLB (if any). Safe to call once after construction. */
  async loadModel(): Promise<void> {
    const url = HERO_MODELS[this.heroId]
    if (!url) return

    try {
      const gltf = await loadGltf(url)
      const model = gltf.scene

      model.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.SkinnedMesh) {
          obj.castShadow = false
          obj.receiveShadow = false
          obj.frustumCulled = false
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
          for (const mat of mats) {
            if (!mat || !('map' in mat)) continue
            const mapped = mat as THREE.MeshStandardMaterial
            if (mapped.map) {
              mapped.map.colorSpace = THREE.SRGBColorSpace
              mapped.map.needsUpdate = true
            }
            mapped.color.set(0xffffff)
            mapped.needsUpdate = true
          }
        }
        if (obj instanceof THREE.SkinnedMesh) {
          obj.skeleton?.bones.forEach((b) => {
            b.frustumCulled = false
          })
        }
      })

      // Measure real bounding-box height — never trust the file's authored scale
      fitCharacterHeight(model, this.targetHeight)

      this.root.remove(this.mesh)
      disposeObject(this.mesh)
      this.mesh = model
      this.root.add(this.mesh)

      this.hips = findHips(model)
      if (this.hips) {
        this.hipsBind.copy(this.hips.position)
      }
      this.rigBones = collectHeroBones(model)
      this.baseY = model.position.y

      if (gltf.animations.length > 0) {
        this.mixer = new THREE.AnimationMixer(model)
        for (const clip of gltf.animations) {
          // In-place clips: strip Mixamo hip root motion so physics owns movement
          const inPlace = stripRootMotion(clip)
          const action = this.mixer.clipAction(inPlace)
          action.enabled = true
          action.setEffectiveWeight(1)
          action.setLoop(THREE.LoopRepeat, Infinity)
          action.clampWhenFinished = false
          this.actions.set(normalizeAnimName(clip.name), action)
        }
        this.playAnim('idle', 0)
      }
    } catch (err) {
      console.warn(`Could not load hero model for ${this.heroId}; keeping placeholder.`, err)
    }
  }

  setHero(heroId: HeroId): void {
    this.heroId = heroId
    this.heightClass = HERO_HEIGHT_CLASS[heroId] ?? 'child'
    this.targetHeight = characterHeights[this.heightClass]
    this.stopMixer()
    this.root.remove(this.mesh)
    disposeObject(this.mesh)
    this.mesh = buildPlaceholderHero(heroId, this.targetHeight)
    this.root.add(this.mesh)
    this.hips = null
  }

  setPosition(x: number, y: number, z: number): void {
    this.root.position.set(x, y, z)
  }

  faceDirection(dx: number, dz: number): void {
    if (Math.abs(dx) + Math.abs(dz) < 0.001) return
    this.root.rotation.y = Math.atan2(dx, dz)
  }

  isSitting(): boolean {
    return this.actionMode === 'sit'
  }

  /**
   * Story emotions by name. Uses clip when present; otherwise procedural bone poses.
   * - cry: sad pose, shoulders shake, soft sob (tone)
   * - worried: looks around, hand to head
   * - happy: small jump
   * - angry: arms crossed
   * - thinking: hand on chin
   */
  playEmotion(emotion: HeroStoryEmotion): boolean {
    this.emotion = emotion
    this.emotionT =
      emotion === 'happy' ? 0.65 : emotion === 'cry' ? 2.4 : emotion === 'worried' ? 2.2 : 2.0
    this.actionMode = 'emotion'
    this.oneShotTimer = this.emotionT
    if (emotion === 'happy') {
      this.playAnim('idle', 0.15)
    } else if (emotion === 'cry' && this.actions.has('sad')) {
      this.playAnim('sad', 0.2)
    } else {
      this.playAnim('idle', 0.15)
    }
    return true
  }

  /**
   * Play a contextual action (sit, wave, jump, talk). Returns false if clip missing
   * and no fallback was applied.
   */
  playAction(
    action: 'sit' | 'wave' | 'jump' | 'talk' | 'idle' | HeroStoryEmotion,
    opts?: { once?: boolean },
  ): boolean {
    if (
      action === 'cry' ||
      action === 'worried' ||
      action === 'happy' ||
      action === 'angry' ||
      action === 'thinking'
    ) {
      return this.playEmotion(action)
    }
    if (action === 'idle') {
      this.actionMode = 'locomotion'
      this.oneShotTimer = 0
      this.sitPoseBlend = 0
      this.emotion = null
      this.emotionT = 0
      this.resetHeroBones()
      this.applySitPose(0)
      this.playAnim('idle', 0.2)
      return true
    }
    if (action === 'sit') {
      this.actionMode = 'sit'
      this.oneShotTimer = 0
      if (this.actions.has('sit')) {
        this.playAnim('sit', 0.25)
        return true
      }
      this.sitPoseBlend = 1
      this.applySitPose(1)
      return true
    }
    if (action === 'talk') {
      this.actionMode = 'talk'
      if (this.actions.has('talk')) {
        this.playAnim('talk', 0.2)
        return true
      }
      this.playAnim('idle', 0.15)
      return true
    }
    if (action === 'wave') {
      this.actionMode = 'wave'
      if (this.actions.has('wave')) {
        const act = this.playAnim('wave', 0.15, opts?.once ?? true)
        if (act) this.oneShotTimer = 1.4
        return !!act
      }
      this.oneShotTimer = 0.85
      this.wavePose()
      return true
    }
    if (action === 'jump') {
      this.actionMode = 'jump'
      if (this.actions.has('jump')) {
        const act = this.playAnim('jump', 0.08, true)
        if (act) this.oneShotTimer = 0.55
        return !!act
      }
      this.oneShotTimer = 0.45
      return true
    }
    return false
  }

  /**
   * @param speed horizontal speed in m/s
   * @param wantRun true only while the run key is held
   */
  update(
    dt: number,
    speed: number,
    wantRun = false,
    walkSpeed = movementSettings.walkSpeed,
    runSpeed = movementSettings.runSpeed,
  ): void {
    if (this.oneShotTimer > 0) {
      this.oneShotTimer -= dt
      if (
        this.oneShotTimer <= 0 &&
        this.actionMode !== 'sit' &&
        this.actionMode !== 'talk' &&
        this.actionMode !== 'emotion'
      ) {
        this.actionMode = 'locomotion'
        if (!this.mixer) {
          this.mesh.position.y = THREE.MathUtils.lerp(this.mesh.position.y, 0, 0.25)
          this.mesh.rotation.z = THREE.MathUtils.lerp(this.mesh.rotation.z, 0, 0.25)
        }
      }
    }

    if (this.actionMode === 'emotion' && this.emotion) {
      this.emotionT -= dt
      this.applyHeroEmotion(this.emotion, this.emotionT)
      if (this.emotionT <= 0) {
        this.emotion = null
        this.actionMode = 'locomotion'
        this.resetHeroBones()
        this.mesh.position.y = this.baseY
        this.playAnim('idle', 0.2)
      }
    }

    if (this.actionMode === 'sit' && !this.actions.has('sit')) {
      this.applySitPose(this.sitPoseBlend)
    }

    if (this.actionMode === 'jump' && !this.actions.has('jump') && this.oneShotTimer > 0) {
      const t = 1 - this.oneShotTimer / 0.45
      this.mesh.position.y = Math.sin(t * Math.PI) * 0.35
    }

    if (this.mixer) {
      if (speed > 0.12 && this.actionMode !== 'sit') {
        // Moving must be a walk, upright. A talk or happy pose while sliding looks wrong.
        this.actionMode = 'locomotion'
        this.emotion = null
        this.emotionT = 0
        this.oneShotTimer = 0
        this.mesh.rotation.x = 0
        this.mesh.rotation.z = 0
        this.mesh.position.y = this.baseY
      }
      let next: string
      if (this.actionMode === 'emotion') next = this.currentAction || 'idle'
      else if (this.actionMode === 'sit') next = this.actions.has('sit') ? 'sit' : 'idle'
      else if (this.actionMode === 'talk') next = this.actions.has('talk') ? 'talk' : 'idle'
      else if (this.actionMode === 'wave') next = this.actions.has('wave') ? 'wave' : 'idle'
      else if (this.actionMode === 'jump') next = this.actions.has('jump') ? 'jump' : 'idle'
      else if (speed < 0.08) next = 'idle'
      else if (wantRun && this.actions.has('run')) next = 'run'
      else if (this.actions.has('walk')) next = 'walk'
      else if (this.actions.has('run')) next = 'run'
      else next = 'idle'

      if (this.actionMode !== 'emotion') this.playAnim(next)

      const action = this.currentAction ? this.actions.get(this.currentAction) : null
      if (action) {
        if (next === 'walk') {
          // Match foot cadence to actual ground speed to avoid sliding
          action.setEffectiveTimeScale(THREE.MathUtils.clamp(speed / walkSpeed, 0.55, 1.45))
        } else if (next === 'run') {
          action.setEffectiveTimeScale(THREE.MathUtils.clamp(speed / runSpeed, 0.65, 1.35))
        } else {
          action.setEffectiveTimeScale(1)
        }
      }

      this.mixer.update(dt)

      // Hard lock root/hip translation every frame (ignore root motion)
      if (this.hips) {
        this.hips.position.copy(this.hipsBind)
      }
      // Re-apply emotion bones after mixer
      if (this.actionMode === 'emotion' && this.emotion) {
        this.applyHeroEmotion(this.emotion, this.emotionT)
      }
      return
    }

    // Placeholder bob when no GLB animations
    if (this.actionMode !== 'locomotion') {
      return
    }
    if (speed > 0.08) {
      this.bob += dt * (wantRun ? 14 : 10)
      this.mesh.position.y = Math.abs(Math.sin(this.bob)) * 0.08
      this.mesh.rotation.z = Math.sin(this.bob) * 0.06
    } else {
      this.mesh.position.y = THREE.MathUtils.lerp(this.mesh.position.y, 0, 0.2)
      this.mesh.rotation.z = THREE.MathUtils.lerp(this.mesh.rotation.z, 0, 0.2)
    }
  }

  private playAnim(name: string, fade = 0.2, once = false): THREE.AnimationAction | null {
    const next = this.actions.get(name)
    if (!next) return null
    if (this.currentAction === name && !once) return next

    const prev = this.currentAction ? this.actions.get(this.currentAction) : null
    next.enabled = true
    next.setEffectiveWeight(1)
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity)
    next.clampWhenFinished = once
    next.timeScale = name === 'talk' ? 0.85 : 1
    if (prev && prev !== next) {
      next.reset().play()
      prev.crossFadeTo(next, fade, false)
    } else {
      next.reset().fadeIn(fade).play()
    }
    this.currentAction = name
    return next
  }

  private applySitPose(blend: number): void {
    const t = THREE.MathUtils.clamp(blend, 0, 1)
    this.mesh.position.y = THREE.MathUtils.lerp(0, -0.28, t)
    this.mesh.rotation.x = THREE.MathUtils.lerp(0, 0.22, t)
  }

  private wavePose(): void {
    this.mesh.rotation.z = 0.35
    window.setTimeout(() => {
      this.mesh.rotation.z = THREE.MathUtils.lerp(this.mesh.rotation.z, 0, 0.3)
    }, 400)
  }

  private resetHeroBones(): void {
    const r = this.rigBones
    if (!r) return
    for (const ref of Object.values(r)) {
      if (!ref) continue
      ref.bone.rotation.set(ref.bind.x, ref.bind.y, ref.bind.z)
    }
  }

  private applyHeroEmotion(emotion: HeroStoryEmotion, tLeft: number): void {
    const r = this.rigBones
    if (!r) {
      // Placeholder mesh: simple transforms
      if (emotion === 'happy') {
        this.mesh.position.y = 0
      } else if (emotion === 'cry') {
        this.mesh.rotation.x = 0.15
        this.mesh.rotation.z = Math.sin(tLeft * 12) * 0.04
      } else if (emotion === 'angry') {
        this.mesh.rotation.x = -0.05
      } else if (emotion === 'worried') {
        this.mesh.rotation.y = Math.sin(tLeft * 2) * 0.2
      } else if (emotion === 'thinking') {
        this.mesh.rotation.y = 0.15
      }
      return
    }
    if (emotion === 'cry') {
      if (r.head) r.head.bone.rotation.x = r.head.bind.x + 0.35
      if (r.neck) r.neck.bone.rotation.x = r.neck.bind.x + 0.12
      const shake = Math.sin(tLeft * 14) * 0.12
      if (r.leftShoulder) r.leftShoulder.bone.rotation.z = r.leftShoulder.bind.z - 0.25 + shake
      if (r.rightShoulder) r.rightShoulder.bone.rotation.z = r.rightShoulder.bind.z + 0.25 - shake
    } else if (emotion === 'worried') {
      if (r.head) {
        r.head.bone.rotation.y = r.head.bind.y + Math.sin(tLeft * 2.2) * 0.55
        r.head.bone.rotation.x = r.head.bind.x + 0.1
      }
      if (r.rightArm) {
        r.rightArm.bone.rotation.x = r.rightArm.bind.x - 1.4
        r.rightArm.bone.rotation.z = (r.rightArm.bind.z || 0) - 0.5
      }
      if (r.rightForeArm) r.rightForeArm.bone.rotation.x = r.rightForeArm.bind.x - 0.9
    } else if (emotion === 'happy') {
      if (r.leftArm) r.leftArm.bone.rotation.z = (r.leftArm.bind.z || 0) + 0.35
      if (r.rightArm) r.rightArm.bone.rotation.z = (r.rightArm.bind.z || 0) - 0.35
    } else if (emotion === 'angry') {
      if (r.leftArm) {
        r.leftArm.bone.rotation.x = r.leftArm.bind.x - 1.1
        r.leftArm.bone.rotation.z = (r.leftArm.bind.z || 0) + 0.85
      }
      if (r.rightArm) {
        r.rightArm.bone.rotation.x = r.rightArm.bind.x - 1.1
        r.rightArm.bone.rotation.z = (r.rightArm.bind.z || 0) - 0.85
      }
      if (r.leftForeArm) r.leftForeArm.bone.rotation.x = -1.2
      if (r.rightForeArm) r.rightForeArm.bone.rotation.x = -1.2
    } else if (emotion === 'thinking') {
      if (r.head) {
        r.head.bone.rotation.x = r.head.bind.x + 0.15
        r.head.bone.rotation.y = r.head.bind.y + 0.2
      }
      if (r.rightArm) {
        r.rightArm.bone.rotation.x = r.rightArm.bind.x - 1.55
        r.rightArm.bone.rotation.z = (r.rightArm.bind.z || 0) - 0.35
      }
      if (r.rightForeArm) r.rightForeArm.bone.rotation.x = r.rightForeArm.bind.x - 1.35
    }
  }

  private stopMixer(): void {
    this.mixer?.stopAllAction()
    this.mixer = null
    this.actions.clear()
    this.currentAction = null
  }
}

type HeroBoneRef = { bone: THREE.Object3D; bind: THREE.Euler }

function findNamedBone(root: THREE.Object3D, patterns: RegExp[]): THREE.Object3D | null {
  let found: THREE.Object3D | null = null
  root.traverse((obj) => {
    if (found) return
    for (const p of patterns) {
      if (p.test(obj.name)) {
        found = obj
        return
      }
    }
  })
  return found
}

function heroBone(root: THREE.Object3D, patterns: RegExp[]): HeroBoneRef | null {
  const bone = findNamedBone(root, patterns)
  if (!bone) return null
  return { bone, bind: new THREE.Euler(bone.rotation.x, bone.rotation.y, bone.rotation.z) }
}

function collectHeroBones(root: THREE.Object3D) {
  return {
    head: heroBone(root, [/head$/i, /mixamorig:?head$/i]),
    neck: heroBone(root, [/neck$/i, /mixamorig:?neck$/i]),
    leftShoulder: heroBone(root, [/leftshoulder/i, /mixamorig:?leftshoulder/i]),
    rightShoulder: heroBone(root, [/rightshoulder/i, /mixamorig:?rightshoulder/i]),
    leftArm: heroBone(root, [/leftarm$/i, /mixamorig:?leftarm$/i]),
    rightArm: heroBone(root, [/rightarm$/i, /mixamorig:?rightarm$/i]),
    leftForeArm: heroBone(root, [/leftforearm/i, /mixamorig:?leftforearm/i]),
    rightForeArm: heroBone(root, [/rightforearm/i, /mixamorig:?rightforearm/i]),
  }
}

/** Scale a model so its world bounding-box height equals `targetHeight` metres. */
export function fitCharacterHeight(model: THREE.Object3D, targetHeight: number): number {
  model.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(model)
  const size = box.getSize(new THREE.Vector3())
  const height = Math.max(size.y, 0.001)
  // Guard against corrupt/quantized bounds (e.g. broken meshopt decode)
  if (height > 10 || height < 0.2) {
    console.warn(`[character] suspicious model height ${height.toFixed(3)}m — using fallback scale`)
    model.scale.setScalar(targetHeight / 1.8)
  } else {
    model.scale.multiplyScalar(targetHeight / height)
  }

  model.updateMatrixWorld(true)
  const fitted = new THREE.Box3().setFromObject(model)
  if (Number.isFinite(fitted.min.y)) model.position.y -= fitted.min.y
  return model.scale.x
}

function findHips(root: THREE.Object3D): THREE.Object3D | null {
  let found: THREE.Object3D | null = null
  root.traverse((obj) => {
    if (found) return
    if (/hips|^root$|armature/i.test(obj.name) && !/armature$/i.test(obj.name)) {
      if (/hips/i.test(obj.name)) found = obj
    }
  })
  if (found) return found
  root.traverse((obj) => {
    if (found) return
    if (/hips/i.test(obj.name)) found = obj
  })
  return found
}

/** Remove root-motion translation from Mixamo-style clips (in-place only). */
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

function normalizeAnimName(name: string): string {
  const n = name.trim().toLowerCase()
  if (n.includes('idle') || n.includes('stand')) return 'idle'
  if (n.includes('run') || n.includes('sprint')) return 'run'
  if (n.includes('walk') || n.includes('loco')) return 'walk'
  if (n.includes('talk') || n.includes('speak')) return 'talk'
  if (n.includes('wave') || n.includes('greet')) return 'wave'
  if (n.includes('sit')) return 'sit'
  if (n.includes('jump')) return 'jump'
  if (n.includes('cry') || n.includes('weep')) return 'cry'
  if (n.includes('worried') || n.includes('anxious')) return 'worried'
  if (n.includes('happy') || n.includes('cheer')) return 'happy'
  if (n.includes('angry') || n.includes('mad')) return 'angry'
  if (n.includes('think') || n.includes('ponder')) return 'thinking'
  if (n.includes('sad')) return 'sad'
  return n
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose()
      const m = obj.material
      if (Array.isArray(m)) m.forEach((x) => disposeMaterial(x))
      else disposeMaterial(m)
    }
  })
}

function disposeMaterial(m: THREE.Material): void {
  const std = m as THREE.MeshStandardMaterial
  std.map?.dispose()
  std.normalMap?.dispose()
  std.roughnessMap?.dispose()
  std.metalnessMap?.dispose()
  std.aoMap?.dispose()
  std.emissiveMap?.dispose()
  m.dispose()
}

function buildPlaceholderHero(heroId: HeroId, targetHeight: number): THREE.Group {
  const colors = HERO_COLORS[heroId]
  const g = new THREE.Group()
  // Placeholder is authored ~1.7 m tall (head top ≈ 1.83); scale to target
  const authoredHeight = 1.83
  const s = targetHeight / authoredHeight

  const bodyMat = new THREE.MeshStandardMaterial({
    color: colors.body,
    roughness: 0.45,
    metalness: 0.05,
  })
  const accentMat = new THREE.MeshStandardMaterial({
    color: colors.accent,
    roughness: 0.4,
  })
  const hairMat = new THREE.MeshStandardMaterial({ color: colors.hair, roughness: 0.7 })
  const skinMat = new THREE.MeshStandardMaterial({ color: '#FFCC80', roughness: 0.55 })

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 0.55, 6, 12), bodyMat)
  body.position.y = 0.85
  body.castShadow = false
  g.add(body)

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 16), skinMat)
  head.position.y = 1.55
  head.castShadow = false
  g.add(head)

  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.3, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
    hairMat,
  )
  hair.position.y = 1.62
  g.add(hair)

  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.06, 8, 16), accentMat)
  scarf.position.y = 1.28
  scarf.rotation.x = Math.PI / 2
  g.add(scarf)

  const eyeMat = new THREE.MeshStandardMaterial({ color: '#212121' })
  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), eyeMat)
  eyeL.position.set(-0.09, 1.58, 0.24)
  const eyeR = eyeL.clone()
  eyeR.position.x = 0.09
  g.add(eyeL, eyeR)

  const smile = new THREE.Mesh(
    new THREE.TorusGeometry(0.08, 0.015, 6, 12, Math.PI),
    new THREE.MeshStandardMaterial({ color: '#E57373' }),
  )
  smile.position.set(0, 1.48, 0.25)
  smile.rotation.x = Math.PI
  g.add(smile)

  g.scale.setScalar(s)
  return g
}

/** Standing hero for any leftover intro stage use */
export function createIntroHero(): THREE.Group {
  const hero = new Character('yusuf')
  hero.setPosition(0, 0, 0)
  return hero.root
}

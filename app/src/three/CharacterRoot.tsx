import { useFrame, useThree } from '@react-three/fiber'
import { Component, Suspense, useEffect, useMemo, useRef, type ReactNode } from 'react'
import * as THREE from 'three'
import { SkeletonUtils } from 'three-stdlib'
import { useActiveTier } from './quality'
import {
  AnimationController,
  type ClipResolve,
  type LogicalAction,
  type MoodName,
} from './AnimationController'
import { useCachedGltf } from './AssetCache'
import {
  characterIdFromUrl,
  classifyMeshPart,
  colorForPart,
  getCharacterPalette,
} from './characterPalettes'
import { hubCameraBusy } from './world/cameraBusy'

export type GroundMetrics = {
  scale: number
  /** Local y of the bounds bottom after correction. 0 means feet sit on CharacterRoot. */
  groundedY: number
  /** Metres the animated bounds were off the ground before the second shift. */
  footCorrection: number
  targetHeight: number
  rawHeight: number
}

export type CharacterHandle = {
  model: THREE.Object3D
  controller: AnimationController
  metrics: GroundMetrics
}

type Props = {
  url: string
  characterId?: string
  targetHeight?: number
  logical?: LogicalAction | null
  mood?: MoodName | null
  /** First name that exists in the GLB (or its aliases) is played. Wins over mood and logical. */
  requests?: string[]
  requestsKey?: string
  /** Bump after controller.addClips() so the current request plays again. */
  clipNonce?: number
  aliases?: Partial<Record<string, string[]>>
  castShadow?: boolean
  /** Hero, pets, or other interactives keep full animation rate. */
  priority?: boolean
  animFps?: number
  /** Keep authored GLB colors/textures — do not force palette recolors. */
  keepOriginalColors?: boolean
  /**
   * Skip animated foot correction (bind-pose ground only).
   * Needed on hero picker — Yusuf was getting shoved up and head-clipped.
   */
  lockGround?: boolean
  /** Live room outfit tint — clothes mesh color. */
  clothesColor?: string
  /** Cap/hat tint. `null` hides hat meshes; `undefined` leaves model alone. */
  hatColor?: string | null
  onReady?: (handle: CharacterHandle) => void
  onError?: (error: Error) => void
  onMetrics?: (metrics: GroundMetrics) => void
  onClip?: (resolve: ClipResolve) => void
}

type InnerProps = Omit<Props, 'onError'>

const materialCache = new Map<string, THREE.Material>()
const _worldBox = new THREE.Box3()
const _inverse = new THREE.Matrix4()
const _localBox = new THREE.Box3()
const _frustum = new THREE.Frustum()
const _projScreen = new THREE.Matrix4()

function cloneMaterialOnce(material: THREE.Material, bypassCache = false): THREE.Material {
  if (!bypassCache) {
    const hit = materialCache.get(material.uuid)
    if (hit) return hit
  }
  const mat = material.clone()
  if (!bypassCache) materialCache.set(material.uuid, mat)
  return mat
}

function materialHasTexture(standard: THREE.MeshStandardMaterial): boolean {
  return Boolean(standard.map || standard.lightMap || standard.aoMap || standard.emissiveMap || standard.normalMap)
}

function applyUntexturedMaterial(standard: THREE.MeshStandardMaterial, meshName: string, characterId?: string): void {
  const palette = getCharacterPalette(characterId)
  const part = classifyMeshPart(meshName, palette)
  const hex = colorForPart(palette, part)
  standard.color.set(hex)
  standard.roughness = part === 'hair' ? 0.78 : part === 'skin' ? 0.62 : 0.7
  standard.metalness = 0.02
  if (part === 'skin') {
    standard.emissive.set('#c47a4a')
    standard.emissiveIntensity = 0.1
  } else {
    standard.emissive.set('#000000')
    standard.emissiveIntensity = 0
  }
  standard.side = THREE.DoubleSide
}

const HAT_NAME = /cap|hat|topi|crown|turban|kufi|taqiyah/i
const CLOTHES_NAME = /shirt|top|kurta|dress|shalwar|pant|trouser|skirt|jacket|coat|cloth|outfit|torso|robe|thobe/i

function tintMaterial(material: THREE.Material | THREE.Material[], hex: string): void {
  const list = Array.isArray(material) ? material : [material]
  for (const mat of list) {
    if (!mat || !('color' in mat)) continue
    const standard = mat as THREE.MeshStandardMaterial
    standard.color.set(hex)
    standard.emissive.copy(standard.color)
    standard.emissiveIntensity = Math.max(0.05, standard.emissiveIntensity || 0)
    standard.needsUpdate = true
  }
}

/** Apply live room wear colors onto an already-prepared character graph. */
export function applyWearColors(
  root: THREE.Object3D,
  clothesColor?: string,
  hatColor?: string | null,
  characterId?: string,
): void {
  if (clothesColor === undefined && hatColor === undefined) return
  const palette = getCharacterPalette(characterId)
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const name = `${mesh.name || ''} ${obj.name || ''}`
    const part = classifyMeshPart(mesh.name || obj.name || '', palette)
    if (HAT_NAME.test(name)) {
      if (hatColor === null) {
        mesh.visible = false
        return
      }
      mesh.visible = true
      if (typeof hatColor === 'string') tintMaterial(mesh.material, hatColor)
      return
    }
    if (clothesColor && (part === 'clothes' || CLOTHES_NAME.test(name))) {
      tintMaterial(mesh.material, clothesColor)
    }
  })
}

function prepareModel(
  root: THREE.Object3D,
  castShadow: boolean,
  lowTier: boolean,
  disposed: THREE.BufferGeometry[],
  characterId?: string,
  url?: string,
  keepOriginalColors = false,
): void {
  const id = characterId ?? (url ? characterIdFromUrl(url) : undefined)
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (mesh.isMesh) {
      mesh.castShadow = castShadow
      mesh.receiveShadow = castShadow
      const skinned = (obj as THREE.SkinnedMesh).isSkinnedMesh
      mesh.frustumCulled = lowTier && !skinned
      if (!mesh.geometry.getAttribute('normal')) {
        const geo = mesh.geometry.clone()
        geo.computeVertexNormals()
        disposed.push(geo)
        mesh.geometry = geo
      }
      const source = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      const clonedMats = source.map((material) => {
        const mat = cloneMaterialOnce(material, keepOriginalColors) as THREE.MeshStandardMaterial
        if ('roughness' in mat) {
          const standard = mat as THREE.MeshStandardMaterial
          const hasMap = materialHasTexture(standard)
          const bare = !hasMap && standard.color.r > 0.97 && standard.color.g > 0.97 && standard.color.b > 0.97
          const beige =
            !hasMap &&
            Math.abs(standard.color.r - standard.color.g) < 0.06 &&
            standard.color.r > 0.72 &&
            standard.color.g > 0.68
          // Only recolor true placeholder whites/beiges — never blast every untextured mesh
          // (that was washing out authored GLB colors on the hero picker).
          if (!keepOriginalColors && (bare || beige)) {
            applyUntexturedMaterial(standard, mesh.name || obj.name || id || 'mesh', id)
          } else {
            standard.roughness = Math.min(0.92, Math.max(0.28, standard.roughness ?? 0.55))
            // High metalness without an env map turns textured characters charcoal-dark.
            standard.metalness = Math.min(0.08, standard.metalness ?? 0.04)
            if (standard.emissive && standard.map) {
              standard.emissiveIntensity = Math.max(standard.emissiveIntensity ?? 0, 0.08)
            }
            if (keepOriginalColors && !hasMap) {
              // Slight lift so flat vertex colors stay vivid under stage lights
              standard.emissive.copy(standard.color)
              standard.emissiveIntensity = Math.max(standard.emissiveIntensity ?? 0, 0.06)
            }
          }
        }
        return mat
      })
      mesh.material = Array.isArray(mesh.material) ? clonedMats : clonedMats[0]!
    }
    const skinned = obj as THREE.SkinnedMesh
    if (skinned.isSkinnedMesh) {
      skinned.frustumCulled = false
      skinned.skeleton?.bones.forEach((bone) => {
        bone.frustumCulled = false
      })
      skinned.skeleton?.update()
    }
  })
  root.updateMatrixWorld(true)
}

const _bonePos = new THREE.Vector3()

/**
 * Blender Mixamo exports (Yusuf / Bilal) wrap the rig in a cm→m armature:
 * uniform scale ~0.01–0.015 + 90° X (Hips cancel the tilt).
 * Shamma's FBX merge is already meters with scale 1 — returns 1.
 */
function getMixamoCmScale(model: THREE.Object3D): number {
  let cm = 1
  model.traverse((obj) => {
    if (obj === model) return
    const { x, y, z } = obj.scale
    if (x < 0.001 || x > 0.05) return
    if (Math.abs(x - y) > 1e-3 || Math.abs(y - z) > 1e-3) return
    if (cm === 1 || x < cm) cm = x
  })
  return cm
}

/**
 * Mark cm-armature roots so later passes know the export style.
 * Keeps scale/rotation (Hips already cancel the 90° X) — only tags.
 */
export function normalizeMixamoExport(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj === root) return
    const { x, y, z } = obj.scale
    if (x < 0.001 || x > 0.05) return
    if (Math.abs(x - y) > 1e-3 || Math.abs(y - z) > 1e-3) return
    obj.userData.mixamoCmArmature = true
    obj.userData.mixamoCmScale = x
  })
}

/**
 * Mixamo head→toe span in world space.
 * Accepts small spans when a cm armature is present (world height may be ~0.02 before fit).
 */
function mixamoBodySpan(
  model: THREE.Object3D,
  cmScale = 1,
): { height: number; footY: number; headY: number } | null {
  let headY = -Infinity
  let footY = Infinity
  let hasHead = false
  let hasFoot = false
  model.updateMatrixWorld(true)
  model.traverse((obj) => {
    const bone = obj as THREE.Bone
    if (!bone.isBone) return
    const n = bone.name.toLowerCase()
    bone.getWorldPosition(_bonePos)
    if (n.includes('headtop_end') || n.endsWith('head')) {
      headY = Math.max(headY, _bonePos.y)
      hasHead = true
    }
    if (n.includes('toe_end') || n.includes('toebase') || n.includes('foot')) {
      footY = Math.min(footY, _bonePos.y)
      hasFoot = true
    }
  })
  if (!hasHead || !hasFoot || !Number.isFinite(headY) || !Number.isFinite(footY)) return null
  const height = headY - footY
  const minOk = cmScale < 1 ? 0.01 : 0.3
  if (height < minOk || height > 20) return null
  return { height, footY, headY }
}

export function measureGround(model: THREE.Object3D, targetHeight: number): GroundMetrics & {
  offsetX: number
  offsetY: number
  offsetZ: number
} {
  model.position.set(0, 0, 0)
  model.rotation.set(0, 0, 0)
  model.scale.set(1, 1, 1)
  model.updateMatrixWorld(true)

  const cm = getMixamoCmScale(model)
  const box = new THREE.Box3().setFromObject(model)
  const size = new THREE.Vector3()
  box.getSize(size)
  const span = mixamoBodySpan(model, cm)

  // Unify Blender cm-armature (Yusuf/Bilal) with meter FBX merge (Shamma):
  // 1) Prefer a plausible world bone span (0.5–3 m).
  // 2) If bones collapsed under cm scale, use mesh AABB when it looks like meters.
  // 3) If mesh is true centimeters (>50), multiply by armature cm scale.
  let rawHeight = size.y
  if (span && span.height >= 0.5 && span.height <= 3) {
    rawHeight = span.height
  } else if (cm < 1) {
    if (size.y > 50) rawHeight = size.y * cm
    else if (size.y >= 0.5 && size.y <= 3) rawHeight = size.y
    else if (span && span.height > 0.01) rawHeight = span.height / cm
  } else if (span && span.height >= 0.3) {
    rawHeight = span.height
  }

  let scale = targetHeight / Math.max(rawHeight, 0.001)
  if (!Number.isFinite(scale) || rawHeight > 20 || rawHeight < 0.02) {
    scale = targetHeight / 1.6
  }
  const centerX = (box.min.x + box.max.x) / 2
  const centerZ = (box.min.z + box.max.z) / 2
  const minY = span ? span.footY : box.min.y
  return {
    scale,
    groundedY: 0,
    footCorrection: 0,
    targetHeight,
    rawHeight,
    offsetX: -centerX * scale,
    offsetY: -minY * scale,
    offsetZ: -centerZ * scale,
  }
}

function GroundedModel({
  url,
  characterId,
  targetHeight = 1.4,
  logical = null,
  mood = null,
  requests,
  requestsKey = '',
  clipNonce = 0,
  aliases,
  castShadow = true,
  priority = false,
  animFps,
  keepOriginalColors = false,
  lockGround = false,
  clothesColor,
  hatColor,
  onReady,
  onMetrics,
  onClip,
}: InnerProps) {
  const tier = useActiveTier()
  const lowTier = tier === 'low'
  const gltf = useCachedGltf(url)
  const camera = useThree((state) => state.camera)
  const rootRef = useRef<THREE.Group>(null)
  const offsetRef = useRef<THREE.Group>(null)
  const onReadyRef = useRef(onReady)
  const onMetricsRef = useRef(onMetrics)
  const onClipRef = useRef(onClip)
  const requestsRef = useRef(requests)
  const logicalRef = useRef(logical)
  const moodRef = useRef(mood)
  const controllerRef = useRef<AnimationController | null>(null)
  const frameRef = useRef(0)
  const correctionRef = useRef(0)
  const disposedGeometries = useRef<THREE.BufferGeometry[]>([])
  const animRemainder = useRef(0)
  const targetAnimFps = priority ? Math.max(animFps ?? 60, 30) : (animFps ?? (lowTier ? 0 : 60))
  const freezeAnim = !priority && targetAnimFps <= 0
  onReadyRef.current = onReady
  onMetricsRef.current = onMetrics
  onClipRef.current = onClip
  requestsRef.current = requests
  logicalRef.current = logical
  moodRef.current = mood

  const cloned = useMemo(() => {
    disposedGeometries.current = []
    const next = SkeletonUtils.clone(gltf.scene) as THREE.Group
    next.name = 'GLBModel'
    // Tag Blender cm-armature exports (Yusuf/Bilal) so measureGround matches Shamma.
    normalizeMixamoExport(next)
    prepareModel(next, castShadow, lowTier, disposedGeometries.current, characterId, url, keepOriginalColors)
    return next
  }, [gltf.scene, castShadow, lowTier, characterId, url, keepOriginalColors])

  useEffect(() => {
    applyWearColors(cloned, clothesColor, hatColor, characterId)
  }, [cloned, clothesColor, hatColor, characterId])

  useEffect(() => {
    return () => {
      for (const geo of disposedGeometries.current) geo.dispose()
      disposedGeometries.current = []
    }
  }, [cloned])

  const metrics = useMemo(() => measureGround(cloned, targetHeight), [cloned, targetHeight])
  const metricsRef = useRef(metrics)
  if (metricsRef.current !== metrics) {
    metricsRef.current = metrics
    frameRef.current = 0
    correctionRef.current = 0
  }
  const aliasKey = JSON.stringify(aliases ?? {})

  function playCurrent(): void {
    const controller = controllerRef.current
    if (!controller) return
    const list = requestsRef.current
    const moodNow = moodRef.current
    const logicalNow = logicalRef.current
    const resolve =
      list && list.length
        ? controller.playFirst(list, list[0] ?? 'Idle')
        : moodNow
          ? controller.playMood(moodNow)
          : logicalNow
            ? controller.playLogical(logicalNow)
            : controller.playLogical('Idle')
    onClipRef.current?.(resolve)
  }

  useEffect(() => {
    onMetricsRef.current?.(metricsRef.current)
  }, [metrics])

  useEffect(() => {
    const parsed = aliasKey ? (JSON.parse(aliasKey) as Record<string, string[]>) : undefined
    const controller = new AnimationController(cloned, gltf.animations, parsed)
    controllerRef.current = controller
    frameRef.current = 0
    onReadyRef.current?.({
      model: cloned,
      controller,
      metrics: metricsRef.current,
    })
    playCurrent()
    // Pose once, then freeze — avoids continuous skinning on laptop hub extras.
    if (freezeAnim) controller.update(0)
    return () => {
      controller.dispose()
      if (controllerRef.current === controller) controllerRef.current = null
    }
    // playCurrent reads refs. Metrics are reported by the metrics effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aliasKey, cloned, gltf.animations, freezeAnim])

  useEffect(() => {
    playCurrent()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logical, mood, requestsKey, clipNonce])

  useFrame((_, delta) => {
    let animate = true
    let step = delta
    // Hub zoom/orbit is already GPU-heavy — freeze background cast anims while the camera moves.
    if (!priority && hubCameraBusy.current) animate = false
    if (freezeAnim) animate = false
    else if (targetAnimFps < 60) {
      const minStep = 1 / Math.max(1, targetAnimFps)
      animRemainder.current += delta
      if (animRemainder.current < minStep) animate = false
      else {
        step = animRemainder.current
        animRemainder.current = 0
      }
    }

    if (animate && !priority && lowTier) {
      _projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      _frustum.setFromProjectionMatrix(_projScreen)
      _worldBox.setFromObject(cloned)
      if (!_frustum.intersectsBox(_worldBox)) animate = false
    }

    if (animate) controllerRef.current?.update(step)
    const root = rootRef.current
    const offset = offsetRef.current
    const measured = metricsRef.current
    if (!offset) return
    frameRef.current += 1
    if (!lockGround && frameRef.current >= 6 && frameRef.current <= 28 && root) {
      root.updateWorldMatrix(true, true)
      _worldBox.setFromObject(cloned)
      if (!_worldBox.isEmpty()) {
        _inverse.copy(root.matrixWorld).invert()
        _localBox.copy(_worldBox).applyMatrix4(_inverse)
        const deltaY = _localBox.min.y
        const raw = Number.isFinite(deltaY) ? deltaY : 0
        // Positive = feet above the ground (Yusuf's idle). Negative = a slight sink — keep that tiny.
        correctionRef.current = raw > 0 ? Math.min(0.7, raw) : Math.max(-0.05, raw)
      }
    }
    if (lockGround) correctionRef.current = 0
    offset.scale.setScalar(measured.scale)
    offset.position.set(measured.offsetX, measured.offsetY - correctionRef.current, measured.offsetZ)

    // Yusuf's idle clip holds his toes above the mesh box, so plant the foot bones themselves.
    if (!lockGround && characterId === 'yusuf' && frameRef.current >= 8 && frameRef.current <= 48 && root) {
      offset.updateWorldMatrix(true, true)
      const groundY = root.getWorldPosition(_bonePos).y
      let footY = Infinity
      cloned.traverse((obj) => {
        const bone = obj as THREE.Bone
        if (!bone.isBone) return
        const n = bone.name.toLowerCase()
        if (!n.includes('toe') && !n.includes('foot')) return
        bone.getWorldPosition(_bonePos)
        if (_bonePos.y < footY) footY = _bonePos.y
      })
      if (Number.isFinite(footY)) {
        const gap = footY - groundY
        if (gap > 0.004) correctionRef.current += gap
        offset.position.y = measured.offsetY - correctionRef.current
      }
    }
  }, -1)

  return (
    <group name="CharacterRoot" ref={rootRef}>
      <group name="ModelOffset" ref={offsetRef}>
        <primitive object={cloned} />
      </group>
    </group>
  )
}

type BoundaryProps = { children: ReactNode; onError?: (error: Error) => void }
type BoundaryState = { error: Error | null }

class ModelErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error }
  }

  componentDidCatch(error: Error): void {
    this.props.onError?.(error)
  }

  render() {
    if (this.state.error) return null
    return this.props.children
  }
}

export function CharacterRoot({ url, onError, ...rest }: Props) {
  return (
    <ModelErrorBoundary key={url} onError={onError}>
      <Suspense fallback={null}>
        <GroundedModel url={url} {...rest} />
      </Suspense>
    </ModelErrorBoundary>
  )
}

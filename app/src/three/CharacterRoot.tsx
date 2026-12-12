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

function cloneMaterialOnce(material: THREE.Material): THREE.Material {
  const hit = materialCache.get(material.uuid)
  if (hit) return hit
  const mat = material.clone()
  materialCache.set(material.uuid, mat)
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

function prepareModel(
  root: THREE.Object3D,
  castShadow: boolean,
  lowTier: boolean,
  disposed: THREE.BufferGeometry[],
  characterId?: string,
  url?: string,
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
        const mat = cloneMaterialOnce(material) as THREE.MeshStandardMaterial
        if ('roughness' in mat) {
          const standard = mat as THREE.MeshStandardMaterial
          const hasMap = materialHasTexture(standard)
          const bare = !hasMap && standard.color.r > 0.97 && standard.color.g > 0.97 && standard.color.b > 0.97
          const beige =
            !hasMap &&
            Math.abs(standard.color.r - standard.color.g) < 0.06 &&
            standard.color.r > 0.72 &&
            standard.color.g > 0.68
          if (bare || beige || !hasMap) {
            applyUntexturedMaterial(standard, mesh.name || obj.name || id || 'mesh', id)
          } else {
            standard.roughness = Math.min(0.92, Math.max(0.35, standard.roughness ?? 0.7))
            // High metalness without an env map turns textured characters charcoal-dark.
            standard.metalness = Math.min(0.12, standard.metalness ?? 0.05)
            if (standard.emissive && standard.map) {
              standard.emissiveIntensity = Math.max(standard.emissiveIntensity ?? 0, 0.05)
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

export function measureGround(model: THREE.Object3D, targetHeight: number): GroundMetrics & {
  offsetX: number
  offsetY: number
  offsetZ: number
} {
  model.position.set(0, 0, 0)
  model.rotation.set(0, 0, 0)
  model.scale.set(1, 1, 1)
  model.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(model)
  const size = new THREE.Vector3()
  box.getSize(size)
  const rawHeight = size.y
  let scale = targetHeight / Math.max(rawHeight, 0.001)
  if (!Number.isFinite(scale) || rawHeight > 20 || rawHeight < 0.02) {
    scale = targetHeight / 1.6
  }
  const centerX = (box.min.x + box.max.x) / 2
  const centerZ = (box.min.z + box.max.z) / 2
  return {
    scale,
    groundedY: 0,
    footCorrection: 0,
    targetHeight,
    rawHeight,
    offsetX: -centerX * scale,
    offsetY: -box.min.y * scale,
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
  const targetAnimFps = priority ? 60 : (animFps ?? (lowTier ? 20 : 60))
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
    prepareModel(next, castShadow, lowTier, disposedGeometries.current, characterId, url)
    return next
  }, [gltf.scene, castShadow, lowTier, characterId, url])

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
    return () => {
      controller.dispose()
      if (controllerRef.current === controller) controllerRef.current = null
    }
    // playCurrent reads refs. Metrics are reported by the metrics effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aliasKey, cloned, gltf.animations])

  useEffect(() => {
    playCurrent()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logical, mood, requestsKey, clipNonce])

  useFrame((_, delta) => {
    let animate = true
    let step = delta
    if (targetAnimFps < 60) {
      const minStep = 1 / targetAnimFps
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
    if (frameRef.current === 2 && root) {
      root.updateWorldMatrix(true, true)
      _worldBox.setFromObject(cloned)
      if (!_worldBox.isEmpty()) {
        _inverse.copy(root.matrixWorld).invert()
        _localBox.copy(_worldBox).applyMatrix4(_inverse)
        const deltaY = _localBox.min.y
        correctionRef.current = Number.isFinite(deltaY) ? deltaY : 0
        onMetricsRef.current?.({
          ...measured,
          groundedY: 0,
          footCorrection: correctionRef.current,
        })
      }
    }
    offset.scale.setScalar(measured.scale)
    offset.position.set(measured.offsetX, measured.offsetY - correctionRef.current, measured.offsetZ)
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

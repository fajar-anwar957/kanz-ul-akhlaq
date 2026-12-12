import { Component, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import { useCachedGltf } from '../AssetCache'

export type WorldModel = {
  url: string
  /** Longest ground side, in explore-scene units, after the mesh is grounded. */
  fitWidth: number
  rotationY?: number
}

type Props = {
  url: string
  fitWidth: number
  position?: [number, number, number]
  rotationY?: number
  fallback: ReactNode
  onFit?: (scale: number) => void
  onFailed?: (error: Error) => void
  children?: ReactNode
}

type Fit = {
  object: THREE.Object3D
  scale: number
  offset: [number, number, number]
}

function fitWorld(source: THREE.Object3D, fitWidth: number): Fit {
  const object = source.clone(true)
  object.position.set(0, 0, 0)
  object.rotation.set(0, 0, 0)
  object.scale.set(1, 1, 1)
  object.updateMatrixWorld(true)

  object.traverse((node) => {
    const mesh = node as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.frustumCulled = true
  })

  const box = new THREE.Box3().setFromObject(object)
  if (box.isEmpty()) return { object, scale: 1, offset: [0, 0, 0] }
  const size = new THREE.Vector3()
  box.getSize(size)
  const span = Math.max(size.x, size.z)
  const scale = span > 0.05 && span < 8000 ? fitWidth / span : 1
  const centerX = (box.min.x + box.max.x) / 2
  const centerZ = (box.min.z + box.max.z) / 2
  const offset: [number, number, number] = [-centerX * scale, -box.min.y * scale, -centerZ * scale]
  if (!offset.every((value) => Number.isFinite(value)) || !Number.isFinite(scale)) {
    return { object, scale: 1, offset: [0, 0, 0] }
  }
  return { object, scale, offset }
}

function Fitted({
  url,
  fitWidth,
  position = [0, 0, 0],
  rotationY = 0,
  onFit,
  children,
}: Omit<Props, 'fallback' | 'onFailed'>) {
  const gltf = useCachedGltf(url)
  const fitted = useMemo(() => fitWorld(gltf.scene, fitWidth), [gltf.scene, fitWidth])

  useEffect(() => {
    onFit?.(fitted.scale)
    return () => {
      // Shared GLB geometries stay in AssetCache. Detach only this clone.
      fitted.object.removeFromParent()
    }
  }, [fitted, onFit])

  return (
    <group name="WorldGlb" position={position} rotation={[0, rotationY, 0]}>
      <primitive object={fitted.object} position={fitted.offset} scale={fitted.scale} dispose={null} />
      {children}
    </group>
  )
}

type BoundaryProps = { children: ReactNode; fallback: ReactNode; onFailed?: (error: Error) => void }
type BoundaryState = { failed: boolean }

class GlbBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false }

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true }
  }

  componentDidCatch(error: Error): void {
    this.props.onFailed?.(error)
  }

  render() {
    if (this.state.failed) return this.props.fallback
    return this.props.children
  }
}

export function WorldGlb({
  url,
  fitWidth,
  position,
  rotationY,
  fallback,
  onFit,
  onFailed,
  children,
}: Props) {
  return (
    <GlbBoundary key={url} fallback={fallback} onFailed={onFailed}>
      <Suspense fallback={fallback}>
        <Fitted url={url} fitWidth={fitWidth} position={position} rotationY={rotationY} onFit={onFit}>
          {children}
        </Fitted>
      </Suspense>
    </GlbBoundary>
  )
}

type ChainProps = {
  models: WorldModel[]
  procedural: ReactNode
  onFit?: (scale: number) => void
  children?: ReactNode
}

/** Try each GLB in order. The procedural scene shows while a file loads, and if every file fails. */
export function PlaceModels({ models, procedural, onFit, children }: ChainProps) {
  const [index, setIndex] = useState(0)
  const model = models[index]
  if (!model) return procedural
  return (
    <WorldGlb
      key={model.url}
      url={model.url}
      fitWidth={model.fitWidth}
      rotationY={model.rotationY}
      fallback={procedural}
      onFit={onFit}
      onFailed={() => setIndex((value) => value + 1)}
    >
      {index === 0 ? children : null}
    </WorldGlb>
  )
}

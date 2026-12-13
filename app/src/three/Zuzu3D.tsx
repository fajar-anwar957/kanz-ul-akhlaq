import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { Suspense, useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { SkeletonUtils } from 'three-stdlib'
import { getSpeechMouthOpen } from '../speech'
import type { Mood } from '../types'
import { AnimationController } from './AnimationController'
import { findBone } from './anims'

export type ZuzuGesture =
  | 'none'
  | 'wave'
  | 'talk'
  | 'cheer'
  | 'think'
  | 'point'
  | 'jump'
  | 'sad'
  | 'surprised'

type Props = {
  mood?: Mood
  gesture?: ZuzuGesture
  onTap?: () => void
}

const ZUZU_URL = '/models/zuzu.glb'

function requestsFor(mood: Mood, gesture: ZuzuGesture): string[] {
  if (gesture === 'wave') return ['Waving', 'Excited']
  if (gesture === 'talk') return ['Talking', 'Excited']
  if (gesture === 'cheer') return ['Excited', 'Sitting_Victory', 'Jumping_Up', 'Waving']
  if (gesture === 'think') return ['Thinking', 'Sad_Idle']
  if (gesture === 'point') return ['Pointing_Gesture', 'Waving']
  if (gesture === 'jump') return ['Jumping_Up', 'Excited']
  if (gesture === 'sad') return ['Sad_Idle']
  if (gesture === 'surprised') return ['Surprised', 'Excited']
  // No plain Idle clip in zuzu.glb — Thinking is the calm resting pose.
  // Never fall through to Excited when gesture is none (post-speech idle).
  if (mood === 'talk') return ['Talking', 'Excited']
  if (mood === 'cheer') return ['Excited', 'Sitting_Victory']
  if (mood === 'think') return ['Thinking']
  if (mood === 'sad') return ['Sad_Idle']
  return ['Thinking', 'Sad_Idle']
}

function brighten(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = false
    mesh.receiveShadow = false
    mesh.frustumCulled = false

    const source = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const next = source.map((material) => {
      const mat = (material as THREE.MeshStandardMaterial).clone()
      if ('metalness' in mat) {
        mat.metalness = 0.02
        mat.roughness = 0.5
        if (mat.map) {
          mat.map.colorSpace = THREE.SRGBColorSpace
          mat.map.needsUpdate = true
        }
        mat.color.set('#ffffff')
        mat.emissive.set('#402818')
        mat.emissiveIntensity = 0.14
        mat.envMapIntensity = 0.25
        mat.needsUpdate = true
      }
      return mat
    })
    mesh.material = Array.isArray(mesh.material) ? next : next[0]!

    const skinned = obj as THREE.SkinnedMesh
    if (skinned.isSkinnedMesh) {
      skinned.frustumCulled = false
      skinned.skeleton?.bones.forEach((bone) => {
        bone.frustumCulled = false
      })
      skinned.skeleton?.update()
    }
  })
}

function fitAndGround(model: THREE.Object3D, targetHeight: number) {
  model.position.set(0, 0, 0)
  model.rotation.set(0, 0, 0)
  model.scale.set(1, 1, 1)
  model.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(model)
  const size = box.getSize(new THREE.Vector3())
  const height = Math.max(size.y, 0.05)
  model.scale.setScalar(targetHeight / height)
  model.updateMatrixWorld(true)
  const fitted = new THREE.Box3().setFromObject(model)
  const center = fitted.getCenter(new THREE.Vector3())
  model.position.x -= center.x
  model.position.z -= center.z
  model.position.y -= fitted.min.y
  model.updateMatrixWorld(true)
}

function ZuzuModel({ mood = 'idle', gesture = 'none', onTap }: Props) {
  const gltf = useGLTF(ZUZU_URL)
  const rootRef = useRef<THREE.Group>(null)
  const controllerRef = useRef<AnimationController | null>(null)
  const mouthRef = useRef<THREE.Mesh>(null)
  const headBoneRef = useRef<THREE.Bone | null>(null)
  const talking = gesture === 'talk' || mood === 'talk'

  const model = useMemo(() => {
    const cloned = SkeletonUtils.clone(gltf.scene) as THREE.Object3D
    brighten(cloned)
    fitAndGround(cloned, 1.2)
    return cloned
  }, [gltf.scene])

  useEffect(() => {
    const head = findBone(model, 'Head')
    headBoneRef.current = head

    // Mixamo Zuzu has no jaw morphs — attach a soft mouth plate for readable lip-sync.
    if (head && !mouthRef.current) {
      const geo = new THREE.SphereGeometry(0.028, 12, 10)
      const mat = new THREE.MeshStandardMaterial({
        color: '#4a1c24',
        roughness: 0.85,
        metalness: 0.05,
        transparent: true,
        opacity: 0.92,
      })
      const mouth = new THREE.Mesh(geo, mat)
      mouth.position.set(0, -0.045, 0.095)
      mouth.scale.set(1.15, 0.18, 0.55)
      mouth.visible = false
      head.add(mouth)
      ;(mouthRef as { current: THREE.Mesh | null }).current = mouth
    }

    const controller = new AnimationController(model, gltf.animations, {
      Idle: ['Thinking', 'Sad_Idle'],
      Wave: ['Waving'],
      Talking: ['Talking'],
      Happy: ['Excited', 'Sitting_Victory'],
      Sad: ['Sad_Idle'],
      Surprised: ['Surprised'],
      Excited: ['Excited', 'Jumping_Up'],
    })
    controllerRef.current = controller
    const list = requestsFor(mood, gesture)
    controller.playFirst(list, list[0] ?? 'Thinking')
    return () => {
      controller.dispose()
      if (controllerRef.current === controller) controllerRef.current = null
      const mouth = mouthRef.current
      if (mouth?.parent) mouth.parent.remove(mouth)
      ;(mouthRef as { current: THREE.Mesh | null }).current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, gltf.animations])

  useEffect(() => {
    const controller = controllerRef.current
    if (!controller) return
    const list = requestsFor(mood, gesture)
    controller.playFirst(list, list[0] ?? 'Thinking', 0.28)
  }, [mood, gesture])

  useFrame((_, dt) => {
    controllerRef.current?.update(dt)
    const root = rootRef.current
    if (root) root.position.y = Math.sin(performance.now() / 700) * 0.01

    const mouth = mouthRef.current
    const head = headBoneRef.current
    const open = talking ? Math.max(getSpeechMouthOpen(), 0.18) : getSpeechMouthOpen()
    if (mouth) {
      const show = open > 0.04
      mouth.visible = show
      if (show) {
        mouth.scale.set(1.2, 0.16 + open * 0.95, 0.55 + open * 0.2)
        mouth.position.set(0, -0.042 - open * 0.012, 0.095)
      }
    }
    // Additive chin bob on top of the Talking clip pose (no jaw bone in Mixamo).
    if (head && open > 0.04) head.rotation.x += open * 0.14
  })

  return (
    <group
      ref={rootRef}
      onClick={(event) => {
        event.stopPropagation()
        onTap?.()
      }}
    >
      <primitive object={model} />
    </group>
  )
}

export function Zuzu3D(props: Props) {
  return (
    <Suspense fallback={null}>
      <ZuzuModel {...props} />
    </Suspense>
  )
}

useGLTF.preload(ZUZU_URL)

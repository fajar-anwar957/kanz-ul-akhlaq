import { useAnimations, useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { SkeletonUtils } from 'three-stdlib'
import type { Mood } from '../types'
import { fitHeight, loadExtraClips, MOOD_CLIPS, playNamed } from './anims'

export type MascotGesture = 'none' | 'wave' | 'slap' | 'talk' | 'cheer'

type Props = {
  hero: 'yusuf' | 'mariyam'
  mood: Mood
  gesture?: MascotGesture
  kurta?: string
  capColor?: string
  capOn?: boolean
  onTap?: () => void
}

const BOY_URL = '/models/bilal.glb'
const GIRL_URL = '/models/mariyam_shape.glb'

function polishMaterials(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.frustumCulled = false

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    mats.forEach((material, index) => {
      const src = material as THREE.MeshStandardMaterial
      const mat = src.clone() as THREE.MeshStandardMaterial
      if (Array.isArray(mesh.material)) mesh.material[index] = mat
      else mesh.material = mat

      if ('roughness' in mat) mat.roughness = Math.min(0.92, Math.max(0.35, mat.roughness ?? 0.7))
      if ('metalness' in mat) mat.metalness = Math.min(0.25, mat.metalness ?? 0.05)
      if ('envMapIntensity' in mat) mat.envMapIntensity = 0.85
    })
  })
}

function tintUntexturedClothes(root: THREE.Object3D, tintHex: string) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    mats.forEach((material) => {
      const mat = material as THREE.MeshStandardMaterial
      if (!mat?.color || mat.map) return
      const name = (mat.name || mesh.name || '').toLowerCase()
      if (/kurta|shirt|cloth|body|jacket|top|sweater/.test(name)) mat.color.set(tintHex)
    })
  })
}

function BilalModel({
  mood,
  gesture = 'none',
  kurta = '#ffffff',
  capColor = '#3B2A6B',
  capOn = false,
  onTap,
}: Omit<Props, 'hero'>) {
  const gltf = useGLTF(BOY_URL)
  const cloned = useMemo(() => {
    const next = SkeletonUtils.clone(gltf.scene) as THREE.Group
    polishMaterials(next)
    return next
  }, [gltf.scene])
  const group = useRef<THREE.Group>(null)
  const { actions, mixer } = useAnimations(gltf.animations, group)
  const [extra, setExtra] = useState<Record<string, THREE.AnimationAction | null>>({})
  const fitted = useRef(false)
  const rest = useRef<Record<string, THREE.Quaternion>>({})
  const hipBase = useRef<number | null>(null)
  const slapUntil = useRef(0)

  useEffect(() => {
    let cancel = false
    void loadExtraClips(cloned).then((clips) => {
      if (cancel || !group.current) return
      const map: Record<string, THREE.AnimationAction | null> = {}
      clips.forEach((clip) => {
        map[clip.name] = mixer.clipAction(clip, group.current ?? undefined)
      })
      setExtra(map)
    })
    return () => {
      cancel = true
    }
  }, [cloned, mixer])

  useEffect(() => {
    tintUntexturedClothes(cloned, kurta)
  }, [cloned, kurta])

  const cap = useMemo(() => {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
      new THREE.MeshStandardMaterial({ color: capColor, roughness: 0.55 }),
    )
    mesh.position.set(0, 0.16, 0.02)
    return mesh
  }, [capColor])

  useEffect(() => {
    const mat = cap.material as THREE.MeshStandardMaterial
    mat.color.set(capColor)
  }, [cap, capColor])

  useEffect(() => {
    let head: THREE.Object3D | null = null
    cloned.traverse((obj) => {
      const bone = obj as THREE.Bone
      if (bone.isBone && /head$/i.test(bone.name) && !/top/i.test(bone.name)) head = bone
    })
    if (!head) return
    const bone = head as THREE.Object3D
    if (capOn) bone.add(cap)
    return () => {
      bone.remove(cap)
    }
  }, [cloned, cap, capOn])

  useEffect(() => {
    const all = { ...actions, ...extra }
    if (gesture === 'wave') {
      playNamed(all, ['Wave', 'Waving', 'Idle'])
      return
    }
    if (gesture === 'talk') {
      playNamed(all, ['Talking', 'Idle'])
      return
    }
    if (gesture === 'cheer') {
      playNamed(all, ['Wave', 'Idle'])
      return
    }
    if (gesture === 'slap') {
      slapUntil.current = performance.now() + 700
      playNamed(all, ['Idle'])
      return
    }
    playNamed(all, MOOD_CLIPS[mood])
  }, [actions, extra, mood, gesture])

  useFrame(({ clock }) => {
    const root = group.current
    if (!root) return
    if (!fitted.current) {
      fitHeight(root, 1.42)
      fitted.current = true
    }
    const t = clock.elapsedTime
    root.traverse((obj) => {
      const bone = obj as THREE.Bone
      if (!bone.isBone) return
      if (!rest.current[bone.name]) rest.current[bone.name] = bone.quaternion.clone()
    })
    const head = findBy(root, 'Head')
    const arm = findBy(root, 'RightArm')
    const hips = findBy(root, 'Hips')
    const spine = findBy(root, 'Spine')

    // Talking-Tom slap recoil
    if (gesture === 'slap' && performance.now() < slapUntil.current) {
      const k = (slapUntil.current - performance.now()) / 700
      root.rotation.z = Math.sin((1 - k) * Math.PI) * 0.22
      root.position.x = Math.sin((1 - k) * Math.PI) * 0.08
      if (head) {
        const base = rest.current[head.name]
        if (base) {
          const twist = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.25 * k, 0.35 * k, 0.2 * k))
          head.quaternion.copy(base).multiply(twist)
        }
      }
      if (spine) {
        const base = rest.current[spine.name]
        if (base) {
          const bend = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.2 * k, 0, 0.15 * k))
          spine.quaternion.copy(base).multiply(bend)
        }
      }
    } else {
      root.rotation.z = mood === 'sleep' ? -0.08 : 0
      root.position.x = 0
    }

    if ((gesture === 'wave' || gesture === 'cheer') && arm && !actions.Wave && !extra.Waving) {
      arm.rotation.z = -1.1 + Math.sin(t * 8) * 0.35
      arm.rotation.x = -0.4
    }
    if ((mood === 'talk' || gesture === 'talk') && head && !actions.Talking && !extra.Talking) {
      const base = rest.current[head.name]
      if (base) {
        const nod = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(t * 8) * 0.14, Math.sin(t * 5) * 0.06, 0))
        head.quaternion.copy(base).multiply(nod)
      }
    }
    if (mood === 'sad' && head && !extra.Sad && gesture === 'none') {
      const base = rest.current[head.name]
      if (base) {
        const down = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.45, 0, 0))
        head.quaternion.copy(base).multiply(down)
      }
    }
    if (mood === 'think' && head && !extra.Thinking && gesture === 'none') {
      const base = rest.current[head.name]
      if (base) {
        const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.15, 0, 0.25))
        head.quaternion.copy(base).multiply(tilt)
      }
    }
    if ((mood === 'cheer' || mood === 'happy' || gesture === 'cheer') && hips) {
      if (hipBase.current === null) hipBase.current = hips.position.y
      const amp = gesture === 'cheer' || mood === 'cheer' ? 0.09 : 0.03
      const speed = gesture === 'cheer' || mood === 'cheer' ? 9 : 3
      hips.position.y = hipBase.current + Math.abs(Math.sin(t * speed)) * amp
    }
  })

  return (
    <group ref={group} onClick={(event) => { event.stopPropagation(); onTap?.() }}>
      <primitive object={cloned} />
    </group>
  )
}

function MariyamModel({ mood, onTap }: { mood: Mood; onTap?: () => void }) {
  const gltf = useGLTF(GIRL_URL)
  const cloned = useMemo(() => {
    const next = SkeletonUtils.clone(gltf.scene) as THREE.Group
    polishMaterials(next)
    return next
  }, [gltf.scene])
  const group = useRef<THREE.Group>(null)
  const fitted = useRef(false)
  const baseY = useRef(0)
  useFrame(({ clock }) => {
    const root = group.current
    if (!root) return
    if (!fitted.current) {
      fitHeight(root, 1.42)
      baseY.current = root.position.y
      fitted.current = true
    }
    const t = clock.elapsedTime
    const bob = mood === 'sleep' ? 0.01 : mood === 'cheer' ? 0.07 : 0.04
    root.position.y = baseY.current + Math.sin(t * 1.6) * bob
    root.rotation.z = Math.sin(t * 1.1) * (mood === 'sad' ? 0.02 : 0.05)
    root.rotation.y = Math.sin(t * 0.7) * 0.12 + (mood === 'think' ? 0.25 : 0)
    root.rotation.x = mood === 'sad' ? 0.15 : 0
  })
  return (
    <group ref={group} onClick={(event) => { event.stopPropagation(); onTap?.() }}>
      <primitive object={cloned} />
    </group>
  )
}

function findBy(root: THREE.Object3D, part: string): THREE.Bone | null {
  let found: THREE.Bone | null = null
  root.traverse((obj) => {
    const bone = obj as THREE.Bone
    if (!bone.isBone) return
    if (!bone.name.includes(part) || bone.name.includes('Top')) return
    if (!found || bone.name.length < found.name.length) found = bone
  })
  return found
}

export function Mascot3D(props: Props) {
  return (
    <Suspense fallback={null}>
      {props.hero === 'mariyam' ? (
        <MariyamModel mood={props.mood} onTap={props.onTap} />
      ) : (
        <BilalModel {...props} />
      )}
    </Suspense>
  )
}

useGLTF.preload(BOY_URL)
useGLTF.preload(GIRL_URL)

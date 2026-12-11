import { useFrame } from '@react-three/fiber'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { Mood } from '../types'
import { attachExtraClips, MOOD_CLIPS } from './anims'
import { CharacterRoot, type CharacterHandle } from './CharacterRoot'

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

function requestsFor(mood: Mood, gesture: MascotGesture): string[] {
  if (gesture === 'wave') return ['Wave', 'Waving', 'Idle']
  if (gesture === 'talk') return ['Talking', 'Idle']
  if (gesture === 'cheer') return ['Wave', 'Waving', 'Cheering', 'Clapping', 'Jumping', 'Dancing', 'Idle']
  if (gesture === 'slap') return ['Idle']
  return MOOD_CLIPS[mood]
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
  const handleRef = useRef<CharacterHandle | null>(null)
  const recoil = useRef<THREE.Group>(null)
  const rest = useRef<Record<string, THREE.Quaternion>>({})
  const hipBase = useRef<number | null>(null)
  const slapUntil = useRef(0)
  const [ready, setReady] = useState(0)
  const [clipNonce, setClipNonce] = useState(0)
  const requests = requestsFor(mood, gesture)
  const requestsKey = requests.join('|')

  const cap = useMemo(() => {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
      new THREE.MeshStandardMaterial({ color: capColor, roughness: 0.55 }),
    )
    mesh.position.set(0, 0.16, 0.02)
    mesh.castShadow = true
    return mesh
  }, [capColor])

  useEffect(() => {
    const mat = cap.material as THREE.MeshStandardMaterial
    mat.color.set(capColor)
  }, [cap, capColor])

  useEffect(() => {
    if (gesture === 'slap') slapUntil.current = performance.now() + 700
  }, [gesture])

  useEffect(() => {
    const model = handleRef.current?.model
    if (!model) return
    tintUntexturedClothes(model, kurta)
    let head: THREE.Object3D | null = null
    model.traverse((obj) => {
      const bone = obj as THREE.Bone
      if (bone.isBone && /head$/i.test(bone.name) && !/top/i.test(bone.name)) head = bone
    })
    if (head && capOn) (head as THREE.Object3D).add(cap)
    return () => {
      cap.removeFromParent()
    }
  }, [cap, capOn, kurta, ready])

  function onReady(handle: CharacterHandle) {
    handleRef.current = handle
    setReady((value) => value + 1)
    void attachExtraClips(handle.controller, handle.model).then((count) => {
      if (handleRef.current !== handle || count === 0) return
      setClipNonce((value) => value + 1)
    })
  }

  useFrame(({ clock }) => {
    const root = recoil.current
    const model = handleRef.current?.model
    const controller = handleRef.current?.controller
    if (!root || !model || !controller) return
    const t = clock.elapsedTime
    model.traverse((obj) => {
      const bone = obj as THREE.Bone
      if (!bone.isBone) return
      if (!rest.current[bone.name]) rest.current[bone.name] = bone.quaternion.clone()
    })
    const head = findBy(model, 'Head')
    const arm = findBy(model, 'RightArm')
    const hips = findBy(model, 'Hips')
    const spine = findBy(model, 'Spine')
    const hasWave = controller.hasClip('Wave') || controller.hasClip('Waving')
    const hasTalk = controller.hasClip('Talking')
    const hasSad = controller.hasClip('Sad')
    const hasThink = controller.hasClip('Thinking')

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

    if ((gesture === 'wave' || gesture === 'cheer') && arm && !hasWave) {
      arm.rotation.z = -1.1 + Math.sin(t * 8) * 0.35
      arm.rotation.x = -0.4
    }
    if ((mood === 'talk' || gesture === 'talk') && head && !hasTalk) {
      const base = rest.current[head.name]
      if (base) {
        const nod = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(t * 8) * 0.14, Math.sin(t * 5) * 0.06, 0))
        head.quaternion.copy(base).multiply(nod)
      }
    }
    if (mood === 'sad' && head && !hasSad && gesture === 'none') {
      const base = rest.current[head.name]
      if (base) {
        const down = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.45, 0, 0))
        head.quaternion.copy(base).multiply(down)
      }
    }
    if (mood === 'think' && head && !hasThink && gesture === 'none') {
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
  }, 1)

  return (
    <group
      ref={recoil}
      onClick={(event) => {
        event.stopPropagation()
        onTap?.()
      }}
    >
      <CharacterRoot
        url={BOY_URL}
        targetHeight={1.42}
        requests={requests}
        requestsKey={requestsKey}
        clipNonce={clipNonce}
        onReady={onReady}
      />
    </group>
  )
}

function MariyamModel({ mood, onTap }: { mood: Mood; onTap?: () => void }) {
  const sway = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    const root = sway.current
    if (!root) return
    const t = clock.elapsedTime
    const bob = mood === 'sleep' ? 0.01 : mood === 'cheer' ? 0.07 : 0.04
    root.position.y = Math.sin(t * 1.6) * bob
    root.rotation.z = Math.sin(t * 1.1) * (mood === 'sad' ? 0.02 : 0.05)
    root.rotation.y = Math.sin(t * 0.7) * 0.12 + (mood === 'think' ? 0.25 : 0)
    root.rotation.x = mood === 'sad' ? 0.15 : 0
  })
  return (
    <group
      ref={sway}
      onClick={(event) => {
        event.stopPropagation()
        onTap?.()
      }}
    >
      <CharacterRoot characterId="mariyam" url={GIRL_URL} targetHeight={1.42} logical="Idle" priority />
    </group>
  )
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

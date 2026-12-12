import * as THREE from 'three'
import { Character } from '../engine/character'
import { createNpcActor, type NpcActor } from './npcActor'

const CAST: Array<{
  id: string
  child?: boolean
  modelUrl?: string
  height?: number
  hero?: 'yusuf' | 'mariyam'
}> = [
  { id: 'Yusuf', hero: 'yusuf', child: true },
  { id: 'Mariyam', hero: 'mariyam', child: true },
  { id: 'Bilal', child: true, modelUrl: '/models/bilal.glb' },
  { id: 'Shamma', child: true, modelUrl: '/models/shamma.glb', height: 1.3 },
  { id: 'Teacher Amina', child: false, modelUrl: '/models/aunty_amina.glb' },
  { id: 'Professor Aslam', child: false, modelUrl: '/models/professor_aslam.glb', height: 1.75 },
  { id: 'Uncle Saeed', child: false, modelUrl: '/models/uncle_saeed.glb', height: 1.75 },
  { id: 'Billu', modelUrl: '/models/billu.glb', height: 0.25 },
  { id: 'Doggi', modelUrl: '/models/doggi.glb', height: 0.6 },
  { id: 'the thief', modelUrl: '/models/thief_animated.glb', height: 1.75 },
]

/**
 * Dev page: ?characters=1 — row of every character GLB at correct height, idle.
 */
export async function runCharactersGallery(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
): Promise<() => void> {
  const root = new THREE.Group()
  root.name = 'characters-gallery'
  scene.add(root)

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(28, 10),
    new THREE.MeshStandardMaterial({ color: '#CFE8C8', roughness: 1 }),
  )
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.02
  root.add(ground)

  const light = new THREE.HemisphereLight(0xfff5e6, 0x6a8f6a, 1.15)
  root.add(light)
  const key = new THREE.DirectionalLight(0xffe6c8, 1.25)
  key.position.set(3, 8, 4)
  root.add(key)

  const spacing = 2.2
  const startX = -((CAST.length - 1) * spacing) / 2
  const actors: NpcActor[] = []
  const heroes: Character[] = []

  function plantOnFloor(obj: THREE.Object3D, x: number): number {
    obj.position.x = x
    obj.position.z = 0
    obj.position.y = 0
    obj.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(obj)
    if (Number.isFinite(box.min.y)) obj.position.y -= box.min.y
    obj.updateMatrixWorld(true)
    const h = new THREE.Box3().setFromObject(obj)
    return Number.isFinite(h.max.y) ? h.max.y : 1.5
  }

  for (let i = 0; i < CAST.length; i++) {
    const def = CAST[i]
    const x = startX + i * spacing
    if (def.hero) {
      const hero = new Character(def.hero)
      await hero.loadModel()
      hero.root.rotation.y = Math.PI
      hero.playAction('idle')
      hero.update(1 / 30, 0, false)
      root.add(hero.root)
      const top = plantOnFloor(hero.root, x)
      heroes.push(hero)
      root.add(makeLabel(def.id, x, top + 0.28))
    } else {
      const actor = await createNpcActor(def.id, { x, y: 0, z: 0 }, {
        child: def.child,
        modelUrl: def.modelUrl,
        height: def.height,
      })
      if (!actor) {
        root.add(makeLabel(`${def.id} (needs model)`, x, 1.2))
        continue
      }
      actor.root.rotation.y = Math.PI
      actor.setBehavior({ kind: 'idle' })
      actor.play('idle')
      actor.update(1 / 30, {
        heroPos: new THREE.Vector3(),
        camPos: new THREE.Vector3(0, 1.5, 8),
        animateBudget: { used: 0, max: 16 },
      })
      root.add(actor.root)
      const top = plantOnFloor(actor.root, x)
      actors.push(actor)
      root.add(makeLabel(def.id, x, top + 0.28))
    }
  }

  camera.fov = 38
  camera.near = 0.1
  camera.far = 100
  camera.position.set(0, 1.85, 14)
  camera.lookAt(0, 0.9, 0)
  camera.updateProjectionMatrix()

  let alive = true
  const clock = new THREE.Clock()
  const heroPos = new THREE.Vector3(0, 0, 0)
  const camPos = camera.position.clone()

  function tick(): void {
    if (!alive) return
    const dt = Math.min(0.05, clock.getDelta())
    const budget = { used: 0, max: 16 }
    for (const h of heroes) h.update(dt, 0, false)
    for (const a of actors) {
      a.update(dt, { heroPos, camPos, animateBudget: budget })
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)

  return () => {
    alive = false
    for (const a of actors) a.dispose()
    scene.remove(root)
  }
}

function makeLabel(text: string, x: number, y: number): THREE.Sprite {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 64
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, 256, 64)
  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  ctx.fillRect(8, 8, 240, 48)
  ctx.fillStyle = '#263238'
  ctx.font = 'bold 22px Nunito, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 128, 32)
  const tex = new THREE.CanvasTexture(canvas)
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false })
  const spr = new THREE.Sprite(mat)
  spr.scale.set(1.6, 0.4, 1)
  spr.position.set(x, y, 0)
  return spr
}

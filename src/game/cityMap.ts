/**
 * 3D city map home screen — board-game overview with our real place buildings.
 */
import * as THREE from 'three'
import { loadGltf } from '../world/gltfLoader'

export type CityMapPlaceId = 'home' | 'yard' | 'mosque' | 'park' | 'city' | 'school'

export interface CityMapPlace {
  id: CityMapPlaceId
  label: string
  areaId: string | null
  icon: 'home' | 'mosque' | 'tree' | 'calf' | 'shop' | 'book'
  position: THREE.Vector3
  locked: boolean
  taskHint: string
  /** One-line description shown on the place popup. */
  description: string
  /** World Y for sticker float (building top). */
  stickerY: number
}

export interface CityMapCallbacks {
  onEnterPlace: (place: CityMapPlace) => void
  onSelectPlace?: (place: CityMapPlace) => void
}

export interface CityMapController {
  root: THREE.Group
  overlay: HTMLElement
  places: CityMapPlace[]
  load(): Promise<void>
  show(opts?: { storyPlaceId?: CityMapPlaceId | null }): void
  hide(): void
  isActive(): boolean
  setStoryPlace(id: CityMapPlaceId | null): void
  update(dt: number, camera: THREE.PerspectiveCamera): void
  dispose(): void
}

const PLACE_DEFS: Array<Omit<CityMapPlace, 'position' | 'stickerY'>> = [
  {
    id: 'home',
    label: 'Home',
    areaId: 'home_interior',
    icon: 'home',
    locked: false,
    taskHint: 'Enter the living room',
    description: 'Our family living room — say salam and help at home.',
  },
  {
    id: 'yard',
    label: 'Yard',
    areaId: 'outdoor',
    icon: 'calf',
    locked: false,
    taskHint: 'Visit the animals',
    description: 'The calf pen and chicken coop behind the house.',
  },
  {
    id: 'mosque',
    label: 'Mosque',
    areaId: 'mosque',
    icon: 'mosque',
    locked: false,
    taskHint: 'Visit the mosque courtyard',
    description: 'A quiet courtyard and prayer hall for the neighbourhood.',
  },
  {
    id: 'park',
    label: 'Park',
    areaId: 'city',
    icon: 'tree',
    locked: false,
    taskHint: 'Play by the fountain plaza',
    description: 'Trees, a fountain, and space to play with friends.',
  },
  {
    id: 'city',
    label: 'City street',
    areaId: 'city',
    icon: 'shop',
    locked: false,
    taskHint: 'Walk the main road and shops',
    description: 'Shops and the busy main road through town.',
  },
  {
    id: 'school',
    label: 'School',
    areaId: 'school_interior',
    icon: 'book',
    locked: false,
    taskHint: 'Learn in the classroom',
    description: 'The classroom where Professor Aslam teaches.',
  },
]

const ICON_EMOJI: Record<CityMapPlace['icon'], string> = {
  home: '🏠',
  mosque: '🕌',
  tree: '🌳',
  calf: '🐄',
  shop: '🏪',
  book: '📚',
}

/** Lots clustered south + plaza so our places dominate the overview */
const LOT_POS: Record<CityMapPlaceId, [number, number, number]> = {
  home: [14, 0, -42],
  yard: [26, 0, -42],
  mosque: [-18, 0, -40],
  park: [-8, 0, 14],
  city: [6, 0, -4],
  school: [32, 0, 12],
}

export function createCityMap(
  scene: THREE.Scene,
  host: HTMLElement,
  cbs: CityMapCallbacks,
): CityMapController {
  const root = new THREE.Group()
  root.name = 'city-map-root'
  root.visible = false
  scene.add(root)

  const overlay = document.createElement('div')
  overlay.id = 'city-map-overlay'
  overlay.className = 'city-map-overlay hidden'
  overlay.innerHTML = `
    <div class="city-map-chrome">
      <p class="city-map-title">Our City</p>
      <p class="city-map-hint">Drag to look · + − or scroll to zoom · tap a place</p>
    </div>
    <div class="city-zoom" aria-label="Zoom">
      <button type="button" class="city-zoom-btn" data-zoom="in" aria-label="Zoom in">+</button>
      <button type="button" class="city-zoom-btn" data-zoom="out" aria-label="Zoom out">−</button>
    </div>
    <div id="city-map-stickers" class="city-map-stickers"></div>
    <div id="city-map-card" class="city-map-card hidden" role="dialog">
      <button type="button" class="city-map-card-close" aria-label="Close">×</button>
      <div class="city-map-card-icon" id="city-map-card-icon" aria-hidden="true"></div>
      <h3 id="city-map-card-title">Place</h3>
      <p id="city-map-card-desc" class="city-map-card-desc">Description</p>
      <p id="city-map-card-task" class="city-map-card-task">Today's task</p>
      <button type="button" class="btn btn-play" id="city-map-card-enter">Enter</button>
    </div>
  `
  host.appendChild(overlay)

  const stickersEl = overlay.querySelector('#city-map-stickers') as HTMLElement
  const cardEl = overlay.querySelector('#city-map-card') as HTMLElement
  const cardTitle = overlay.querySelector('#city-map-card-title') as HTMLElement
  const cardDesc = overlay.querySelector('#city-map-card-desc') as HTMLElement
  const cardTask = overlay.querySelector('#city-map-card-task') as HTMLElement
  const cardIcon = overlay.querySelector('#city-map-card-icon') as HTMLElement
  const cardEnter = overlay.querySelector('#city-map-card-enter') as HTMLButtonElement
  const cardClose = overlay.querySelector('.city-map-card-close') as HTMLButtonElement

  const places: CityMapPlace[] = PLACE_DEFS.map((d) => ({
    ...d,
    position: new THREE.Vector3(...LOT_POS[d.id]),
    stickerY: 8,
  }))

  let active = false
  let loaded = false
  let storyPlaceId: CityMapPlaceId | null = null
  let selected: CityMapPlace | null = null
  let cityRoot: THREE.Object3D | null = null
  const carRoots: THREE.Object3D[] = []
  const treeRoots: THREE.Object3D[] = []
  const birds: THREE.Object3D[] = []
  const occluders: THREE.Object3D[] = []
  const landmarkRoots = new Map<CityMapPlaceId, THREE.Object3D>()
  const arrow = new THREE.Group()
  arrow.name = 'story-arrow'
  let arrowBob = 0
  let time = 0

  // High board-game overview centred on our lots (never street-level)
  const homeCentre = new THREE.Vector3(8, 0, -28)
  const orbitTarget = homeCentre.clone()
  let yaw = 0.42
  let pitch = 1.12
  let dist = 118
  const yawMin = 0.15
  const yawMax = 0.75
  const pitchMin = 0.95
  const pitchMax = 1.28
  const distMin = 46
  const distMax = 170
  let dragging = false
  let lastX = 0
  let lastY = 0
  let flyFrom: THREE.Vector3 | null = null
  let flyTo: THREE.Vector3 | null = null
  let flyT = 1
  let flyDistFrom = dist
  let flyDistTo = dist

  const stickerEls = new Map<CityMapPlaceId, HTMLButtonElement>()
  const proj = new THREE.Vector3()
  const camPos = new THREE.Vector3()
  const tmpA = new THREE.Vector3()
  const tmpB = new THREE.Vector3()

  function hideCard(): void {
    cardEl.classList.add('hidden')
    selected = null
  }

  function showCard(place: CityMapPlace): void {
    selected = place
    cardTitle.textContent = place.label
    cardDesc.textContent = place.description
    cardTask.textContent = place.locked ? 'Coming soon' : place.taskHint
    cardIcon.textContent = ICON_EMOJI[place.icon]
    cardEnter.disabled = place.locked
    cardEnter.textContent = place.locked ? 'Locked' : 'Enter'
    cardEnter.classList.toggle('locked', place.locked)
    cardEl.classList.remove('hidden')
    cbs.onSelectPlace?.(place)
  }

  cardClose.addEventListener('click', () => hideCard())
  cardEnter.addEventListener('click', () => {
    if (!selected || selected.locked || !selected.areaId) return
    cbs.onEnterPlace(selected)
  })

  function buildStickers(): void {
    stickersEl.innerHTML = ''
    stickerEls.clear()
    for (const place of places) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = `city-sticker${place.locked ? ' locked' : ''}`
      btn.dataset.place = place.id
      btn.innerHTML = `
        <span class="city-sticker-badge" aria-hidden="true">${ICON_EMOJI[place.icon]}</span>
        <span class="city-sticker-lock" aria-hidden="true">🔒</span>
        <span class="city-sticker-label">${place.label}</span>
      `
      btn.addEventListener('click', (e) => {
        e.stopPropagation()
        focusPlace(place)
        showCard(place)
      })
      stickersEl.appendChild(btn)
      stickerEls.set(place.id, btn)
    }
  }

  function focusPlace(place: CityMapPlace): void {
    flyFrom = orbitTarget.clone()
    flyTo = place.position.clone()
    flyDistFrom = dist
    flyDistTo = THREE.MathUtils.clamp(dist * 0.78, distMin, 95)
    flyT = 0
  }

  function clearLot(center: THREE.Vector3, radius: number): void {
    if (!cityRoot) return
    cityRoot.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return
      const name = `${obj.name} ${obj.parent?.name ?? ''}`
      if (/road|tile|ground|fountain|car|van|wheel|bush|palm|trash|traffic|spot|grass/i.test(name)) {
        return
      }
      if (/eco_building|regular_building|building|house|signboard|tower|skyscraper/i.test(name)) {
        obj.getWorldPosition(proj)
        if (proj.distanceTo(center) < radius) {
          obj.visible = false
        }
      }
    })
  }

  function collectOccluders(): void {
    occluders.length = 0
    if (!cityRoot) return
    cityRoot.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return
      if (!obj.visible) return
      const name = `${obj.name} ${obj.parent?.name ?? ''}`
      if (/eco_building|regular_building|building|tower|skyscraper/i.test(name)) {
        occluders.push(obj)
      }
    })
  }

  function addGrassPad(at: THREE.Vector3, w: number, d: number): void {
    const geo = new THREE.CircleGeometry(Math.max(w, d) * 0.55, 28)
    const mat = new THREE.MeshLambertMaterial({ color: '#7CB342' })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.rotation.x = -Math.PI / 2
    mesh.position.set(at.x, 0.02, at.z)
    root.add(mesh)
  }

  function addFence(at: THREE.Vector3, w: number, d: number): void {
    const mat = new THREE.MeshLambertMaterial({ color: '#A1887F' })
    const posts: THREE.Vector3[] = [
      new THREE.Vector3(at.x - w / 2, 0.4, at.z - d / 2),
      new THREE.Vector3(at.x + w / 2, 0.4, at.z - d / 2),
      new THREE.Vector3(at.x + w / 2, 0.4, at.z + d / 2),
      new THREE.Vector3(at.x - w / 2, 0.4, at.z + d / 2),
    ]
    for (let i = 0; i < 4; i++) {
      const a = posts[i]
      const b = posts[(i + 1) % 4]
      const len = a.distanceTo(b)
      const bar = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, 0.08), mat)
      bar.position.set((a.x + b.x) / 2, 0.55, (a.z + b.z) / 2)
      bar.lookAt(b.x, 0.55, b.z)
      root.add(bar)
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.9, 0.12), mat)
      post.position.copy(a)
      root.add(post)
    }
  }

  function addParkPlaza(at: THREE.Vector3): void {
    const pad = new THREE.Mesh(
      new THREE.CircleGeometry(9, 36),
      new THREE.MeshLambertMaterial({ color: '#A5D6A7' }),
    )
    pad.rotation.x = -Math.PI / 2
    pad.position.set(at.x, 0.03, at.z)
    root.add(pad)

    const basin = new THREE.Mesh(
      new THREE.CylinderGeometry(2.2, 2.4, 0.45, 24),
      new THREE.MeshLambertMaterial({ color: '#90CAF9' }),
    )
    basin.position.set(at.x, 0.35, at.z)
    root.add(basin)
    const spout = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.22, 2.2, 10),
      new THREE.MeshLambertMaterial({ color: '#BBDEFB' }),
    )
    spout.position.set(at.x, 1.4, at.z)
    root.add(spout)

    const benchMat = new THREE.MeshLambertMaterial({ color: '#8D6E63' })
    for (const ox of [-4.2, 4.2]) {
      const seat = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.14, 0.5), benchMat)
      seat.position.set(at.x + ox, 0.48, at.z + 3.2)
      root.add(seat)
      const back = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.55, 0.1), benchMat)
      back.position.set(at.x + ox, 0.78, at.z + 3.4)
      root.add(back)
    }
    const flowerColors = ['#F48FB1', '#FFD54F', '#CE93D8', '#81C784']
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2
      const flower = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 8, 8),
        new THREE.MeshLambertMaterial({ color: flowerColors[i % flowerColors.length] }),
      )
      flower.position.set(at.x + Math.cos(ang) * 6.2, 0.28, at.z + Math.sin(ang) * 6.2)
      root.add(flower)
    }
    // Simple trees around plaza
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.2
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.25, 1.6, 8),
        new THREE.MeshLambertMaterial({ color: '#6D4C41' }),
      )
      trunk.position.set(at.x + Math.cos(ang) * 7.5, 0.8, at.z + Math.sin(ang) * 7.5)
      root.add(trunk)
      const crown = new THREE.Mesh(
        new THREE.SphereGeometry(1.1, 10, 10),
        new THREE.MeshLambertMaterial({ color: '#66BB6A' }),
      )
      crown.position.set(trunk.position.x, 2.2, trunk.position.z)
      root.add(crown)
    }
  }

  function makeArrow(): void {
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.7, 1.8, 12),
      new THREE.MeshBasicMaterial({ color: '#FFD54F' }),
    )
    cone.rotation.x = Math.PI
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(0.4, 12, 12),
      new THREE.MeshBasicMaterial({ color: '#FFF59D', transparent: true, opacity: 0.55 }),
    )
    glow.position.y = 1.1
    arrow.add(cone, glow)
    arrow.visible = false
    root.add(arrow)
  }

  async function loadLandmark(
    id: CityMapPlaceId,
    url: string,
    at: THREE.Vector3,
    scale: number,
    yawRad = 0,
    targetFootprint = 12,
  ): Promise<THREE.Object3D | null> {
    try {
      const gltf = await loadGltf(url)
      const obj = gltf.scene.clone(true)
      obj.name = `landmark-${id}`
      obj.scale.setScalar(scale)
      obj.rotation.y = yawRad
      obj.updateMatrixWorld(true)
      let box = new THREE.Box3().setFromObject(obj)
      let size = box.getSize(new THREE.Vector3())
      const footprint = Math.max(size.x, size.z)
      if (footprint > 0.01) {
        const fix = targetFootprint / footprint
        obj.scale.multiplyScalar(fix)
        obj.updateMatrixWorld(true)
        box = new THREE.Box3().setFromObject(obj)
        size = box.getSize(new THREE.Vector3())
      }
      obj.position.set(at.x - (box.min.x + box.max.x) * 0.5, -box.min.y, at.z - (box.min.z + box.max.z) * 0.5)
      // Re-centre after ground plant
      obj.updateMatrixWorld(true)
      box = new THREE.Box3().setFromObject(obj)
      obj.position.y -= box.min.y
      obj.traverse((c) => {
        const m = c as THREE.Mesh
        if (m.isMesh) {
          m.castShadow = false
          m.receiveShadow = false
          m.frustumCulled = true
        }
      })
      root.add(obj)
      landmarkRoots.set(id, obj)
      const place = places.find((p) => p.id === id)
      if (place) {
        obj.updateMatrixWorld(true)
        const top = new THREE.Box3().setFromObject(obj)
        place.stickerY = Math.max(4.5, top.max.y + 1.2)
      }
      return obj
    } catch (err) {
      console.warn('[cityMap] landmark failed', url, err)
      return null
    }
  }

  async function loadAnimals(at: THREE.Vector3): Promise<void> {
    try {
      const cowG = await loadGltf('/models/cow.glb')
      const cow = cowG.scene.clone(true)
      cow.scale.setScalar(0.55)
      cow.position.set(at.x - 1.4, 0, at.z)
      root.add(cow)
    } catch {
      /* optional */
    }
    try {
      const henG = await loadGltf('/models/chicken.glb')
      for (let i = 0; i < 3; i++) {
        const hen = henG.scene.clone(true)
        hen.scale.setScalar(0.4)
        hen.position.set(at.x + 0.9 + i * 0.75, 0, at.z + (i % 2) * 0.7)
        root.add(hen)
      }
    } catch {
      /* optional */
    }
  }

  function addBirds(): void {
    const mat = new THREE.MeshBasicMaterial({ color: '#455A64' })
    for (let i = 0; i < 5; i++) {
      const bird = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.45, 4), mat)
      bird.rotation.x = Math.PI / 2
      bird.position.set((i - 2) * 10, 18 + (i % 3), -30 + i * 8)
      bird.userData.phase = i * 1.3
      root.add(bird)
      birds.push(bird)
    }
  }

  async function load(): Promise<void> {
    if (loaded) return
    buildStickers()
    makeArrow()

    const gltf = await loadGltf('/worlds/map/city_map.glb')
    cityRoot = gltf.scene
    cityRoot.name = 'city_map_glb'
    cityRoot.traverse((obj) => {
      const m = obj as THREE.Mesh
      if (m.isMesh) {
        m.castShadow = false
        m.receiveShadow = false
        m.frustumCulled = true
      }
      const name = obj.name || ''
      if (/^Car_|^Van(?!_Wheel)/i.test(name) && obj.children.length + (m.isMesh ? 1 : 0) > 0) {
        const p = obj.position
        if (Math.hypot(p.x, p.z) > 2) carRoots.push(obj)
      }
      if (/Palm_|Bush_10/i.test(name)) treeRoots.push(obj)
    })
    const seen = new Set<string>()
    const uniqueCars: THREE.Object3D[] = []
    for (const c of carRoots) {
      const key = `${c.position.x.toFixed(1)},${c.position.z.toFixed(1)}`
      if (seen.has(key)) continue
      seen.add(key)
      uniqueCars.push(c)
    }
    carRoots.length = 0
    carRoots.push(...uniqueCars.slice(0, 12))
    root.add(cityRoot)

    // Extended green apron for our southern lots + road link into the city
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(140, 55),
      new THREE.MeshLambertMaterial({ color: '#9CCC65' }),
    )
    ground.rotation.x = -Math.PI / 2
    ground.position.set(5, 0.01, -52)
    root.add(ground)
    const road = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 36),
      new THREE.MeshLambertMaterial({ color: '#78909C' }),
    )
    road.rotation.x = -Math.PI / 2
    road.position.set(6, 0.03, -28)
    root.add(road)
    const roadE = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 10),
      new THREE.MeshLambertMaterial({ color: '#78909C' }),
    )
    roadE.rotation.x = -Math.PI / 2
    roadE.position.set(28, 0.03, 8)
    root.add(roadE)

    const homePos = places.find((p) => p.id === 'home')!.position
    const yardPos = places.find((p) => p.id === 'yard')!.position
    const mosquePos = places.find((p) => p.id === 'mosque')!.position
    const parkPos = places.find((p) => p.id === 'park')!.position
    const schoolPos = places.find((p) => p.id === 'school')!.position
    const cityPos = places.find((p) => p.id === 'city')!.position

    clearLot(homePos, 16)
    clearLot(yardPos, 12)
    clearLot(mosquePos, 18)
    clearLot(schoolPos, 16)
    clearLot(parkPos, 14)
    clearLot(cityPos, 8)

    addGrassPad(homePos, 18, 18)
    addGrassPad(yardPos, 12, 12)
    addGrassPad(mosquePos, 20, 20)
    addGrassPad(schoolPos, 16, 16)
    addParkPlaza(parkPos)

    await Promise.all([
      loadLandmark('home', '/worlds/home/exterior.glb', homePos, 0.35, 0.15, 14),
      loadLandmark('mosque', '/worlds/mosque/exterior.glb', mosquePos, 0.22, -0.25, 16),
      loadLandmark('school', '/worlds/school/exterior.glb', schoolPos, 0.14, 0.35, 14),
      loadAnimals(yardPos),
    ])
    addFence(yardPos, 9, 8)
    places.find((p) => p.id === 'yard')!.stickerY = 5.5
    places.find((p) => p.id === 'park')!.stickerY = 6.5
    places.find((p) => p.id === 'city')!.stickerY = 7.5
    addBirds()
    collectOccluders()

    loaded = true
  }

  function applyCamera(camera: THREE.PerspectiveCamera): void {
    const cp = Math.cos(pitch)
    const sp = Math.sin(pitch)
    const cy = Math.cos(yaw)
    const sy = Math.sin(yaw)
    camera.position.set(
      orbitTarget.x + dist * cp * sy,
      orbitTarget.y + dist * sp,
      orbitTarget.z + dist * cp * cy,
    )
    camera.lookAt(orbitTarget.x, orbitTarget.y + 1.2, orbitTarget.z)
    camera.near = 1
    camera.far = 500
    camera.fov = 42
    camera.updateProjectionMatrix()
  }

  function fadeOccluders(camera: THREE.PerspectiveCamera): void {
    camPos.copy(camera.position)
    for (const mesh of occluders) {
      if (!mesh.visible && mesh.userData._mapHidden) continue
      mesh.getWorldPosition(tmpA)
      // Segment camera → each of our landmark centres
      let blocks = false
      for (const place of places) {
        tmpB.copy(place.position)
        tmpB.y = place.stickerY * 0.5
        const ab = tmpB.clone().sub(camPos)
        const len = ab.length()
        if (len < 1) continue
        const t = Math.max(0, Math.min(1, tmpA.clone().sub(camPos).dot(ab) / (len * len)))
        const closest = camPos.clone().addScaledVector(ab, t)
        if (closest.distanceTo(tmpA) < 6.5 && t > 0.08 && t < 0.92) {
          blocks = true
          break
        }
      }
      const m = mesh as THREE.Mesh
      const mat = m.material as THREE.Material | THREE.Material[]
      const mats = Array.isArray(mat) ? mat : [mat]
      for (const mm of mats) {
        if (!mm) continue
        mm.transparent = true
        ;(mm as THREE.MeshLambertMaterial).opacity = blocks ? 0.18 : 1
        mm.depthWrite = !blocks
      }
    }
  }

  function setDist(next: number): void {
    dist = THREE.MathUtils.clamp(next, distMin, distMax)
  }

  function bindCityZoom(btn: Element | null, closer: boolean): void {
    if (!btn) return
    let timer = 0
    const step = () => {
      if (!active) return
      setDist(dist * (closer ? 0.74 : 1.32))
    }
    const end = () => {
      if (timer) window.clearInterval(timer)
      timer = 0
    }
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      step()
      timer = window.setInterval(step, 150)
    })
    btn.addEventListener('pointerup', end)
    btn.addEventListener('pointercancel', end)
    btn.addEventListener('pointerleave', end)
  }
  bindCityZoom(overlay.querySelector('[data-zoom="in"]'), true)
  bindCityZoom(overlay.querySelector('[data-zoom="out"]'), false)

  function onPointerDown(e: PointerEvent): void {
    if (!active) return
    if ((e.target as HTMLElement).closest('.city-map-card, .city-sticker, .city-zoom')) return
    dragging = true
    lastX = e.clientX
    lastY = e.clientY
    overlay.setPointerCapture(e.pointerId)
  }
  function onPointerMove(e: PointerEvent): void {
    if (!active || !dragging) return
    const dx = e.clientX - lastX
    const dy = e.clientY - lastY
    lastX = e.clientX
    lastY = e.clientY
    yaw = THREE.MathUtils.clamp(yaw - dx * 0.0035, yawMin, yawMax)
    pitch = THREE.MathUtils.clamp(pitch + dy * 0.0025, pitchMin, pitchMax)
  }
  function onPointerUp(): void {
    dragging = false
  }
  function onWheel(e: WheelEvent): void {
    if (!active) return
    e.preventDefault()
    setDist(dist + e.deltaY * 0.16)
  }

  let pinch0 = 0
  function onTouchStart(e: TouchEvent): void {
    if (!active || e.touches.length !== 2) return
    const a = e.touches[0]
    const b = e.touches[1]
    pinch0 = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
  }
  function onTouchMove(e: TouchEvent): void {
    if (!active || e.touches.length !== 2) return
    const a = e.touches[0]
    const b = e.touches[1]
    const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
    if (pinch0 > 0) {
      dist = THREE.MathUtils.clamp(dist * (pinch0 / d), distMin, distMax)
      pinch0 = d
    }
  }

  overlay.addEventListener('pointerdown', onPointerDown)
  overlay.addEventListener('pointermove', onPointerMove)
  overlay.addEventListener('pointerup', onPointerUp)
  overlay.addEventListener('pointercancel', onPointerUp)
  overlay.addEventListener('wheel', onWheel, { passive: false })
  overlay.addEventListener('touchstart', onTouchStart, { passive: true })
  overlay.addEventListener('touchmove', onTouchMove, { passive: true })

  function updateStickers(camera: THREE.PerspectiveCamera): void {
    const w = window.innerWidth
    const h = window.innerHeight
    for (const place of places) {
      const el = stickerEls.get(place.id)
      if (!el) continue
      const landmark = landmarkRoots.get(place.id)
      if (landmark) {
        const box = new THREE.Box3().setFromObject(landmark)
        proj.set((box.min.x + box.max.x) * 0.5, box.max.y + 1.4, (box.min.z + box.max.z) * 0.5)
      } else {
        proj.copy(place.position).y = place.stickerY
      }
      proj.project(camera)
      const x = (proj.x * 0.5 + 0.5) * w
      const y = (-proj.y * 0.5 + 0.5) * h
      const behind = proj.z > 1
      el.style.display = behind ? 'none' : 'flex'
      el.style.transform = `translate(-50%, -100%) translate(${x}px, ${y}px)`
      el.classList.toggle('story', storyPlaceId === place.id)
      el.classList.toggle('selected', selected?.id === place.id)
    }
  }

  function updateArrow(): void {
    if (!storyPlaceId) {
      arrow.visible = false
      return
    }
    const place = places.find((p) => p.id === storyPlaceId)
    if (!place) {
      arrow.visible = false
      return
    }
    arrow.visible = true
    arrowBob += 0.05
    const y = place.stickerY + 2.2 + Math.sin(arrowBob) * 0.55
    arrow.position.set(place.position.x, y, place.position.z)
  }

  function show(opts?: { storyPlaceId?: CityMapPlaceId | null }): void {
    if (opts && 'storyPlaceId' in opts) {
      storyPlaceId = opts.storyPlaceId ?? null
    }
    active = true
    root.visible = true
    overlay.classList.remove('hidden')
    document.body.classList.add('city-map-active')
    hideCard()
    orbitTarget.copy(homeCentre)
    yaw = 0.42
    pitch = 1.12
    dist = 118
  }

  function hide(): void {
    active = false
    root.visible = false
    overlay.classList.add('hidden')
    document.body.classList.remove('city-map-active')
    hideCard()
  }

  function setStoryPlace(id: CityMapPlaceId | null): void {
    storyPlaceId = id
  }

  function update(dt: number, camera: THREE.PerspectiveCamera): void {
    if (!active) return
    time += dt

    if (flyTo && flyFrom && flyT < 1) {
      flyT = Math.min(1, flyT + dt * 1.25)
      const k = 1 - Math.pow(1 - flyT, 3)
      orbitTarget.lerpVectors(flyFrom, flyTo, k)
      dist = THREE.MathUtils.lerp(flyDistFrom, flyDistTo, k)
      if (flyT >= 1) {
        flyTo = null
        flyFrom = null
      }
    } else {
      yaw += Math.sin(time * 0.12) * 0.00025
      yaw = THREE.MathUtils.clamp(yaw, yawMin, yawMax)
    }

    for (let i = 0; i < carRoots.length; i++) {
      const car = carRoots[i]
      car.position.z += Math.sin(time * 0.4 + i) * 0.02
    }
    for (let i = 0; i < treeRoots.length; i++) {
      const t = treeRoots[i]
      t.rotation.z = Math.sin(time * 1.2 + i) * 0.03
    }
    for (const bird of birds) {
      const ph = bird.userData.phase as number
      bird.position.x += Math.sin(time + ph) * 0.04
      bird.position.y = 16 + Math.sin(time * 1.5 + ph) * 1.4
      bird.position.z += Math.cos(time * 0.7 + ph) * 0.03
    }

    updateArrow()
    applyCamera(camera)
    fadeOccluders(camera)
    updateStickers(camera)
  }

  function dispose(): void {
    hide()
    overlay.remove()
    scene.remove(root)
    root.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh) {
        m.geometry?.dispose()
        const mat = m.material as THREE.Material | THREE.Material[]
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
        else mat?.dispose()
      }
    })
  }

  return {
    root,
    overlay,
    places,
    load,
    show,
    hide,
    isActive: () => active,
    setStoryPlace,
    update,
    dispose,
  }
}

export function storyPlaceFromArea(areaId: string | null | undefined): CityMapPlaceId | null {
  if (!areaId) return 'home'
  if (areaId.startsWith('home') || areaId === 'kitchen' || areaId === 'bedroom' || areaId === 'home_rooms') {
    return 'home'
  }
  if (areaId === 'outdoor') return 'yard'
  if (areaId.startsWith('mosque')) return 'mosque'
  if (areaId === 'city') return 'city'
  if (areaId.startsWith('school')) return 'school'
  if (areaId === 'modern_room') return 'home'
  return null
}

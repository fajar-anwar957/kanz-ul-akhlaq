import * as THREE from 'three'

/**
 * Fills an empty mosque interior GLB with prayer-hall props.
 * Positions match places.json / world_overrides spots (model space).
 */
export function decorateMosqueInterior(root: THREE.Group): void {
  if (root.getObjectByName('mosque-interior-props')) return

  const props = new THREE.Group()
  props.name = 'mosque-interior-props'

  // Prayer mats in rows facing the mihrab (−Z)
  const matColors = ['#2E7D32', '#388E3C', '#43A047', '#1B5E20']
  let matIndex = 0
  for (let row = 0; row < 4; row++) {
    for (let col = -2; col <= 2; col++) {
      const x = 5.3 + col * 1.35
      const z = 7.2 - row * 1.55
      props.add(prayerMat(`prayer_mat_r${row}_c${col + 2}`, x, z, matColors[matIndex++ % matColors.length]))
    }
  }

  // Mihrab niche on the qibla wall
  props.add(mihrab(5.3, 0.15))

  // Shoe rack by the entrance
  props.add(shoeRack(7.4, 9.2))

  // Wudu area with taps (side of entrance)
  props.add(wuduArea(2.2, 9.0))

  // Shelf with prayer caps + Qurans near mihrab
  props.add(prayerShelf(3.4, 1.2))

  root.add(props)
  root.updateMatrixWorld(true)
}

function prayerMat(name: string, x: number, z: number, color: string): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.05, 0.035, 1.35),
    new THREE.MeshStandardMaterial({ color, roughness: 0.9 }),
  )
  mesh.name = name
  mesh.position.set(x, 0.02, z)
  mesh.receiveShadow = true
  return mesh
}

function mihrab(x: number, z: number): THREE.Group {
  const g = new THREE.Group()
  g.name = 'mihrab'
  g.position.set(x, 0, z)

  const arch = new THREE.Mesh(
    new THREE.BoxGeometry(2.4, 3.2, 0.35),
    new THREE.MeshStandardMaterial({ color: '#E0F2F1', roughness: 0.7 }),
  )
  arch.name = 'mihrab_wall'
  arch.position.set(0, 1.6, 0)
  arch.castShadow = true
  g.add(arch)

  const niche = new THREE.Mesh(
    new THREE.BoxGeometry(1.35, 2.4, 0.45),
    new THREE.MeshStandardMaterial({ color: '#80CBC4', roughness: 0.55 }),
  )
  niche.name = 'mihrab_niche'
  niche.position.set(0, 1.35, 0.15)
  g.add(niche)

  const crest = new THREE.Mesh(
    new THREE.CylinderGeometry(0.55, 0.55, 0.2, 16, 1, false, 0, Math.PI),
    new THREE.MeshStandardMaterial({ color: '#4DB6AC', roughness: 0.5 }),
  )
  crest.name = 'mihrab_arch'
  crest.rotation.z = Math.PI / 2
  crest.position.set(0, 2.7, 0.12)
  g.add(crest)

  return g
}

function shoeRack(x: number, z: number): THREE.Group {
  const g = new THREE.Group()
  g.name = 'shoe_rack'
  g.position.set(x, 0, z)

  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, 0.55, 0.45),
    new THREE.MeshStandardMaterial({ color: '#6D4C41', roughness: 0.75 }),
  )
  frame.name = 'shoe_rack_frame'
  frame.position.y = 0.28
  frame.castShadow = true
  g.add(frame)

  for (let i = 0; i < 4; i++) {
    const shoe = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.12, 0.18),
      new THREE.MeshStandardMaterial({
        color: i % 2 === 0 ? '#37474F' : '#5D4037',
        roughness: 0.85,
      }),
    )
    shoe.name = `shoe_${i}`
    shoe.position.set(-0.6 + i * 0.4, 0.42, 0.02)
    g.add(shoe)
  }

  return g
}

function wuduArea(x: number, z: number): THREE.Group {
  const g = new THREE.Group()
  g.name = 'wudu_area'
  g.position.set(x, 0, z)

  const trough = new THREE.Mesh(
    new THREE.BoxGeometry(2.2, 0.55, 0.7),
    new THREE.MeshStandardMaterial({ color: '#B0BEC5', roughness: 0.45, metalness: 0.15 }),
  )
  trough.name = 'wudu_trough'
  trough.position.y = 0.35
  trough.castShadow = true
  g.add(trough)

  for (let i = 0; i < 3; i++) {
    const tap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.05, 0.35, 8),
      new THREE.MeshStandardMaterial({ color: '#90A4AE', metalness: 0.55, roughness: 0.35 }),
    )
    tap.name = `wudu_tap_${i + 1}`
    tap.position.set(-0.7 + i * 0.7, 0.85, 0)
    g.add(tap)

    const spout = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.04, 0.04),
      new THREE.MeshStandardMaterial({ color: '#78909C', metalness: 0.5, roughness: 0.4 }),
    )
    spout.name = `wudu_spout_${i + 1}`
    spout.position.set(-0.7 + i * 0.7, 0.78, 0.12)
    g.add(spout)
  }

  return g
}

function prayerShelf(x: number, z: number): THREE.Group {
  const g = new THREE.Group()
  g.name = 'prayer_caps_quran_shelf'
  g.position.set(x, 0, z)

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 1.6, 0.4),
    new THREE.MeshStandardMaterial({ color: '#8D6E63', roughness: 0.7 }),
  )
  body.name = 'prayer_shelf'
  body.position.y = 0.8
  body.castShadow = true
  g.add(body)

  for (let i = 0; i < 3; i++) {
    const shelf = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 0.05, 0.38),
      new THREE.MeshStandardMaterial({ color: '#A1887F', roughness: 0.75 }),
    )
    shelf.name = `shelf_board_${i}`
    shelf.position.set(0, 0.4 + i * 0.45, 0)
    g.add(shelf)
  }

  // Prayer caps (kufi)
  for (let i = 0; i < 4; i++) {
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.13, 0.1, 12),
      new THREE.MeshStandardMaterial({
        color: i % 2 === 0 ? '#FFFFFF' : '#FFF8E1',
        roughness: 0.8,
      }),
    )
    cap.name = `prayer_cap_${i}`
    cap.position.set(-0.45 + i * 0.3, 1.35, 0)
    g.add(cap)
  }

  // Qurans
  for (let i = 0; i < 3; i++) {
    const book = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.28, 0.06),
      new THREE.MeshStandardMaterial({
        color: i === 1 ? '#1B5E20' : '#0D47A1',
        roughness: 0.65,
      }),
    )
    book.name = `quran_${i}`
    book.position.set(-0.35 + i * 0.35, 0.95, 0.05)
    g.add(book)
  }

  return g
}

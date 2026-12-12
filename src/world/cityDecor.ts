import * as THREE from 'three'

/**
 * City street extras: zebra crossings so Yusuf can cross, while road meshes
 * become barriers in createWorldColliders.
 */
export function decorateCityExterior(root: THREE.Group): void {
  if (root.getObjectByName('city-zebra-decor')) return

  const decor = new THREE.Group()
  decor.name = 'city-zebra-decor'

  // Walkable plaza / pavement pads (roads themselves are barriers)
  decor.add(walkPad('plaza_floor', 0, 6.2, 8, 4.5, '#B0BEC5'))
  decor.add(walkPad('pavement_north', 0, 8.5, 10, 3.2, '#90A4AE'))
  decor.add(walkPad('park_ground', -6.2, 2.2, 5.5, 5.5, '#81C784'))
  decor.add(walkPad('market_pavement', 6.2, 2.2, 5.5, 5.0, '#A1887F'))

  // Crossings linking pavements / plaza / park across the carriageway
  const crossings: Array<{ x: number; z: number; w: number; d: number; rotY?: number }> = [
    { x: 0, z: 4.2, w: 3.6, d: 2.4 }, // main strip near spawn / street spot
    { x: 0, z: -1.8, w: 3.6, d: 2.4 },
    { x: 4.2, z: 1.0, w: 2.4, d: 3.4, rotY: Math.PI / 2 },
    { x: -4.2, z: 1.0, w: 2.4, d: 3.4, rotY: Math.PI / 2 },
  ]

  for (let i = 0; i < crossings.length; i++) {
    const c = crossings[i]
    decor.add(makeZebraCrossing(`zebra_crossing_${i + 1}`, c.x, c.z, c.w, c.d, c.rotY ?? 0))
  }

  root.add(decor)
  root.updateMatrixWorld(true)
}

function walkPad(
  name: string,
  x: number,
  z: number,
  w: number,
  d: number,
  color: string,
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshStandardMaterial({ color, roughness: 0.95, metalness: 0.02 }),
  )
  mesh.name = name
  mesh.rotation.x = -Math.PI / 2
  mesh.position.set(x, 0.02, z)
  mesh.receiveShadow = true
  return mesh
}

function makeZebraCrossing(
  name: string,
  x: number,
  z: number,
  w: number,
  d: number,
  rotY: number,
): THREE.Group {
  const g = new THREE.Group()
  g.name = name
  g.position.set(x, 0.03, z)
  g.rotation.y = rotY

  const base = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshStandardMaterial({
      color: '#9E9E9E',
      roughness: 0.95,
      metalness: 0.02,
    }),
  )
  base.name = `${name}_floor`
  base.rotation.x = -Math.PI / 2
  base.receiveShadow = true
  g.add(base)

  const stripeMat = new THREE.MeshStandardMaterial({
    color: '#FAFAFA',
    roughness: 0.85,
  })
  const stripeCount = 6
  const stripeW = w * 0.78
  const stripeD = d / (stripeCount * 1.55)
  const gap = stripeD * 0.55
  const start = -d / 2 + stripeD / 2 + gap
  for (let i = 0; i < stripeCount; i++) {
    const stripe = new THREE.Mesh(
      new THREE.PlaneGeometry(stripeW, stripeD),
      stripeMat,
    )
    stripe.name = `${name}_stripe_${i}`
    stripe.rotation.x = -Math.PI / 2
    stripe.position.set(0, 0.01, start + i * (stripeD + gap))
    stripe.receiveShadow = true
    g.add(stripe)
  }

  return g
}

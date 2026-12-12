/**
 * Measure world-space AABB of each place GLB (geometry only via gltf-transform).
 */
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { existsSync } from 'fs'

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)

const files = [
  'public/worlds/home/exterior.glb',
  'public/worlds/home/interior.glb',
  'public/worlds/kitchen/interior.glb',
  'public/worlds/mosque/exterior.glb',
  'public/worlds/mosque/interior.glb',
  'public/worlds/school/exterior.glb',
  'public/worlds/city/exterior.glb',
]

function mulMatVec(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ]
}

function fromTRS(t, r, s) {
  // Column-major 4x4 from quat + translation + scale
  const [x, y, z, w] = r
  const [sx, sy, sz] = s
  const x2 = x + x
  const y2 = y + y
  const z2 = z + z
  const xx = x * x2
  const xy = x * y2
  const xz = x * z2
  const yy = y * y2
  const yz = y * z2
  const zz = z * z2
  const wx = w * x2
  const wy = w * y2
  const wz = w * z2
  return [
    (1 - (yy + zz)) * sx,
    (xy + wz) * sx,
    (xz - wy) * sx,
    0,
    (xy - wz) * sy,
    (1 - (xx + zz)) * sy,
    (yz + wx) * sy,
    0,
    (xz + wy) * sz,
    (yz - wx) * sz,
    (1 - (xx + yy)) * sz,
    0,
    t[0],
    t[1],
    t[2],
    1,
  ]
}

function mulMat(a, b) {
  const o = new Array(16).fill(0)
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3]
    }
  }
  return o
}

function primWorldBounds(prim, world) {
  const pos = prim.getAttribute('POSITION')
  if (!pos) return null
  const arr = pos.getArray()
  let min = [Infinity, Infinity, Infinity]
  let max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < arr.length; i += 3) {
    const p = mulMatVec(world, arr[i], arr[i + 1], arr[i + 2])
    for (let c = 0; c < 3; c++) {
      min[c] = Math.min(min[c], p[c])
      max[c] = Math.max(max[c], p[c])
    }
  }
  return {
    min,
    max,
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
  }
}

async function analyze(file) {
  const doc = await io.read(file)
  const root = doc.getRoot()
  const items = []
  let sceneMin = [Infinity, Infinity, Infinity]
  let sceneMax = [-Infinity, -Infinity, -Infinity]

  function walk(node, parentM) {
    const local = fromTRS(node.getTranslation(), node.getRotation(), node.getScale())
    const world = mulMat(parentM, local)
    const mesh = node.getMesh()
    if (mesh) {
      for (const prim of mesh.listPrimitives()) {
        const b = primWorldBounds(prim, world)
        if (!b) continue
        for (let c = 0; c < 3; c++) {
          sceneMin[c] = Math.min(sceneMin[c], b.min[c])
          sceneMax[c] = Math.max(sceneMax[c], b.max[c])
        }
        items.push({
          name: node.getName() || mesh.getName() || '?',
          h: b.size[1],
          w: b.size[0],
          d: b.size[2],
          minY: b.min[1],
          maxY: b.max[1],
        })
      }
    }
    for (const child of node.listChildren()) walk(child, world)
  }

  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const scenes = root.listScenes()
  if (scenes.length) {
    for (const scene of scenes) for (const n of scene.listChildren()) walk(n, identity)
  } else {
    const childSet = new Set()
    for (const n of root.listNodes()) for (const c of n.listChildren()) childSet.add(c)
    for (const n of root.listNodes()) if (!childSet.has(n)) walk(n, identity)
  }

  items.sort((a, b) => b.h - a.h)
  const sceneSize = sceneMax.map((v, i) => +(v - sceneMin[i]).toFixed(3))

  const doorish = items
    .filter((i) => i.h > 1.6 && i.h < 4 && Math.min(i.w, i.d) < 0.55 && Math.max(i.w, i.d) > 0.5)
    .slice(0, 6)
  const bedish = items
    .filter((i) => i.h > 0.25 && i.h < 1.0 && i.w > 1.0 && i.d > 0.6 && i.w < 4)
    .slice(0, 6)
  const counterish = items
    .filter((i) => i.h > 0.55 && i.h < 1.4 && Math.max(i.w, i.d) > 1.0)
    .slice(0, 6)
  // Indoor ceiling proxy: maxY of wide horizontal-ish slabs / room shells under 6m
  const roomShells = items.filter(
    (i) => i.maxY > 2 && i.maxY < 8 && Math.max(i.w, i.d) > 2 && i.h > 1.5,
  )

  console.log('\n===', file)
  console.log('scene', sceneSize, 'y', [+sceneMin[1].toFixed(3), +sceneMax[1].toFixed(3)], 'meshes', items.length)
  console.log(
    'tallest',
    items.slice(0, 6).map((i) => ({
      n: i.name.slice(0, 36),
      h: +i.h.toFixed(3),
      maxY: +i.maxY.toFixed(2),
    })),
  )
  if (doorish.length) console.log('doorish', doorish.map((i) => ({ n: i.name.slice(0, 28), h: +i.h.toFixed(3) })))
  if (bedish.length) console.log('bedish', bedish.map((i) => ({ n: i.name.slice(0, 28), h: +i.h.toFixed(3) })))
  if (counterish.length)
    console.log('counterish', counterish.map((i) => ({ n: i.name.slice(0, 28), h: +i.h.toFixed(3) })))
  if (roomShells.length)
    console.log(
      'roomShell maxY',
      roomShells.slice(0, 5).map((i) => ({ n: i.name.slice(0, 28), maxY: +i.maxY.toFixed(3), h: +i.h.toFixed(2) })),
    )

  const suggestions = {}
  if (doorish[0]) suggestions.door = +(2.1 / doorish[0].h).toFixed(4)
  if (bedish[0]) suggestions.bed = +(0.5 / bedish[0].h).toFixed(4)
  if (counterish[0]) suggestions.counter = +(0.9 / counterish[0].h).toFixed(4)
  if (roomShells[0]) suggestions.ceiling = +(2.7 / roomShells[0].maxY).toFixed(4)
  const indoorH = sceneMax[1] - sceneMin[1]
  if (indoorH > 1.5 && indoorH < 10) suggestions.sceneCeil = +(2.7 / indoorH).toFixed(4)
  console.log('scale suggestions', suggestions)
}

for (const f of files) {
  if (!existsSync(f)) {
    console.log('missing', f)
    continue
  }
  await analyze(f)
}

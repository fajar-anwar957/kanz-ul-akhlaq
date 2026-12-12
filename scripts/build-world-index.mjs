/**
 * build-world-index — scan every place GLB for interactive objects (by mesh
 * name + size), merge places.json spots, apply public/worlds/world_overrides.json,
 * and write agent/shared/world_index.json (+ public copy for the game client).
 *
 * Usage: npm run world-index
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const placesPath = path.join(root, 'public', 'worlds', 'places.json')
const overridesPath = path.join(root, 'public', 'worlds', 'world_overrides.json')
const outAgent = path.join(root, 'agent', 'shared', 'world_index.json')
const outPublic = path.join(root, 'public', 'worlds', 'world_index.json')

await MeshoptDecoder.ready
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder })

/** Default actions allowed per object type. */
const TYPE_ACTIONS = {
  bench: ['sit', 'stand_up'],
  chair: ['sit', 'stand_up'],
  sofa: ['sit', 'stand_up'],
  bed: ['sit', 'lie_down', 'stand_up'],
  door: ['open', 'enter'],
  tap: ['wash_hands'],
  sink: ['wash_hands'],
  shelf: ['put_item', 'take_item'],
  board: ['look', 'write'],
  gate: ['open'],
  table: ['look'],
  desk: ['sit', 'put_item', 'look', 'write'],
  prayer_mat: ['sit', 'stand_up'],
  car: ['look'],
  tree: ['look'],
  counter: ['look'],
}

/** Name → type from mesh / node labels. */
const NAME_RULES = [
  { re: /sofa|couch/i, type: 'sofa' },
  { re: /arm.?chair|chair|cadeira/i, type: 'chair' },
  { re: /bench|banco|Bus_Stop/i, type: 'bench' },
  { re: /\bbed\b|blanket|Pillow/i, type: 'bed' },
  { re: /door|porta|LR_DOOR/i, type: 'door' },
  { re: /gate|port[aã]o|cerca/i, type: 'gate' },
  { re: /tap|faucet|sink|wash/i, type: 'tap' },
  { re: /shelf|bookcase|bookshelf|cabinet/i, type: 'shelf' },
  { re: /board|blackboard|whiteboard|chalkboard|quadro/i, type: 'board' },
  { re: /desk|mesa_aula|teacher.?desk/i, type: 'desk' },
  { re: /mesa|table|coffee.?table/i, type: 'table' },
  { re: /counter|Deckfl/i, type: 'counter' },
  { re: /prayer.?mat|sajjada|musalla/i, type: 'prayer_mat' },
  { re: /\bCar_|\bcar\b|Futuristic_Car|Bus_/i, type: 'car' },
  { re: /Oak|Pine|tree|palm/i, type: 'tree' },
]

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

function fromTRS(t, r, s) {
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

function mulMatVec(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ]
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
    center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
  }
}

function typeFromName(name) {
  for (const rule of NAME_RULES) {
    if (rule.re.test(name)) return rule.type
  }
  return null
}

/** Guess type from AABB when the mesh has a useless name. */
function typeFromSize(size) {
  const [w, h, d] = size
  const flat = Math.min(w, d)
  const long = Math.max(w, d)
  if (h > 1.6 && h < 3.2 && flat < 0.55 && long > 0.6 && long < 1.4) return 'door'
  if (h > 0.35 && h < 0.95 && long > 1.4 && flat > 0.45 && long < 3.2) return 'bench'
  if (h > 0.35 && h < 1.1 && long > 1.6 && flat > 0.7 && long < 3.5) return 'sofa'
  if (h > 0.25 && h < 1.0 && long > 1.4 && flat > 0.8 && long < 3.0) return 'bed'
  if (h > 0.7 && h < 1.3 && long > 0.4 && flat > 0.35 && long < 1.1) return 'chair'
  if (h > 0.55 && h < 1.15 && long > 1.2) return 'table'
  if (h > 2.5 && flat < 1.5) return 'tree'
  return null
}

function slug(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40)
}

function round3(n) {
  return Math.round(n * 1000) / 1000
}

function scaleVec(v, scale) {
  return { x: round3(v.x * scale), y: round3(v.y * scale), z: round3(v.z * scale) }
}

async function scanGlb(file, scale = 1) {
  if (!fs.existsSync(file)) return []
  const doc = await io.read(file)
  const rootNode = doc.getRoot()
  const found = []
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

  function walk(node, parentM) {
    const local = fromTRS(node.getTranslation(), node.getRotation(), node.getScale())
    const world = mulMat(parentM, local)
    const mesh = node.getMesh()
    const name = node.getName() || mesh?.getName() || ''
    if (mesh) {
      let bounds = null
      for (const prim of mesh.listPrimitives()) {
        const b = primWorldBounds(prim, world)
        if (!b) continue
        if (!bounds) bounds = b
        else {
          for (let c = 0; c < 3; c++) {
            bounds.min[c] = Math.min(bounds.min[c], b.min[c])
            bounds.max[c] = Math.max(bounds.max[c], b.max[c])
          }
          bounds.size = [
            bounds.max[0] - bounds.min[0],
            bounds.max[1] - bounds.min[1],
            bounds.max[2] - bounds.min[2],
          ]
          bounds.center = [
            (bounds.min[0] + bounds.max[0]) / 2,
            (bounds.min[1] + bounds.max[1]) / 2,
            (bounds.min[2] + bounds.max[2]) / 2,
          ]
        }
      }
      if (bounds) {
        let type = typeFromName(name)
        if (!type) type = typeFromSize(bounds.size)
        // Skip huge room shells / floors / walls
        const [w, h, d] = bounds.size
        const isShell =
          /wall|floor|ceiling|skirting|mesh-\d+|boolean/i.test(name) ||
          (Math.max(w, d) > 8 && h > 1.5)
        if (type && !isShell) {
          found.push({
            meshName: name || type,
            type,
            position: scaleVec(
              { x: bounds.center[0], y: Math.max(0, bounds.min[1]), z: bounds.center[2] },
              scale,
            ),
            size: {
              x: round3(bounds.size[0] * scale),
              y: round3(bounds.size[1] * scale),
              z: round3(bounds.size[2] * scale),
            },
            source: typeFromName(name) ? 'name' : 'size',
          })
        }
      }
    }
    for (const child of node.listChildren()) walk(child, world)
  }

  const scenes = rootNode.listScenes()
  if (scenes.length) {
    for (const scene of scenes) for (const n of scene.listChildren()) walk(n, identity)
  } else {
    const childSet = new Set()
    for (const n of rootNode.listNodes()) for (const c of n.listChildren()) childSet.add(c)
    for (const n of rootNode.listNodes()) if (!childSet.has(n)) walk(n, identity)
  }
  return found
}

function builtPlaceObjects(placeId) {
  if (placeId === 'outdoor') {
    return [
      { type: 'door', position: { x: 0, y: 0, z: -4.5 }, source: 'built' },
      { type: 'tree', position: { x: -8, y: 0, z: 6 }, source: 'built' },
      { type: 'tree', position: { x: 8, y: 0, z: 7 }, source: 'built' },
      { type: 'tree', position: { x: -6, y: 0, z: 9 }, source: 'built' },
      { type: 'tree', position: { x: 6, y: 0, z: 10 }, source: 'built' },
    ]
  }
  if (placeId === 'bedroom') {
    return [
      { type: 'bed', position: { x: 2, y: 0, z: -1.5 }, source: 'built' },
      { type: 'desk', position: { x: -2, y: 0, z: 1 }, source: 'built' },
      { type: 'door', position: { x: 0, y: 0, z: 3 }, source: 'built' },
    ]
  }
  return []
}

function enrichSpots(placeId, baseSpots) {
  const spots = { ...baseSpots }
  // Friendly named walkable spots (agents must use these)
  const extras = {
    outdoor: {
      yard_centre: { x: 0, y: 0, z: 2 },
      garden_corner: { x: -6, y: 0, z: 4 },
      coop: { x: 5, y: 0, z: 3 },
    },
    home: {
      living_room_sofa: spots.sofa || { x: 0, y: 0, z: 0.35 },
      living_room_armchair: spots.armchair || { x: -2.55, y: 0, z: 0.25 },
      living_room_table: spots.table || { x: 0, y: 0, z: -1.05 },
      courtyard: spots.courtyard || { x: 0, y: 0, z: 6 },
    },
    kitchen: {
      kitchen_counter: spots.counter || { x: 2.5, y: 0, z: 7.5 },
      kitchen_table: spots.table || { x: -1.8, y: 0, z: 6 },
      kitchen_sink: spots.counter || { x: 2.5, y: 0, z: 7.5 },
    },
    mosque: {
      mosque_entrance: spots.entrance || { x: 0, y: 0, z: 11.6 },
      prayer_hall: spots.prayer_mat || { x: 5.3, y: 0, z: 6 },
    },
    city: {
      city_street: spots.street || { x: 0, y: 0, z: 4 },
      city_market: spots.market || { x: 6, y: 0, z: 2 },
      city_park: spots.park || { x: -6, y: 0, z: 2 },
    },
    bedroom: {
      bedroom_bed: spots.bed || { x: 2, y: 0, z: -1.5 },
      bedroom_desk: spots.desk || { x: -2, y: 0, z: 1 },
    },
  }
  Object.assign(spots, extras[placeId] || {})
  return spots
}

function makeObject(placeId, type, position, source, index, meshName) {
  const id = `${placeId}_${type}_${index}`
  return {
    id,
    type,
    place: placeId,
    position: {
      x: round3(position.x),
      y: round3(position.y ?? 0),
      z: round3(position.z),
    },
    actions: [...(TYPE_ACTIONS[type] || ['look'])],
    source,
    ...(meshName ? { meshName } : {}),
  }
}

function dedupeObjects(objects) {
  const kept = []
  for (const obj of objects) {
    const near = kept.find(
      (k) =>
        k.type === obj.type &&
        k.place === obj.place &&
        Math.hypot(k.position.x - obj.position.x, k.position.z - obj.position.z) < 0.85,
    )
    if (near) {
      // Prefer named detections over size guesses
      if (near.source === 'size' && obj.source !== 'size') {
        Object.assign(near, obj, { id: near.id })
      }
      continue
    }
    kept.push(obj)
  }
  return kept
}

function applyOverrides(placeEntry, overrides) {
  const placeOv = overrides.places?.[placeEntry.id] || {}
  if (placeOv.spots) {
    for (const [k, v] of Object.entries(placeOv.spots)) {
      if (v === null) delete placeEntry.spots[k]
      else placeEntry.spots[k] = v
    }
  }
  if (Array.isArray(placeOv.remove_object_ids)) {
    const drop = new Set(placeOv.remove_object_ids)
    placeEntry.objects = placeEntry.objects.filter((o) => !drop.has(o.id))
  }
  if (Array.isArray(placeOv.remove_types)) {
    const drop = new Set(placeOv.remove_types)
    placeEntry.objects = placeEntry.objects.filter((o) => !drop.has(o.type))
  }
  if (Array.isArray(placeOv.objects)) {
    for (const o of placeOv.objects) {
      if (!o?.id || !o?.type) continue
      const existing = placeEntry.objects.find((x) => x.id === o.id)
      const merged = {
        id: o.id,
        type: o.type,
        place: placeEntry.id,
        position: o.position || { x: 0, y: 0, z: 0 },
        actions: o.actions || TYPE_ACTIONS[o.type] || ['look'],
        source: 'override',
        ...(o.facing != null ? { facing: o.facing } : {}),
        ...(o.meshName ? { meshName: o.meshName } : {}),
      }
      if (existing) Object.assign(existing, merged)
      else placeEntry.objects.push(merged)
    }
  }
}

async function main() {
  const placesDoc = JSON.parse(fs.readFileSync(placesPath, 'utf8'))
  const overrides = fs.existsSync(overridesPath)
    ? JSON.parse(fs.readFileSync(overridesPath, 'utf8'))
    : { places: {} }

  const placesOut = []

  for (const p of placesDoc.places || []) {
    const placeId = p.place
    const scale = p.scale ?? 1
    const interiorScale = p.interiorScale ?? scale
    const spots = enrichSpots(
      placeId,
      Object.fromEntries(
        Object.entries(p.spots || {}).map(([k, v]) => [
          k,
          { x: round3(v.x), y: round3(v.y ?? 0), z: round3(v.z) },
        ]),
      ),
    )

    const glbs = []
    const detected = []

    if (p.exterior) {
      glbs.push(p.exterior)
      const hits = await scanGlb(path.join(root, 'public', 'worlds', p.exterior), scale)
      detected.push(...hits)
    }
    if (p.interior) {
      glbs.push(p.interior)
      const hits = await scanGlb(path.join(root, 'public', 'worlds', p.interior), interiorScale)
      detected.push(...hits)
    }
    if (p.built || p.world) {
      detected.push(...builtPlaceObjects(placeId))
    }

    // Also scan bedroom GLB even when place is marked built (Mariyam's room asset)
    if (placeId === 'bedroom') {
      const bedGlb = path.join(root, 'public', 'worlds', 'bedroom', 'interior.glb')
      if (fs.existsSync(bedGlb)) {
        glbs.push('bedroom/interior.glb')
        detected.push(...(await scanGlb(bedGlb, 1)))
      }
    }

    let objects = detected.map((d, i) =>
      makeObject(placeId, d.type, d.position, d.source, i + 1, d.meshName),
    )

    // Promote important spots into objects when the mesh scan missed them
    const spotTypeHints = {
      bench: 'bench',
      sofa: 'sofa',
      armchair: 'chair',
      chair: 'chair',
      bed: 'bed',
      desk: 'desk',
      table: 'table',
      counter: 'counter',
      door: 'door',
      gate: 'gate',
      prayer_mat: 'prayer_mat',
      bookcase: 'shelf',
      tree: 'tree',
      school_bench: 'bench',
      school_gate: 'gate',
      yard_bench_1: 'bench',
      yard_bench_2: 'bench',
      yard_bench_3: 'bench',
      yard_bench_4: 'bench',
      classroom_door: 'door',
      teacher_desk: 'desk',
      board_front: 'board',
      desk_row_1: 'desk',
      desk_row_2: 'desk',
      desk_row_3: 'desk',
      desk_row_4: 'desk',
      desk_row_5: 'desk',
      kitchen_sink: 'sink',
      kitchen_counter: 'counter',
      living_room_sofa: 'sofa',
      living_room_armchair: 'chair',
      bedroom_bed: 'bed',
      bedroom_desk: 'desk',
    }
    let spotIdx = 1000
    for (const [spotName, pos] of Object.entries(spots)) {
      const type = spotTypeHints[spotName]
      if (!type) continue
      const already = objects.some(
        (o) =>
          o.type === type && Math.hypot(o.position.x - pos.x, o.position.z - pos.z) < 1.2,
      )
      if (already) continue
      objects.push(makeObject(placeId, type, pos, 'spot', spotIdx++, spotName))
    }

    objects = dedupeObjects(objects)

    const entry = {
      id: placeId,
      name: p.name || placeId,
      glbs,
      built: Boolean(p.built),
      spots,
      objects,
    }
    applyOverrides(entry, overrides)
    placesOut.push(entry)
  }

  // Flat helpers for agents + game client
  const allObjects = placesOut.flatMap((pl) => pl.objects)
  const index = {
    version: 1,
    generated_at: new Date().toISOString(),
    type_actions: TYPE_ACTIONS,
    places: placesOut,
    objects: allObjects.map((o) => ({
      id: o.id,
      type: o.type,
      place: o.place,
      position: o.position,
      actions: o.actions,
      ...(o.facing != null ? { facing: o.facing } : {}),
      // Client heroActions also accepts spot name when position is used as sit target
      spot: slug(o.type),
      kind: o.type,
    })),
    counts: Object.fromEntries(
      placesOut.map((pl) => [pl.id, { objects: pl.objects.length, spots: Object.keys(pl.spots).length }]),
    ),
  }

  fs.mkdirSync(path.dirname(outAgent), { recursive: true })
  fs.writeFileSync(outAgent, JSON.stringify(index, null, 2) + '\n')
  fs.writeFileSync(outPublic, JSON.stringify(index, null, 2) + '\n')

  console.log('Wrote', path.relative(root, outAgent))
  console.log('Wrote', path.relative(root, outPublic))
  for (const [id, c] of Object.entries(index.counts)) {
    console.log(`  ${id}: ${c.objects} objects, ${c.spots} spots`)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

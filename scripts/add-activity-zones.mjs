/**
 * Add activity_zones to every place in agent/shared/world_index.json
 * (and sync copy under public/worlds/). Zones are named areas with centre + radius 4–8m.
 */
import { readFileSync, writeFileSync, copyFileSync, existsSync, mkdirSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const agentPath = join(root, 'agent', 'shared', 'world_index.json')
const publicPath = join(root, 'public', 'worlds', 'world_index.json')

const PRESET = {
  home: [
    { id: 'living_room_sofa_area', spot: 'sofa', radius: 5.5, label: 'Living room sofa' },
    { id: 'living_room_table_area', spot: 'table', radius: 5, label: 'Living room table' },
    { id: 'home_door_area', spot: 'door', radius: 4.5, label: 'Front door' },
  ],
  home_rooms: [
    { id: 'home_rooms_hall_area', spot: 'hall', radius: 5, label: 'Hall' },
  ],
  kitchen: [
    { id: 'kitchen_counter_area', spot: 'counter', radius: 5, label: 'Kitchen counter' },
    { id: 'kitchen_sink_area', spot: 'sink', radius: 4.5, label: 'Kitchen sink' },
    { id: 'kitchen_table_area', spot: 'table', radius: 5, label: 'Kitchen table' },
  ],
  bedroom: [
    { id: 'bedroom_bed_area', spot: 'bed', radius: 5, label: 'Bedroom bed' },
    { id: 'bedroom_desk_area', spot: 'desk', radius: 4.5, label: 'Bedroom desk' },
    { id: 'bedroom_bookcase_area', spot: 'bookcase', radius: 5, label: 'Bookcase' },
  ],
  outdoor: [
    { id: 'yard_calf_pen', spot: 'coop', radius: 6, label: 'Yard animal pen' },
    { id: 'yard_path_area', spot: 'path', radius: 6, label: 'Yard path' },
    { id: 'yard_water_bowl_area', spot: 'water_bowl', radius: 5, label: 'Water bowl' },
    { id: 'yard_gate_area', spot: 'door', radius: 5, label: 'Yard door' },
  ],
  city: [
    { id: 'shop_front', spot: 'counter', radius: 6, label: 'Shop front' },
    { id: 'park_fountain_area', spot: 'bench', radius: 7, label: 'Park bench area' },
    { id: 'street_path_area', spot: 'path', radius: 6, label: 'Street path' },
  ],
  school: [
    { id: 'school_desk_area', spot: 'desk', radius: 5.5, label: 'Classroom desks' },
    { id: 'school_board_area', spot: 'board', radius: 5, label: 'Classroom board' },
    { id: 'school_gate_area', spot: 'gate', radius: 6, label: 'School gate' },
  ],
  mosque: [
    { id: 'mosque_prayer_area', spot: 'prayer_mat', radius: 6, label: 'Prayer mats' },
    { id: 'mosque_gate_area', spot: 'gate', radius: 5, label: 'Mosque gate' },
  ],
  modern_room: [
    { id: 'modern_room_centre_area', spot: 'centre', radius: 5, label: 'Room centre' },
  ],
}

function spotPos(place, spotId) {
  const spots = place.spots || {}
  if (spots[spotId]) return { ...spots[spotId] }
  const key = Object.keys(spots).find(
    (k) => k.includes(spotId) || spotId.includes(k) || k.endsWith(spotId),
  )
  if (key) return { ...spots[key] }
  const vals = Object.values(spots)
  if (vals.length) return { ...vals[0] }
  return { x: 0, y: 0, z: 0 }
}

function objectsInZone(place, centre, radius) {
  const out = []
  for (const o of place.objects || []) {
    const p = o.position || {}
    const dx = (p.x || 0) - centre.x
    const dz = (p.z || 0) - centre.z
    if (Math.hypot(dx, dz) <= radius + 0.5) out.push(o.id)
  }
  return out
}

function spotsInZone(place, centre, radius) {
  const out = []
  for (const [id, p] of Object.entries(place.spots || {})) {
    const dx = (p.x || 0) - centre.x
    const dz = (p.z || 0) - centre.z
    if (Math.hypot(dx, dz) <= radius + 0.5) out.push(id)
  }
  return out
}

const data = JSON.parse(readFileSync(agentPath, 'utf8'))
for (const place of data.places || []) {
  const presets = PRESET[place.id] || [
    {
      id: `${place.id}_centre_area`,
      spot: Object.keys(place.spots || {})[0] || 'centre',
      radius: 6,
      label: `${place.name || place.id} centre`,
    },
  ]
  const zones = []
  for (const preset of presets) {
    const centre = spotPos(place, preset.spot)
    const radius = Math.min(8, Math.max(4, preset.radius || 5.5))
    zones.push({
      id: preset.id,
      label: preset.label || preset.id,
      centre: { x: centre.x || 0, y: centre.y || 0, z: centre.z || 0 },
      radius,
      spots: spotsInZone(place, centre, radius),
      object_ids: objectsInZone(place, centre, radius),
      hint: `${preset.label || preset.id} is waiting for you!`,
    })
  }
  // Always ensure at least one zone covering most objects
  if (!zones.length) {
    zones.push({
      id: `${place.id}_main_area`,
      label: place.name || place.id,
      centre: { x: 0, y: 0, z: 0 },
      radius: 7,
      spots: Object.keys(place.spots || {}),
      object_ids: (place.objects || []).map((o) => o.id),
      hint: 'Come back to the activity area!',
    })
  }
  place.activity_zones = zones
}

data.activity_zones_version = 1
writeFileSync(agentPath, JSON.stringify(data, null, 2) + '\n')
mkdirSync(dirname(publicPath), { recursive: true })
copyFileSync(agentPath, publicPath)
console.log(
  `Added activity_zones to ${(data.places || []).length} places → ${agentPath}`,
)

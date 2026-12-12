/**
 * Validate agent fallback recipes against supported steps + place/spot mapping.
 * Run: node scripts/validate-recipes.mjs
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dir = join(root, 'agent/recipes/fallback')
const places = JSON.parse(readFileSync(join(root, 'public/worlds/places.json'), 'utf8'))
const menu = JSON.parse(readFileSync(join(root, 'agent/shared/menu.json'), 'utf8'))

const SUPPORTED = new Set([
  'go_to',
  'talk',
  'spot_the_problem',
  'choice',
  'give_item',
  'pick_up',
  'clean',
  'narrate',
  'collect',
  'sort',
  'follow',
  'timed',
  'memory',
])

const PLACE_MAP = menu.place_aliases || {}
const SPOT_MAP = menu.spot_aliases || {}

const realPlaces = new Map(places.places.map((p) => [p.place, Object.keys(p.spots || {})]))
for (const p of places.places) {
  if (p.interior && p.exterior) realPlaces.set(`${p.place}_interior`, Object.keys(p.spots || {}))
}

function mapPlace(id) {
  const key = String(id)
  if (PLACE_MAP[key]) return PLACE_MAP[key]
  const lower = key.toLowerCase()
  if (PLACE_MAP[lower]) return PLACE_MAP[lower]
  if (key === 'park' || key === 'street' || key === 'baqala' || key === 'market') return 'city'
  if (key === 'home_outside') return 'home'
  if (key === 'home_inside') return 'home'
  return key
}

function mapSpot(s) {
  const key = String(s)
  return SPOT_MAP[key] || SPOT_MAP[key.toLowerCase()] || key
}

let failed = 0
const files = readdirSync(dir).filter((f) => f.endsWith('.json'))

for (const file of files) {
  const raw = JSON.parse(readFileSync(join(dir, file), 'utf8'))
  const place = mapPlace(raw.place)
  const spots = realPlaces.get(place.replace(/_interior$/, '')) || realPlaces.get(place) || []
  const spotSet = new Set(spots)
  const issues = []

  if (!realPlaces.has(place) && !realPlaces.has(place.replace(/_interior$/, ''))) {
    issues.push(`unknown place "${raw.place}" → "${place}"`)
  }

  for (const scene of raw.scenes || []) {
    for (const ch of scene.characters || []) {
      const sp = mapSpot(ch.spot)
      if (ch.spot && ![...spotSet].some((s) => s === sp || s.includes(sp) || sp.includes(s))) {
        issues.push(`warn character spot "${ch.spot}"→"${sp}" not exact in ${place}`)
      }
    }
    for (const step of scene.steps || []) {
      if (!SUPPORTED.has(step.type)) {
        issues.push(`UNSUPPORTED step "${step.type}"`)
        failed++
      }
      if (step.spot) {
        const sp = mapSpot(step.spot)
        if (![...spotSet].some((s) => s === sp || s.includes(sp) || sp.includes(s))) {
          issues.push(`warn step spot "${step.spot}"→"${sp}" not exact in ${place}`)
        }
      }
    }
  }

  const status = issues.some((i) => i.startsWith('UNSUPPORTED') || i.startsWith('unknown'))
    ? 'FAIL'
    : 'OK'
  console.log(`${status}  ${file}  place=${raw.place}→${place}`)
  for (const i of issues) console.log(`      ${i}`)
}

console.log('\n— menu places vs places.json —')
for (const p of menu.places || []) {
  const real = realPlaces.get(p.id)
  if (!real) {
    console.log(`FAIL  menu place missing in worlds: ${p.id}`)
    failed++
    continue
  }
  const menuSpots = menu.spots?.[p.id] || []
  for (const s of menuSpots) {
    if (!real.includes(s)) {
      console.log(`FAIL  menu spot ${p.id}.${s} not in places.json`)
      failed++
    }
  }
  console.log(`OK    ${p.id} spots=[${menuSpots.join(', ')}]`)
}

if (failed) {
  console.error(`\n${failed} hard failure(s)`)
  process.exit(1)
}
console.log('\nAll fallback recipes OK; menu spots match places.json.')

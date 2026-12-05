/**
 * Validate agent_contract recipes against supported steps + place/spot mapping.
 * Run: node scripts/validate-recipes.mjs
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dir = join(root, 'agent_contract')
const places = JSON.parse(readFileSync(join(root, 'public/worlds/places.json'), 'utf8'))
const menu = JSON.parse(readFileSync(join(root, 'menu_export.json'), 'utf8'))

const SUPPORTED = new Set([
  'go_to',
  'talk',
  'spot_the_problem',
  'choice',
  'give_item',
  'pick_up',
  'clean',
  'narrate',
])

const PLACE_MAP = menu.place_aliases || {}
const SPOT_MAP = menu.spot_aliases || {}

const realPlaces = new Map(places.places.map((p) => [p.place, Object.keys(p.spots || {})]))
// virtual interiors share parent spots
for (const p of places.places) {
  if (p.interior && p.exterior) realPlaces.set(`${p.place}_interior`, Object.keys(p.spots || {}))
}

function mapPlace(id) {
  const key = String(id).toLowerCase()
  if (PLACE_MAP[key]) return PLACE_MAP[key]
  if (key === 'park' || key === 'street' || key === 'baqala' || key === 'market') return 'city'
  if (key === 'home_outside') return 'home'
  if (key === 'home_inside') return 'home_interior'
  return key
}

function mapSpot(s) {
  const key = String(s).toLowerCase()
  return SPOT_MAP[key] || key
}

let failed = 0
const files = readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'recipe_schema.json')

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
      if (![...spotSet].some((s) => s === sp || s.includes(sp) || sp.includes(s))) {
        // soft — RecipePlayer will nearest-fallback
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

// menu_export spots must exist
console.log('\n— menu_export vs places.json —')
for (const p of menu.places) {
  const real = realPlaces.get(p.id)
  if (!real) {
    console.log(`FAIL  menu place missing in worlds: ${p.id}`)
    failed++
    continue
  }
  for (const s of p.spots) {
    if (!real.includes(s)) {
      console.log(`FAIL  menu spot ${p.id}.${s} not in places.json`)
      failed++
    }
  }
  console.log(`OK    ${p.id} spots=[${p.spots.join(', ')}]`)
}

if (failed) {
  console.error(`\n${failed} hard failure(s)`)
  process.exit(1)
}
console.log('\nAll recipes have supported step types; menu_export spots are real.')

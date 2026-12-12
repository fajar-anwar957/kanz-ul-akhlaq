/**
 * sort-worlds — scan worlds/, extract archives when tools exist,
 * copy/convert usable assets into public/worlds/, update worlds.json.
 *
 * Usage: node scripts/sort-worlds.mjs
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { execSync } from 'child_process'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const worldsDir = path.join(root, 'worlds')
const outDir = path.join(root, 'public', 'worlds')
const reportPath = path.join(outDir, 'SORT_REPORT.md')

const SKIP_EXT = new Set(['.max', '.ma', '.c4d', '.skp', '.ls9', '.3ds', '.pdf', '.txt', '.md'])
const PROP_HINT = /prop|character|preview|licence|license|texture\.zip|read\s*me/i

fs.mkdirSync(outDir, { recursive: true })

function walk(dir, files = []) {
  if (!fs.existsSync(dir)) return files
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name)
    const st = fs.statSync(p)
    if (st.isDirectory()) walk(p, files)
    else files.push({ path: p, size: st.size, ext: path.extname(name).toLowerCase() })
  }
  return files
}

function guessId(name) {
  const n = name.toLowerCase()
  if (/city|street|building/.test(n)) return 'city'
  if (/kitchen/.test(n)) return 'kitchen'
  if (/school/.test(n)) return 'school'
  if (/mosque|masjid/.test(n)) return 'mosque'
  if (/bedroom|kids.?room/.test(n)) return 'bedroom'
  if (/living|cozy|cosy|modern_room|room/.test(n)) return 'cosy_room'
  if (/park|yard|outdoor/.test(n)) return 'park'
  if (/restaurant|market|shop/.test(n)) return 'market'
  if (/house|home/.test(n)) return 'home'
  return name.replace(/[^a-z0-9]+/gi, '_').toLowerCase().slice(0, 24) || 'world'
}

const inventory = walk(worldsDir)
const rows = []

function ensureUniqueId(base, used) {
  if (!used.has(base)) {
    used.add(base)
    return base
  }
  let i = 2
  while (used.has(`${base}_${i}`)) i++
  const id = `${base}_${i}`
  used.add(id)
  return id
}

const usedIds = new Set()
const worldsJsonPath = path.join(outDir, 'worlds.json')
let catalog = { worlds: [] }
if (fs.existsSync(worldsJsonPath)) {
  catalog = JSON.parse(fs.readFileSync(worldsJsonPath, 'utf8'))
  for (const w of catalog.worlds) usedIds.add(w.id)
}

// Prefer ready GLBs
for (const f of inventory) {
  const rel = path.relative(worldsDir, f.path)
  if (PROP_HINT.test(rel) && !/\.glb$/i.test(f.path)) {
    rows.push(`| \`${rel}\` | skipped | — | prop/preview/licence |`)
    continue
  }
  if (SKIP_EXT.has(f.ext)) {
    rows.push(`| \`${rel}\` | skipped | — | proprietary ${f.ext} |`)
    continue
  }
  if (f.ext === '.glb') {
    // Skip city kit prop pieces — only keep full scene GLBs
    if (/Separate_assets|One_file_assets|Billboard|Bush_|Car_|road_|Trash|Traffic|Spotlight|Signboard|Fountain|Palm_|Van\.|Graffiti_|Tiles_/i.test(rel)) {
      rows.push(`| \`${rel}\` | skipped | — | city prop piece, not a full world |`)
      continue
    }
    const base = guessId(path.basename(f.path, f.ext))
    const id = ensureUniqueId(base, usedIds)
    const dest = path.join(outDir, `${id}.glb`)
    if (!fs.existsSync(dest)) {
      fs.copyFileSync(f.path, dest)
    }
    const sizeMb = (fs.statSync(dest).size / (1024 * 1024)).toFixed(2)
    if (!catalog.worlds.some((w) => w.id === id)) {
      catalog.worlds.push({
        id,
        name: id.replace(/_/g, ' '),
        file: `${id}.glb`,
        scale: 1,
        position: { x: 0, y: 0, z: 0 },
        rotationY: 0,
        spawn: { x: 0, y: 0, z: 4 },
        camera: { mode: 'follow', distance: 8, height: 5, lookAtHeight: 1.2 },
        lighting: 'day',
        tags: [id.split('_')[0]],
      })
    }
    rows.push(`| \`${rel}\` | used directly | ${id} | ${sizeMb} MB |`)
    continue
  }
  if (f.ext === '.blend') {
    rows.push(`| \`${rel}\` | needs conversion | — | Blender not available in pipeline |`)
    continue
  }
  if (['.fbx', '.obj', '.gltf'].includes(f.ext)) {
    rows.push(`| \`${rel}\` | deferred | — | convert with Blender/obj2gltf when available |`)
    continue
  }
  if (['.zip', '.rar', '.7z'].includes(f.ext)) {
    rows.push(`| \`${rel}\` | archive | — | extract manually or install 7zip; originals kept |`)
    continue
  }
}

fs.writeFileSync(worldsJsonPath, JSON.stringify(catalog, null, 2))
const md = `# Worlds sort report\n\n| Original | Action | Final id | Notes |\n|---|---|---|---|\n${rows.join('\n')}\n`
fs.writeFileSync(reportPath, md)
console.log(`Wrote ${catalog.worlds.length} worlds → ${worldsJsonPath}`)
console.log(`Report → ${reportPath}`)

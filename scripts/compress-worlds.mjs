/**
 * Compress every world/character .glb with gltf-transform:
 * meshopt, textures ≤1024 WebP, prune unused, join/instance.
 * Originals are copied to public/worlds/_backup (and public/models/_backup).
 *
 * Run once: npm run compress-worlds
 */
import { mkdirSync, copyFileSync, existsSync, readdirSync, statSync, unlinkSync } from 'fs'
import { dirname, join, relative } from 'path'
import { fileURLToPath } from 'url'
import { spawnSync } from 'child_process'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
// Worlds only — skinned character GLBs break under meshopt/simplify bounds.
const targets = [
  join(root, 'public', 'worlds'),
]

function listGlbs(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    if (name === '_backup') continue
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) listGlbs(full, out)
    else if (name.toLowerCase().endsWith('.glb')) out.push(full)
  }
  return out
}

function backupPath(file, base) {
  const rel = relative(base, file)
  return join(base, '_backup', rel)
}

const gltf = join(root, 'node_modules', '@gltf-transform', 'cli', 'bin', 'cli.js')

const files = targets.flatMap((dir) => listGlbs(dir).map((f) => ({ file: f, base: dir })))
console.log(`Compressing ${files.length} glb files…`)

for (const { file, base } of files) {
  const bak = backupPath(file, base)
  mkdirSync(dirname(bak), { recursive: true })
  if (!existsSync(bak)) {
    copyFileSync(file, bak)
    console.log('backed up', relative(root, file))
  } else {
    // Restore from backup before re-compressing so we don't double-compress
    copyFileSync(bak, file)
  }

  const tmp = file + '.tmp.glb'
  const args = [
    gltf,
    'optimize',
    file,
    tmp,
    '--compress',
    'meshopt',
    '--texture-compress',
    'webp',
    '--texture-size',
    '1024',
    // Mild simplify keeps looks but cuts heavy interiors; join=false so
    // frustum culling still works (joined blobs hurt FPS more than they help).
    '--simplify',
    'true',
    '--simplify-ratio',
    '0.6',
    '--join',
    'false',
    '--instance',
    'true',
    '--prune',
    'true',
  ]

  const result = spawnSync(process.execPath, args, { stdio: 'inherit' })
  if (result.status !== 0) {
    console.error('FAILED', relative(root, file))
    if (existsSync(tmp)) unlinkSync(tmp)
    continue
  }

  copyFileSync(tmp, file)
  unlinkSync(tmp)

  const before = statSync(bak).size
  const after = statSync(file).size
  console.log(
    `${relative(root, file)}: ${(before / 1e6).toFixed(2)} MB → ${(after / 1e6).toFixed(2)} MB (${Math.round((after / before) * 100)}%)`,
  )
}

console.log('Done. Originals are in */_backup/')

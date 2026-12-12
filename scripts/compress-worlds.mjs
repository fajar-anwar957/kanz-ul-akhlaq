/**
 * Compress every world .glb with gltf-transform:
 * meshopt + resized textures (max 2048, 1024 for small props).
 * Originals are kept in /worlds/originals/ (gitignored).
 *
 * Run: npm run compress-worlds
 */
import { mkdirSync, copyFileSync, existsSync, readdirSync, statSync, unlinkSync } from 'fs'
import { dirname, join, relative } from 'path'
import { fileURLToPath } from 'url'
import { spawnSync } from 'child_process'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const worldsDir = join(root, 'public', 'worlds')
const originalsDir = join(root, 'worlds', 'originals')
// Legacy backup location (migrated into worlds/originals on first run)
const legacyBackup = join(worldsDir, '_backup')

function listGlbs(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    if (name === '_backup' || name === 'originals') continue
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) listGlbs(full, out)
    else if (name.toLowerCase().endsWith('.glb')) out.push(full)
  }
  return out
}

function originalPath(file) {
  const rel = relative(worldsDir, file)
  return join(originalsDir, rel)
}

function ensureOriginal(file) {
  const dest = originalPath(file)
  mkdirSync(dirname(dest), { recursive: true })
  if (existsSync(dest)) return dest

  const legacy = join(legacyBackup, relative(worldsDir, file))
  if (existsSync(legacy)) {
    copyFileSync(legacy, dest)
    return dest
  }
  // First time: current public file is the original
  copyFileSync(file, dest)
  return dest
}

const gltf = join(root, 'node_modules', '@gltf-transform', 'cli', 'bin', 'cli.js')
const files = listGlbs(worldsDir)
console.log(`Compressing ${files.length} world glb files…`)
console.log(`Originals → ${relative(root, originalsDir)}`)

const report = []

for (const file of files) {
  const original = ensureOriginal(file)
  // Always re-compress from the original so we never double-compress
  copyFileSync(original, file)

  const tmp = file + '.tmp.glb'
  const sizeHint = statSync(original).size
  const rel = relative(worldsDir, file).replace(/\\/g, '/')
  // School exteriors must stay under 6 MB — force 1024 textures
  const texSize =
    rel.startsWith('school/') || sizeHint < 2_500_000 ? '1024' : '2048'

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
    texSize,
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
    // Restore original into public on failure
    copyFileSync(original, file)
    continue
  }

  copyFileSync(tmp, file)
  unlinkSync(tmp)

  const before = statSync(original).size
  const after = statSync(file).size
  const line = `${relative(root, file)}: ${(before / 1e6).toFixed(2)} MB → ${(after / 1e6).toFixed(2)} MB (${Math.round((after / before) * 100)}%) [tex≤${texSize}]`
  console.log(line)
  report.push({ file: relative(root, file), before, after, texSize })
}

console.log('Done. Originals are in worlds/originals/')
console.log(
  'TOTAL',
  (report.reduce((s, r) => s + r.before, 0) / 1e6).toFixed(2),
  'MB →',
  (report.reduce((s, r) => s + r.after, 0) / 1e6).toFixed(2),
  'MB',
)

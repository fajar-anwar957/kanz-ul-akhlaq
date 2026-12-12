import { access, mkdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'

const here = path.dirname(fileURLToPath(import.meta.url))
const modelsDir = path.resolve(here, '../public/models')
const outDir = path.join(modelsDir, 'opt')

const names = [
  'abbu.glb',
  'ahmad.glb',
  'ammi.glb',
  'aunty_amina.glb',
  'bilal.glb',
  'billu.glb',
  'chicken.glb',
  'cow.glb',
  'dada_jan.glb',
  'dadi_jan.glb',
  'doggi.glb',
  'hamza.glb',
  'mariyam_shape.glb',
  'shamma.glb',
  'thief_animated.glb',
  'uncle_saeed.glb',
  'yusuf.glb',
  'zuzu.glb',
]

const PETS = new Set(['billu.glb', 'doggi.glb', 'chicken.glb', 'cow.glb'])

async function fileSize(file) {
  try {
    const info = await stat(file)
    return info.size
  } catch {
    return 0
  }
}

function fmt(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`${cmd} exited ${code}`))
    })
  })
}

async function needsRebuild(src, dest) {
  try {
    await access(src)
    const [srcInfo, destInfo] = await Promise.all([stat(src), stat(dest)])
    return destInfo.mtimeMs < srcInfo.mtimeMs
  } catch {
    return true
  }
}

await mkdir(outDir, { recursive: true })

let built = 0
let skipped = 0

for (const name of names) {
  const src = path.join(modelsDir, name)
  const dest = path.join(outDir, name)
  try {
    await access(src)
  } catch {
    console.log(`skip missing ${name}`)
    skipped += 1
    continue
  }

  if (!(await needsRebuild(src, dest))) {
    const srcSize = await fileSize(src)
    const destSize = await fileSize(dest)
    console.log(`up-to-date ${name}: ${fmt(srcSize)} -> ${fmt(destSize)}`)
    skipped += 1
    continue
  }

  const tex = PETS.has(name) ? 128 : 1024
  const args = [
    'gltf-transform',
    'optimize',
    src,
    dest,
    '--texture-compress',
    'webp',
    '--texture-size',
    String(tex),
    '--compress',
    'meshopt',
    '--prune',
  ]
  if (PETS.has(name)) {
    args.push('--simplify-error', '0.01')
  }

  console.log(`optimizing ${name} (textures ${tex})…`)
  await run('npx', args)
  const srcSize = await fileSize(src)
  const destSize = await fileSize(dest)
  console.log(`done ${name}: ${fmt(srcSize)} -> ${fmt(destSize)}`)
  built += 1
}

console.log(`optimize-models: built ${built}, skipped ${skipped}`)
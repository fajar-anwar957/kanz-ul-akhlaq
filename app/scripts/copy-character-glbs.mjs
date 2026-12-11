import { access, copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const srcDir = path.resolve(here, '../../public/models')
const destDir = path.resolve(here, '../public/models')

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

await mkdir(destDir, { recursive: true })
let copied = 0
for (const name of names) {
  const from = path.join(srcDir, name)
  const to = path.join(destDir, name)
  try {
    await access(from)
    await copyFile(from, to)
    copied += 1
  } catch {
    console.log(`skip ${name}`)
  }
}
console.log(`character glbs copied: ${copied}`)

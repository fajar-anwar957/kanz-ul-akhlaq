import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const publicRoot = path.join(root, 'public', 'models', 'polyhaven_story_props')
const [assetId, resolution = '1k'] = process.argv.slice(2)
const allowedResolutions = new Set(['1k', '2k', '4k', '8k'])

function usage() {
  console.error('Usage: npm run polyhaven:fetch -- <asset-id> [1k|2k|4k|8k]')
  process.exit(1)
}

function safeDestination(base, relativePath) {
  if (path.isAbsolute(relativePath)) {
    throw new Error(`Poly Haven returned an absolute file path: ${relativePath}`)
  }
  const destination = path.resolve(base, relativePath)
  const rel = path.relative(base, destination)
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error(`Poly Haven returned an invalid file path: ${relativePath}`)
  }
  return destination
}

async function fetchJson(url) {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Request failed (${response.status} ${response.statusText}): ${url}`)
  }
  return response.json()
}

async function downloadFile(base, relativePath, file) {
  const url = new URL(file.url)
  if (url.protocol !== 'https:' || url.hostname !== 'dl.polyhaven.org') {
    throw new Error(`Unexpected Poly Haven download URL: ${file.url}`)
  }
  const destination = safeDestination(base, relativePath)
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Download failed (${response.status} ${response.statusText}): ${url}`)
  }

  const contents = Buffer.from(await response.arrayBuffer())
  if (file.md5) {
    const checksum = createHash('md5').update(contents).digest('hex')
    if (checksum !== file.md5) {
      throw new Error(`Checksum mismatch for ${relativePath}`)
    }
  }

  await mkdir(path.dirname(destination), { recursive: true })
  await writeFile(destination, contents)
  console.log(`Downloaded ${path.relative(root, destination)} (${contents.length} bytes)`)
}

async function main() {
  if (!assetId || !/^[a-zA-Z0-9_-]+$/.test(assetId)) usage()
  if (!allowedResolutions.has(resolution)) {
    throw new Error(`Unsupported resolution "${resolution}". Choose 1k, 2k, 4k, or 8k.`)
  }

  const apiUrl = `https://api.polyhaven.com/files/${encodeURIComponent(assetId)}`
  const metadata = await fetchJson(apiUrl)
  const model = metadata.gltf?.[resolution]?.gltf
  if (!model) {
    const available = Object.keys(metadata.gltf || {})
    throw new Error(
      available.length
        ? `No glTF at ${resolution} for "${assetId}". Available: ${available.join(', ')}`
        : `Poly Haven asset "${assetId}" has no glTF download.`,
    )
  }

  const outputDir = path.join(publicRoot, assetId)
  const mainFile = path.posix.basename(new URL(model.url).pathname)
  if (!mainFile.endsWith('.gltf')) {
    throw new Error(`Poly Haven returned a non-glTF main file: ${mainFile}`)
  }

  const files = Object.entries(model.include || {})
  await downloadFile(outputDir, mainFile, model)
  for (const [relativePath, file] of files) {
    await downloadFile(outputDir, relativePath, file)
  }

  console.log(`Ready to load with Three.js: /models/polyhaven_story_props/${assetId}/${mainFile}`)
}

main().catch((error) => {
  console.error(`Poly Haven download failed: ${error.message}`)
  process.exitCode = 1
})

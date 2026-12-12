#!/usr/bin/env node
/**
 * List GLB/GLTF files whose materials lack base-color texture maps.
 * Usage: node scripts/scan-textures.mjs [modelsDir]
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const defaultDir = path.resolve(__dirname, '../public/models_src')

function readGltfJson(filePath) {
  const buf = fs.readFileSync(filePath)
  if (buf.readUInt32LE(0) === 0x46546c67) {
    const jsonLen = buf.readUInt32LE(12)
    const jsonStart = 20
    return JSON.parse(buf.toString('utf8', jsonStart, jsonStart + jsonLen))
  }
  return JSON.parse(buf.toString('utf8'))
}

function textureUsed(gltf, textureIndex) {
  if (textureIndex === undefined || textureIndex === null) return false
  const tex = gltf.textures?.[textureIndex]
  if (!tex) return false
  const img = gltf.images?.[tex.source]
  return Boolean(img && (img.uri || img.bufferView !== undefined))
}

function materialHasBaseMap(gltf, materialIndex) {
  const mat = gltf.materials?.[materialIndex]
  if (!mat) return false
  if (textureUsed(gltf, mat.pbrMetallicRoughness?.baseColorTexture?.index)) return true
  if (textureUsed(gltf, mat.normalTexture?.index)) return true
  if (textureUsed(gltf, mat.occlusionTexture?.index)) return true
  if (textureUsed(gltf, mat.emissiveTexture?.index)) return true
  return false
}

function scanFile(filePath) {
  const gltf = readGltfJson(filePath)
  const materials = gltf.materials ?? []
  const meshes = gltf.meshes ?? []
  const untextured = []
  const textured = []
  for (let i = 0; i < materials.length; i += 1) {
    if (materialHasBaseMap(gltf, i)) textured.push(i)
    else untextured.push(i)
  }
  const meshSummary = meshes.map((mesh, mi) => {
    const prims = mesh.primitives ?? []
    const mats = prims.map((p) => p.material ?? 0)
    const named = mesh.name || `mesh_${mi}`
    return { name: named, materials: mats }
  })
  const allUntextured = materials.length > 0 && untextured.length === materials.length
  const partial = untextured.length > 0 && textured.length > 0
  return {
    file: path.basename(filePath),
    materialCount: materials.length,
    untexturedMaterialIndices: untextured,
    texturedMaterialIndices: textured,
    meshes: meshSummary,
    status: allUntextured ? 'no_maps' : partial ? 'partial' : materials.length === 0 ? 'no_materials' : 'textured',
  }
}

function walk(dir) {
  if (!fs.existsSync(dir)) {
    console.error(`Models directory not found: ${dir}`)
    process.exit(1)
  }
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  const files = []
  for (const ent of entries) {
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) files.push(...walkFlat(full))
    else if (/\.glb$/i.test(ent.name)) files.push(full)
  }
  return files
}

function walkFlat(dir) {
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .filter((name) => /\.glb$/i.test(name))
    .map((name) => path.join(dir, name))
}

const modelsDir = process.argv[2] ? path.resolve(process.argv[2]) : defaultDir
const glbs = walk(modelsDir).sort()

if (glbs.length === 0) {
  console.log(JSON.stringify({ modelsDir, count: 0, results: [], beige: [] }, null, 2))
  process.exit(0)
}

const results = glbs.map(scanFile)
const beige = results.filter((r) => r.status === 'no_maps' || r.status === 'partial' || r.status === 'no_materials')
console.log(JSON.stringify({ modelsDir, count: results.length, beige, results }, null, 2))
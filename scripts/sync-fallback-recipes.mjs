/**
 * Copy agent/recipes/fallback/*.json into public/recipes/fallback/
 * so the game has offline backups from the single agent source of truth.
 *
 * Usage: node scripts/sync-fallback-recipes.mjs
 * Also run automatically before build/dev via package.json.
 */
import { mkdirSync, readdirSync, copyFileSync, rmSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const srcDir = join(root, 'agent/recipes/fallback')
const destDir = join(root, 'public/recipes/fallback')

mkdirSync(destDir, { recursive: true })

// Remove stale flat fallback_*.json and old contract copies if present
const recipesRoot = join(root, 'public/recipes')
if (existsSync(recipesRoot)) {
  for (const name of readdirSync(recipesRoot)) {
    if (name.startsWith('fallback_') && name.endsWith('.json')) {
      rmSync(join(recipesRoot, name), { force: true })
    }
  }
}
const contractDir = join(recipesRoot, 'contract')
if (existsSync(contractDir)) {
  rmSync(contractDir, { recursive: true, force: true })
}

const files = readdirSync(srcDir).filter((f) => f.endsWith('.json'))
for (const file of files) {
  copyFileSync(join(srcDir, file), join(destDir, file))
}

console.log(`Synced ${files.length} fallback recipes → public/recipes/fallback/`)

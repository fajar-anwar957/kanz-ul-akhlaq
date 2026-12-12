import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const appRoot = path.resolve(__dirname, '..')
const repoRoot = path.resolve(appRoot, '..')

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
}

function copyFile(from, to) {
  ensureDir(path.dirname(to))
  fs.copyFileSync(from, to)
  console.log('copied', path.relative(repoRoot, from), '->', path.relative(appRoot, to))
}

const modelSrc = path.join(repoRoot, 'public', 'models')
const modelDst = path.join(appRoot, 'public', 'models')
ensureDir(modelDst)
ensureDir(path.join(modelDst, 'anims'))

for (const name of ['bilal.glb', 'yusuf.glb', 'mariyam_shape.glb', 'billu.glb']) {
  const from = path.join(modelSrc, name)
  const to = path.join(modelDst, name)
  if (fs.existsSync(from)) copyFile(from, to)
  else if (fs.existsSync(to)) console.log('keep existing', name)
  else console.warn('missing model', name)
}

const dataDst = path.join(appRoot, 'src', 'data')
ensureDir(dataDst)
ensureDir(path.join(dataDst, 'episodes'))

const hadithFrom = path.join(repoRoot, 'agent', 'library', 'hadith_bank.json')
const hadithTo = path.join(dataDst, 'hadith_bank.json')
if (fs.existsSync(hadithFrom)) copyFile(hadithFrom, hadithTo)
else if (!fs.existsSync(hadithTo)) {
  fs.writeFileSync(hadithTo, JSON.stringify({ version: 1, status: 'empty', rules: [], entries: [] }, null, 2))
  console.log('wrote empty hadith bank')
}

const episodeSrc = path.join(repoRoot, 'agent', 'library', 'episodes')
if (fs.existsSync(episodeSrc)) {
  for (const file of fs.readdirSync(episodeSrc)) {
    if (!file.endsWith('.json')) continue
    copyFile(path.join(episodeSrc, file), path.join(dataDst, 'episodes', file))
  }
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

const agentBank = path.join(repoRoot, 'agent', 'kids', 'mission_bank.json')
const localBank = path.join(dataDst, 'mission_bank.json')
const agentBankJson = fs.existsSync(agentBank) ? readJson(agentBank) : null
const agentMissions = Array.isArray(agentBankJson) ? agentBankJson : agentBankJson?.missions
if (Array.isArray(agentMissions) && agentMissions.length >= 30) {
  copyFile(agentBank, localBank)
} else {
  console.log('keep app mission bank (agent bank missing or under 30)')
}

const agentLines = path.join(repoRoot, 'agent', 'kids', 'lines.json')
const localLines = path.join(dataDst, 'lines.json')
const linesJson = fs.existsSync(agentLines) ? readJson(agentLines) : null
const morningEn = linesJson?.morning?.en
if (Array.isArray(morningEn) && morningEn.length >= 8) {
  copyFile(agentLines, localLines)
} else {
  console.log('keep app lines.json (agent lines missing or short)')
}

const placeholder = path.join(dataDst, 'episodes', '_placeholder.json')
if (!fs.existsSync(placeholder)) {
  fs.writeFileSync(placeholder, JSON.stringify({ skip: true }, null, 2))
}

console.log('copy-models done')

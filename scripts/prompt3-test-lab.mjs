/**
 * Generate 3 Test Lab stories via the agent API (or report offline).
 * Saves tmp/prompt3-test-lab.json
 */
import { writeFileSync, mkdirSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
mkdirSync(join(root, 'tmp'), { recursive: true })
const API = (process.env.VITE_AGENT_URL || 'http://localhost:8000').replace(/\/$/, '')

const children = [
  {
    name: 'Ayaan',
    age: 10,
    hero: 'Yusuf',
    value: 'sharing',
    weak_values: ['sharing', 'patience'],
    strong_values: ['kindness'],
    goals: ['Share with Bilal', 'Listen to Ammi'],
    recent_choices: ['Kept the ball to himself'],
    interests: ['football', 'yard animals'],
    child_id: `test_lab_ayaan_${Date.now().toString(36)}`,
  },
  {
    name: 'Sara',
    age: 9,
    hero: 'Mariyam',
    value: 'respect_for_elders',
    weak_values: ['respect_for_elders', 'gratitude'],
    strong_values: ['helping'],
    goals: ['Sit with Dada Jan', 'Speak gently'],
    recent_choices: ['Ran past Dada Jan without salaam'],
    interests: ['stories', 'drawing'],
    child_id: `test_lab_sara_${Date.now().toString(36)}`,
  },
  {
    name: 'Noor',
    age: 11,
    hero: 'Mariyam',
    value: 'kindness_to_animals',
    weak_values: ['kindness_to_animals', 'helping'],
    strong_values: ['honesty'],
    goals: ['Care for the calf', 'Help in the yard'],
    recent_choices: ['Forgot to give water to the animals'],
    interests: ['cats', 'garden'],
    child_id: `test_lab_noor_${Date.now().toString(36)}`,
  },
]

async function gen(profile) {
  const res = await fetch(`${API}/review/test-lab/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  })
  if (!res.ok) {
    const t = await res.text()
    throw new Error(`${res.status} ${t.slice(0, 300)}`)
  }
  return res.json()
}

const out = []
for (const child of children) {
  console.log('Generating for', child.name, '…')
  try {
    const record = await gen(child)
    const cast =
      record.reasoning?.cast ||
      (record.recipe?.characters || []).map((c) => c.id).filter(Boolean)
    out.push({
      child: child.name,
      recipe_id: record.recipe_id,
      title: record.title,
      value: record.value,
      place: record.recipe?.place,
      cast,
      critic_score: record.critic_score,
      fallback_used: record.fallback_used,
      reasoning_prose: record.reasoning?.prose,
      why_value: record.reasoning?.why_value,
      agents: record.reasoning?.agents,
    })
    console.log(' OK', record.title, 'score', record.critic_score)
  } catch (err) {
    console.error(' FAIL', child.name, err.message)
    out.push({ child: child.name, error: String(err.message || err) })
  }
}

writeFileSync(join(root, 'tmp', 'prompt3-test-lab.json'), JSON.stringify(out, null, 2))
console.log('Wrote tmp/prompt3-test-lab.json')
const ok = out.filter((r) => r.recipe_id).length
process.exit(ok >= 1 ? 0 : 1)

/**
 * Generate 5 stories featuring school/new characters via Review API.
 * Saves to Review store + tmp/school-stories-gen.json
 */
import { writeFileSync, mkdirSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
mkdirSync(join(root, 'tmp'), { recursive: true })
const API = (process.env.VITE_AGENT_URL || 'http://localhost:8000').replace(/\/$/, '')

const profiles = [
  {
    name: 'Hassan',
    age: 10,
    hero: 'Yusuf',
    value: 'honesty',
    weak_values: ['honesty'],
    strong_values: ['kindness'],
    goals: ['Tell Professor Aslam the truth', 'Help Bilal at school'],
    recent_choices: ['Hid a broken jar'],
    interests: ['science', 'school'],
    situation: 'Science day jar tip at school with Professor Aslam',
  },
  {
    name: 'Layla',
    age: 9,
    hero: 'Mariyam',
    value: 'honesty',
    weak_values: ['honesty'],
    strong_values: ['kindness'],
    goals: ['Talk to Shamma', 'Tell Teacher Amina gently'],
    recent_choices: ['Saw Shamma copy homework'],
    interests: ['school', 'drawing'],
    situation: 'Shamma copies homework in the classroom',
  },
  {
    name: 'Omar',
    age: 10,
    hero: 'Yusuf',
    value: 'kindness_to_animals',
    weak_values: ['kindness_to_animals', 'patience'],
    strong_values: ['helping'],
    goals: ['Help Billu down', 'Ask Dadi Jan'],
    recent_choices: ['Rushed past Billu stuck high up'],
    interests: ['cats', 'home'],
    situation: 'Billu stuck on the living room bookcase',
  },
  {
    name: 'Noor',
    age: 10,
    hero: 'Yusuf',
    value: 'honesty',
    weak_values: ['honesty'],
    strong_values: ['respect_for_elders'],
    goals: ['Tell Uncle Saeed about the extra change'],
    recent_choices: ['Kept too much change once'],
    interests: ['shops', 'city'],
    situation: 'Uncle Saeed gives too much change at his shop',
  },
  {
    name: 'Zain',
    age: 11,
    hero: 'Yusuf',
    value: 'staying_safe',
    weak_values: ['staying_safe'],
    strong_values: ['honesty'],
    goals: ['Tell Uncle Saeed about the masked stranger'],
    recent_choices: ['Wanted to follow a stranger'],
    interests: ['city walks'],
    situation: 'Masked man near Uncle Saeed shop — tell an adult',
  },
]

async function gen(profile) {
  const child_id = `school_gen_${profile.name.toLowerCase()}_${Date.now().toString(36)}`
  const res = await fetch(`${API}/review/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      hero: profile.hero,
      value: profile.value,
      child_id,
      test_profile: { ...profile, child_id },
    }),
  })
  if (!res.ok) {
    throw new Error(`${res.status} ${(await res.text()).slice(0, 400)}`)
  }
  return res.json()
}

const out = []
for (const child of profiles) {
  console.log('Generating for', child.name, '…')
  try {
    const record = await gen(child)
    out.push({
      child: child.name,
      recipe_id: record.recipe_id,
      title: record.title,
      value: record.value,
      place: record.recipe?.place,
      critic_score: record.critic_score,
      fallback_used: record.fallback_used,
      reasoning: record.reasoning,
      world_problems: record.world_problems || record.validator_problems,
    })
    console.log(' OK', record.title, 'score', record.critic_score, 'fallback', record.fallback_used)
  } catch (err) {
    console.error(' FAIL', child.name, err.message)
    out.push({ child: child.name, error: String(err.message || err) })
  }
}

writeFileSync(join(root, 'tmp', 'school-stories-gen.json'), JSON.stringify(out, null, 2))
console.log('Wrote tmp/school-stories-gen.json')
const ok = out.filter((r) => r.recipe_id).length
process.exit(ok >= 3 ? 0 : 1)

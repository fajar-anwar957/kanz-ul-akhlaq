/**
 * Play one Test Lab recipe with voice on (Playwright). Screenshot + report.
 */
import { chromium } from 'playwright'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
mkdirSync(join(root, 'tmp'), { recursive: true })
const labPath = join(root, 'tmp', 'prompt3-test-lab.json')
if (!existsSync(labPath)) {
  console.error('missing tmp/prompt3-test-lab.json')
  process.exit(1)
}
const lab = JSON.parse(readFileSync(labPath, 'utf8'))
const pick = lab.find((r) => r.recipe_id && !r.fallback_used) || lab.find((r) => r.recipe_id)
if (!pick?.recipe_id) {
  console.error('no recipe id')
  process.exit(1)
}

const url = process.env.WALK_TEST_URL || 'http://localhost:5173/'
const browser = await chromium
  .launch({
    channel: 'chrome',
    headless: true,
    args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist'],
  })
  .catch(() =>
    chromium.launch({ headless: true, args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist'] }),
  )

const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
await page.goto(`${url}?recipe=${encodeURIComponent(pick.recipe_id)}`, {
  waitUntil: 'domcontentloaded',
  timeout: 25_000,
})
await page.waitForFunction(() => window.__test?.ready?.(), null, { timeout: 45_000 })
await page.evaluate(() => {
  localStorage.setItem('kanz_tutorial_done_v1', JSON.stringify({ yusuf: true, mariyam: true }))
  localStorage.setItem(
    'kanz_settings_v1',
    JSON.stringify({
      walkSpeedMult: 1,
      runSpeedMult: 1,
      cameraDistance: 0.55,
      lookSensitivity: 0.55,
      invertY: false,
      sfxVolume: 0.8,
      voiceEnabled: true,
      voiceVolume: 0.9,
    }),
  )
  document.querySelector('#btn-intro-skip')?.click()
})
await page.waitForTimeout(500)
await page.evaluate(() => {
  document.querySelector('#btn-intro-skip')?.click()
  // Force a dialogue line through UI if recipe already showing
  window.speechSynthesis?.getVoices?.()
})

// Wait for HUD / dialogue
await page.waitForTimeout(4000)
const spoken = await page.evaluate(() => {
  const dlg = document.querySelector('#dialogue:not(.hidden)')
  const text = document.querySelector('#dialogue-text')?.textContent || ''
  const name = document.querySelector('#dialogue-name')?.textContent || ''
  const task = document.querySelector('#hud-task')?.textContent || ''
  const speaking = window.speechSynthesis?.speaking === true
  const pending = window.speechSynthesis?.pending === true
  return { hasDialogue: !!dlg, text, name, task, speaking, pending, voices: window.speechSynthesis?.getVoices?.()?.length || 0 }
})

await page.screenshot({ path: join(root, 'tmp', 'prompt3-voice-play.png') })
const report = { recipe_id: pick.recipe_id, title: pick.title, spoken }
writeFileSync(join(root, 'tmp', 'prompt3-voice-smoke.json'), JSON.stringify(report, null, 2))
console.log(JSON.stringify(report, null, 2))
await browser.close()
process.exit(spoken.task || spoken.text ? 0 : 1)

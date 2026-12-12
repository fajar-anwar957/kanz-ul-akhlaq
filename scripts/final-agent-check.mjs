/**
 * Final check: spawn vite, play 2 agent recipes with inspector, capture screenshots.
 */
import { chromium } from 'playwright'
import { spawn } from 'child_process'
import { mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'

const ROOT = process.cwd()
const PORT = process.env.GAME_PORT || '5185'
const BASE = `http://127.0.0.1:${PORT}`
const ids = process.argv.slice(2)
if (ids.length < 2) {
  console.error('Usage: node scripts/final-agent-check.mjs <recipeId1> <recipeId2>')
  process.exit(1)
}

mkdirSync(join(ROOT, 'tmp'), { recursive: true })

const vite = spawn(
  `npx vite --host 127.0.0.1 --port ${PORT} --strictPort`,
  { cwd: ROOT, shell: true, stdio: 'ignore' },
)

async function waitHttp(url, tries = 80) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url)
      if (r.ok || r.status === 404) return
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 400))
  }
  throw new Error(`server not up: ${url}`)
}

await waitHttp(BASE)

async function waitReady(page) {
  await page.waitForFunction(() => window.__test?.ready?.(), null, { timeout: 90000 })
}

async function playOne(page, recipeId, shotName) {
  const url = `${BASE}/?test=1&recipe=${encodeURIComponent(recipeId)}&inspector=1`
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await waitReady(page)
  await page.evaluate(() => {
    localStorage.setItem('kanz_tutorial_done_v1', JSON.stringify({ yusuf: true, mariyam: true }))
    window.__test.setDrive(true)
  })
  await page.evaluate(() => window.__test.finishIntro())
  // Wait for loading / recipe start + zone ring
  await page.waitForTimeout(3500)
  for (let i = 0; i < 100; i++) {
    const done = await page.evaluate(() => {
      const loading = document.querySelector('#loading, .loading, .loading-screen')
      const hidden =
        !loading || loading.classList.contains('hidden') || loading.style.display === 'none'
      return hidden
    })
    if (done) break
    await page.waitForTimeout(400)
  }
  await page.waitForTimeout(1500)
  // Ensure inspector open
  const open = await page.evaluate(() => {
    const el = document.querySelector('#agent-inspector')
    return !!(el && !el.classList.contains('hidden'))
  })
  if (!open) await page.keyboard.press('i')
  await page.waitForTimeout(400)
  for (let i = 0; i < 80; i++) {
    await page.evaluate(() => window.__test.step(2, true))
    await page.waitForTimeout(20)
  }
  // Walk toward zone / interact
  for (let i = 0; i < 12; i++) {
    await page.evaluate(() => {
      window.__test.setAxis?.(0.2, -0.6)
      window.__test.step(6, true)
      window.__test.setAxis?.(0, 0)
      window.__test.trySit?.()
    })
    await page.waitForTimeout(50)
  }
  const probe = await page.evaluate(() => {
    const insp = document.querySelector('#agent-inspector')
    const badge = document.querySelector('#agent-status')
    return {
      inspectorHtml: insp?.innerText?.slice(0, 900) || '',
      inspectorOpen: !!(insp && !insp.classList.contains('hidden')),
      badge: badge?.textContent || '',
      badgeClass: badge?.className || '',
    }
  })
  await page.screenshot({ path: join(ROOT, 'tmp', shotName), fullPage: false })
  return { recipeId, probe }
}

let results = []
try {
  const browser = await chromium
    .launch({ channel: 'chrome', headless: true, args: ['--use-gl=swiftshader'] })
    .catch(() => chromium.launch({ headless: true, args: ['--use-gl=swiftshader'] }))
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  results.push(await playOne(page, ids[0], 'inspector.png'))
  results.push(await playOne(page, ids[1], 'zone.png'))
  await browser.close()
} finally {
  vite.kill()
}

writeFileSync(join(ROOT, 'tmp', 'final-agent-check.json'), JSON.stringify(results, null, 2))
console.log(JSON.stringify(results, null, 2))

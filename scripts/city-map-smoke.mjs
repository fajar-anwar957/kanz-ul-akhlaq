/**
 * Smoke: intro skip → hero → city map loads with stickers (Playwright headless).
 * Hard 60s timeout. Screenshots → tmp/
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'tmp')
mkdirSync(outDir, { recursive: true })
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
const t0 = Date.now()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25_000 })
await page.waitForFunction(() => window.__test?.ready?.(), null, { timeout: 40_000 })

// Force tutorial done so we land on city map
await page.evaluate(() => {
  localStorage.setItem('kanz_tutorial_done_v1', JSON.stringify({ yusuf: true, mariyam: true }))
  document.querySelector('#btn-intro-skip')?.click()
})
await page.waitForTimeout(400)
await page.evaluate(() => document.querySelector('#btn-intro-skip')?.click())
await page.waitForTimeout(300)

// Menu → Play → hero
const play = page.locator('#btn-menu-play')
if (await play.isVisible().catch(() => false)) {
  await play.click()
}
await page.waitForTimeout(200)
const hero = page.locator('#btn-hero-yusuf')
if (await hero.isVisible().catch(() => false)) {
  await hero.click()
}

const mapReady = await Promise.race([
  page.waitForSelector('#city-map-overlay:not(.hidden)', { timeout: 55_000 }).then(() => true),
  page.waitForTimeout(55_000).then(() => false),
])

await page.waitForTimeout(1500)
await page.screenshot({ path: join(outDir, 'city-map-home.png') })

const info = await page.evaluate(() => {
  const overlay = document.querySelector('#city-map-overlay')
  const stickers = [...document.querySelectorAll('.city-sticker')].map((el) => ({
    place: el.getAttribute('data-place'),
    locked: el.classList.contains('locked'),
    label: el.querySelector('.city-sticker-label')?.textContent,
  }))
  return {
    overlayVisible: !!overlay && !overlay.classList.contains('hidden'),
    stickerCount: stickers.length,
    stickers,
    hasStory: !!document.querySelector('.city-sticker.story'),
  }
})

const report = {
  ok: mapReady && info.overlayVisible && info.stickerCount >= 5,
  mapReady,
  elapsedMs: Date.now() - t0,
  info,
  errors: errors.slice(0, 10),
}
writeFileSync(join(outDir, 'city-map-smoke.json'), JSON.stringify(report, null, 2))
console.log(JSON.stringify(report, null, 2))
await browser.close()
process.exit(report.ok ? 0 : 1)

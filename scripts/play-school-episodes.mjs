/**
 * Play 2 example episodes (one school) from start via Playwright + __test.
 */
import { mkdirSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { spawn } from 'child_process'
import { chromium } from 'playwright'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'tmp', 'episode-play')
mkdirSync(outDir, { recursive: true })

const EPISODES = [
  { file: 'honesty_school_science.json', label: 'school-science' },
  { file: 'honesty_change.json', label: 'uncle-change' },
]

function startPreview() {
  const child = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', '5180', '--strictPort'], {
    cwd: root,
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout.on('data', (d) => process.stdout.write(`[vite] ${d}`))
  child.stderr.on('data', (d) => process.stderr.write(`[vite] ${d}`))
  return child
}

async function waitHttp(url, ms = 60_000) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    try {
      const res = await fetch(url)
      if (res.ok || res.status === 404) return
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 400))
  }
  throw new Error(`Server not reachable: ${url}`)
}

async function main() {
  const vite = startPreview()
  try {
    await waitHttp('http://127.0.0.1:5180/')
  } catch (err) {
    vite.kill()
    throw err
  }

  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--use-gl=swiftshader'],
  })
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const results = []

  try {
    for (const ep of EPISODES) {
      await page.goto('http://127.0.0.1:5180/?test=1', { waitUntil: 'domcontentloaded', timeout: 60_000 })
      await page.waitForFunction(() => window.__test?.ready?.(), null, { timeout: 60_000 })
      await page.evaluate(() => {
        window.__test.finishIntro()
        window.__test.setDrive(true)
      })
      const start = await page.evaluate(async (file) => {
        const id = file.replace(/\.json$/, '')
        return window.__test.playRecipe(id)
      }, ep.file)
      // Advance physics / recipe a bit
      for (let i = 0; i < 40; i++) {
        await page.evaluate(() => window.__test.step(3))
        await page.waitForTimeout(50)
      }
      await page.screenshot({ path: join(outDir, `${ep.label}.png`) })
      results.push({ ...ep, start })
      console.log(ep.label, start)
    }
  } finally {
    await browser.close()
    vite.kill()
  }
  console.log(JSON.stringify(results, null, 2))
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})

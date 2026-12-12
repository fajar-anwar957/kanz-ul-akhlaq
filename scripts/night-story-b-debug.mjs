import { spawn } from 'child_process'
import { chromium } from 'playwright'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 5182
const BASE = `http://127.0.0.1:${PORT}`

function startVite() {
  return spawn('npx', ['vite', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
    cwd: root,
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

async function waitHttp(url, ms = 60_000) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    try {
      const res = await fetch(url)
      if (res.ok || res.status === 404) return
    } catch {}
    await new Promise((r) => setTimeout(r, 400))
  }
  throw new Error('no server')
}

const vite = startVite()
await waitHttp(BASE + '/')
const browser = await chromium.launch({
  headless: true,
  args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist'],
})
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
const logs = []
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`))
page.on('pageerror', (e) => logs.push(`[pageerror] ${e}`))

await page.goto(`${BASE}/?test=1`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
await page.waitForFunction(() => window.__test?.ready?.(), null, { timeout: 60_000 })
await page.evaluate(() => {
  window.__test.finishIntro()
  window.__test.setDrive(true)
})

const probe = await page.evaluate(async () => {
  const out = {
    hasPlayEpisode: typeof window.__test?.playEpisode,
    hasStoryPhase: typeof window.__test?.storyPhase,
    phaseBefore: window.__test?.storyPhase?.() ?? null,
  }
  try {
    const p = window.__test.playEpisode('/test_episodes/pencil.json')
    // race 20s
    const result = await Promise.race([
      p.then((r) => ({ settled: true, r })),
      new Promise((resolve) => setTimeout(() => resolve({ settled: false, phase: window.__test?.storyPhase?.() }), 20000)),
    ])
    out.result = result
    out.phaseAfter = window.__test?.storyPhase?.() ?? null
  } catch (e) {
    out.error = String(e)
  }
  return out
})

console.log(JSON.stringify({ probe, logs: logs.slice(-40) }, null, 2))
await browser.close()
vite.kill()

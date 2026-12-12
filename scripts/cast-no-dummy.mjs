/**
 * Proof: no capsule/cylinder dummy characters in any place.
 *   node scripts/cast-no-dummy.mjs
 */
import { mkdirSync, writeFileSync, readFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { spawn } from 'child_process'
import { chromium } from 'playwright'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'tmp')
mkdirSync(outDir, { recursive: true })

const PORT = 5182
const BASE = `http://127.0.0.1:${PORT}`
const PLACES = [
  'home',
  'home_interior',
  'kitchen',
  'bedroom',
  'outdoor',
  'city',
  'school',
  'school_interior',
  'mosque',
  'mosque_interior',
]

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
  throw new Error(`Server not reachable: ${url}`)
}

async function shot(page, filePath) {
  try {
    const client = await page.context().newCDPSession(page)
    const { data } = await client.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    })
    writeFileSync(filePath, Buffer.from(data, 'base64'))
    await client.detach().catch(() => {})
  } catch {
    await page.screenshot({ path: filePath, timeout: 8_000 }).catch(() => {})
  }
}

async function main() {
  const report = {
    startedAt: new Date().toISOString(),
    places: [],
    needsModels: ['Ammi', 'Abbu', 'Dada Jan', 'Dadi Jan', 'Ali'],
    ok: false,
  }

  // Prefer existing server; otherwise start one
  let vite = null
  try {
    await waitHttp(BASE + '/', 3_000)
  } catch {
    vite = startVite()
    await waitHttp(BASE + '/')
  }

  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist'],
  })
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  page.setDefaultTimeout(60_000)

  try {
    await page.goto(`${BASE}/?test=1`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await page.waitForFunction(() => window.__test?.ready?.(), null, { timeout: 60_000 })
    await page.evaluate(() => {
      window.__test.finishIntro()
      window.__test.setDrive(true)
    })
    await page.evaluate(async () => {
      await window.__test.beginAdventure('yusuf')
    })

    for (const place of PLACES) {
      console.log('place', place)
      await page.evaluate(async (p) => {
        await window.__test.goToArea(p)
      }, place)
      // Let living world spawn
      for (let i = 0; i < 45; i++) {
        await page.evaluate(() => window.__test.step(2, true))
      }
      await new Promise((r) => setTimeout(r, 800))
      const probe = await page.evaluate(() => window.__test.capsuleProbe?.() || { capsuleCount: -1 })
      const file = join(outDir, `cast_${place}.png`)
      await shot(page, file)
      report.places.push({
        place,
        screenshot: `tmp/cast_${place}.png`,
        capsuleCount: probe.capsuleCount,
        livingIds: probe.livingIds || [],
        hits: probe.hits || [],
      })
      console.log(place, 'capsules', probe.capsuleCount, 'living', probe.livingIds)
    }

    report.ok = report.places.every((p) => p.capsuleCount === 0)
    report.finishedAt = new Date().toISOString()
  } finally {
    await browser.close().catch(() => {})
    if (vite) vite.kill()
  }

  // Append / refresh NIGHT_REPORT_B cast section
  const mdPath = join(outDir, 'NIGHT_REPORT_B.md')
  let existing = ''
  try {
    existing = readFileSync(mdPath, 'utf8')
  } catch {
    existing = '# Night Report B — Story Player\n\n'
  }
  // Strip prior cast section if present
  existing = existing.replace(/\n## Cast \/ no-dummy proof[\s\S]*$/m, '\n')
  const castMd = [
    '',
    '## Cast / no-dummy proof',
    '',
    `OK (zero capsules): ${report.ok}`,
    '',
    '### Screenshots',
    ...report.places.map(
      (p) =>
        `- \`${p.screenshot}\` — capsules=${p.capsuleCount}; living=[${(p.livingIds || []).join(', ')}]`,
    ),
    '',
    '### Characters that still need a model',
    ...report.needsModels.map((n) => `- **${n}** — not spawned (no capsule fallback)`),
    '',
    '### Notes',
    '- Capsule/cylinder dummy figures are banned in `softCharacter` / `npcActor` / `livingWorld`.',
    '- Ambient cast only uses real GLBs; Ammi/Abbu/Dada Jan/Dadi Jan/Ali are omitted until models exist.',
    '- Duplicate character ids are skipped in a scene.',
    '',
  ].join('\n')
  writeFileSync(mdPath, existing.trimEnd() + '\n' + castMd, 'utf8')
  writeFileSync(join(outDir, 'cast_no_dummy.json'), JSON.stringify(report, null, 2), 'utf8')
  console.log(JSON.stringify(report, null, 2))
  if (!report.ok) process.exit(1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})

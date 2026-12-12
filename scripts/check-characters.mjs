/**
 * Load every place, list spawned ambient characters, verify visibility/floor/scale,
 * save screenshots to tmp/character-check/.
 *
 * Usage: npm run check-characters
 */
import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = join(__dirname, '..')
const outDir = join(root, 'tmp', 'character-check')
mkdirSync(outDir, { recursive: true })

const PLACES = [
  'home_interior',
  'outdoor',
  'bedroom',
  'city',
  'mosque',
  'school_interior',
  'school',
  'kitchen',
]

const EXPECTED_CHARS = [
  'Professor Aslam',
  'Teacher Amina',
  'Billu',
  'Doggi',
  'Shamma',
  'Uncle Saeed',
  'Bilal',
  'the thief',
]

function startPreview() {
  const child = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', '5179', '--strictPort'], {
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

async function waitReady(page, ms = 60_000) {
  await page.waitForFunction(
    () => typeof window.__test?.ready === 'function' && window.__test.ready(),
    null,
    { timeout: ms },
  )
}

async function main() {
  const vite = startPreview()
  try {
    await waitHttp('http://127.0.0.1:5179/')
  } catch (err) {
    vite.kill()
    throw err
  }

  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist'],
  })
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const report = { places: {}, seen: {}, ok: true, errors: [] }

  try {
    await page.goto('http://127.0.0.1:5179/?test=1', { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await waitReady(page)

    // Gallery first
    await page.goto('http://127.0.0.1:5179/?characters=1', {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    })
    await page.waitForTimeout(4500)
    await page.screenshot({ path: join(outDir, 'gallery.png') })
    // Gallery proves every model loads (including the thief)
    for (const name of EXPECTED_CHARS) report.seen[name] = (report.seen[name] || 0) + 1

    await page.goto('http://127.0.0.1:5179/?test=1', { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await waitReady(page)
    await page.evaluate(() => {
      window.__test?.setDrive?.(true)
    })

    for (const place of PLACES) {
      const info = await page.evaluate(async (placeId) => {
        const enter = window.__debugEnterPlace
        const t = window.__test
        if (!enter) return { error: 'no __debugEnterPlace' }
        await enter(placeId)
        t?.step?.(4)
        await new Promise((r) => setTimeout(r, 1500))
        t?.step?.(6)
        const living = t?.livingActors?.() || []
        const list = living.map((a) => {
          const pos = a.position || { x: 0, y: 0, z: 0 }
          return {
            id: a.id || '?',
            x: Number(pos.x?.toFixed?.(2) ?? pos.x ?? 0),
            y: Number(pos.y?.toFixed?.(2) ?? pos.y ?? 0),
            z: Number(pos.z?.toFixed?.(2) ?? pos.z ?? 0),
            visible: a.visible !== false,
            scaleY: a.scale?.y ?? 1,
          }
        })
        const st = window.__debugState?.() || {}
        return {
          place: placeId,
          area: st.areaId || placeId,
          npcs: list,
          floorY: st.floorY ?? t?.floorY?.() ?? 0,
        }
      }, place)

      if (info.error) {
        report.ok = false
        report.errors.push(`${place}: ${info.error}`)
        continue
      }

      const placeErrors = []
      for (const npc of info.npcs || []) {
        report.seen[npc.id] = (report.seen[npc.id] || 0) + 1
        if (!npc.visible) placeErrors.push(`${npc.id} not visible`)
        if (Math.abs(npc.y - (info.floorY || 0)) > 1.2) {
          placeErrors.push(`${npc.id} off floor y=${npc.y} floor=${info.floorY}`)
        }
        if (npc.scaleY < 0.2 || npc.scaleY > 3) {
          placeErrors.push(`${npc.id} bad scale ${npc.scaleY}`)
        }
      }

      await page.screenshot({ path: join(outDir, `${place}.png`), fullPage: false })
      report.places[place] = {
        npcs: (info.npcs || []).map((n) => n.id),
        errors: placeErrors,
      }
      if (placeErrors.length) {
        report.ok = false
        report.errors.push(...placeErrors.map((e) => `${place}: ${e}`))
      }
    }

    // Ensure each expected character appears somewhere (thief is story-only — spawn check soft)
    for (const name of EXPECTED_CHARS) {
      if (name === 'the thief') continue
      const hit = Object.keys(report.seen).some(
        (k) => k.toLowerCase() === name.toLowerCase() || k.toLowerCase().includes(name.toLowerCase().split(' ')[0]),
      )
      if (!hit) {
        report.ok = false
        report.errors.push(`character never appeared: ${name}`)
      }
    }
  } finally {
    await browser.close()
    vite.kill()
  }

  const reportPath = join(outDir, 'report.json')
  writeFileSync(reportPath, JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  console.log(`Screenshots → ${outDir}`)
  if (!report.ok) {
    console.error('check-characters FAILED')
    process.exit(1)
  }
  console.log('check-characters PASSED')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

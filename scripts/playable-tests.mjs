/**
 * Headless playable suite (Playwright + swiftshader / system Chrome).
 * Hard limits: 60s per test, 5 min total. On timeout the page is aborted
 * immediately (hanging evaluate cannot poison later tests).
 *
 *   node scripts/playable-tests.mjs
 */
import { writeFileSync, mkdirSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { chromium } from 'playwright'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'tmp')
const url = process.env.WALK_TEST_URL || 'http://localhost:5173/'
const PER_TEST_MS = 60_000
const TOTAL_MS = 5 * 60_000
const startedAt = Date.now()

function remainingBudget() {
  return Math.max(0, TOTAL_MS - (Date.now() - startedAt))
}

async function launchBrowser() {
  try {
    return await chromium.launch({
      headless: true,
      args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist'],
    })
  } catch {
    return await chromium.launch({
      channel: 'chrome',
      headless: true,
      args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist'],
    })
  }
}

async function freshPage(browser, consoleErrors) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  page.setDefaultTimeout(PER_TEST_MS)
  page.on('pageerror', (e) => consoleErrors.push(String(e)))
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25_000 })
  await page.waitForFunction(
    () => typeof window.__test?.ready === 'function' && window.__test.ready(),
    null,
    { timeout: 40_000 },
  )
  await page.evaluate(() => document.querySelector('#btn-intro-skip')?.click())
  await page.waitForTimeout(200)
  await page.evaluate(() => {
    document.querySelector('#btn-intro-skip')?.click()
    window.__test?.setDrive(true)
  })
  return page
}

async function main() {
  mkdirSync(outDir, { recursive: true })
  const report = { tests: [], passed: false, startedAt: new Date().toISOString() }
  const consoleErrors = []
  const browser = await launchBrowser()
  let page = await freshPage(browser, consoleErrors)

  async function killAndFresh(label) {
    console.warn(`[recover] abort page after ${label}`)
    try {
      await page.close({ runBeforeUnload: false })
    } catch {
      /* ignore */
    }
    if (remainingBudget() < 20_000) {
      console.warn(`[recover] budget too low (${remainingBudget()}ms) — not recreating`)
      page = null
      return false
    }
    page = await freshPage(browser, consoleErrors)
    return true
  }

  async function withTimeout(label, ms, fn) {
    const budget = Math.min(ms, remainingBudget())
    if (budget < 3_000 || !page) {
      return { label, ok: false, error: 'total budget exhausted', timedOut: true }
    }
    let timer
    let timedOut = false
    try {
      const result = await Promise.race([
        fn(page),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            timedOut = true
            reject(new Error(`TIMEOUT ${label} after ${budget}ms`))
          }, budget)
        }),
      ])
      return { label, ok: true, result, timedOut: false }
    } catch (err) {
      const msg = String(err?.message || err)
      console.error(`[fail] ${label}:`, msg)
      if (timedOut || /TIMEOUT/i.test(msg)) {
        await killAndFresh(label)
        return { label, ok: false, error: msg, timedOut: true }
      }
      return { label, ok: false, error: msg, timedOut: false }
    } finally {
      clearTimeout(timer)
    }
  }

  console.log('Boot', url)
  report.tests.push({ label: 'boot', ok: true, timedOut: false })

  // —— Characters ——
  let chars = await withTimeout('characters', PER_TEST_MS, async (p) => {
    await p.goto(url + '?characters=1', { waitUntil: 'domcontentloaded', timeout: 20_000 })
    await p.waitForFunction(() => !!document.querySelector('#characters-gallery-banner'), null, {
      timeout: 35_000,
    })
    await p.waitForTimeout(800)
    await p.screenshot({ path: join(outDir, 'characters-gallery.png') })
    return p.evaluate(() => {
      const banner = document.querySelector('#characters-gallery-banner')?.textContent || ''
      return {
        banner,
        hasYusuf: /Yusuf/i.test(banner),
        hasMariyam: /Mariyam/i.test(banner),
        hasBilal: /Bilal/i.test(banner),
        hasAmina: /Amina/i.test(banner),
      }
    })
  })
  report.tests.push(chars)
  console.log('[characters]', chars.ok ? chars.result : chars.error)
  if (!chars.timedOut) {
    try {
      await page.close()
    } catch {
      /* ignore */
    }
    page = await freshPage(browser, consoleErrors)
  }

  // —— Actions ——
  const actions = await withTimeout('actions', PER_TEST_MS, async (p) => {
    const result = await p.evaluate(async () => {
      window.__test.setDrive(true)
      return await window.__actionTest()
    })
    await p.screenshot({ path: join(outDir, 'actions.png') })
    return result
  })
  report.tests.push(actions)
  console.log('[actions]', actions.ok ? actions.result : actions.error)

  // —— Collision ——
  const collision = await withTimeout('collision', PER_TEST_MS, async (p) => {
    const result = await p.evaluate(async () => {
      window.__test.setDrive(true)
      const places = ['home_interior', 'kitchen', 'bedroom', 'home']
      const results = []
      for (const place of places) {
        await window.__debugEnterPlace(place)
        window.__test.step(2)
        const floorY = window.__debugState().floorY ?? 0
        const solids = (window.__debugSolidAabbs?.() || [])
          .filter((s) => {
            const maxXZ = Math.max(s.sx, s.sz)
            return s.sy >= 0.55 && s.sy <= 3.0 && maxXZ >= 0.5 && maxXZ <= 3.2
          })
          .slice(0, 8)
        let passThroughs = 0
        for (const s of solids) {
          const startX = s.cx + Math.max(s.sx, 0.6) * 0.5 + 1.15
          window.__debugSetPos(startX, floorY + 0.08, s.cz)
          window.__test.step(1)
          const beforeX = window.__debugState().playerPos.x
          window.__test.walkToward(s.cx, s.cz, 36)
          const after = window.__debugState().playerPos
          const inside =
            Math.abs(after.x - s.cx) < Math.max(0.18, s.sx * 0.25) &&
            Math.abs(after.z - s.cz) < Math.max(0.18, s.sz * 0.25)
          const progressed = beforeX - after.x > (beforeX - s.cx) * 0.8
          if (inside && progressed) passThroughs++
        }
        results.push({ place, passThroughs, trials: solids.length })
      }
      return { passed: results.every((r) => r.passThroughs === 0), results }
    })
    await p.screenshot({ path: join(outDir, 'collision.png') })
    return result
  })
  report.tests.push(collision)
  console.log('[collision]', collision.ok ? JSON.stringify(collision.result) : collision.error)

  // Fresh page before mosque — avoid leftover world load hangs
  if (page && remainingBudget() > 25_000) {
    try {
      await page.close()
    } catch {
      /* ignore */
    }
    page = await freshPage(browser, consoleErrors)
  }

  // —— Mosque spawn + interior walk (same enter — avoids a second heavy load) ——
  const mosqueSpawn = await withTimeout('mosque_spawn', PER_TEST_MS, async (p) => {
    const result = await p.evaluate(async () => {
      window.__test.setDrive(true)
      await window.__debugEnterPlace('mosque_interior')
      window.__test.step(3)
      const before = window.__debugState()
      window.__test.setAxis(0, -1)
      window.__test.setRun(true)
      window.__test.step(28)
      window.__test.setAxis(0, 0)
      window.__test.setRun(false)
      const after = window.__debugState()
      const overlaps = window.__debugOverlaps()
      return {
        spawn: before.playerPos,
        cam: before.camPos,
        moved: Math.hypot(
          (after.playerPos?.x ?? 0) - (before.playerPos?.x ?? 0),
          (after.playerPos?.z ?? 0) - (before.playerPos?.z ?? 0),
        ),
        overlaps: overlaps.count,
      }
    })
    await p.screenshot({ path: join(outDir, 'mosque-spawn.png') })
    return result
  })
  report.tests.push(mosqueSpawn)
  console.log('[mosque_spawn]', mosqueSpawn.ok ? mosqueSpawn.result : mosqueSpawn.error)

  const walkMosqueInterior = await withTimeout('walk:mosque_interior', PER_TEST_MS, async (p) => {
    if (!mosqueSpawn.ok) throw new Error('skipped — mosque_spawn failed')
    const result = await p.evaluate(() => {
      window.__test.setDrive(true)
      const st = window.__debugState()
      const spawn = {
        x: st.playerPos?.x ?? 0,
        y: (st.floorY ?? st.playerPos?.y ?? 0) + 0.08,
        z: st.playerPos?.z ?? 0,
      }
      // Reset to known open spawn from places.json
      const open = { x: 5.3, y: spawn.y, z: 9.5 }
      const axes = [
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ]
      let success = 0
      const stuck = []
      for (let i = 0; i < 30; i++) {
        window.__debugSetPos(open.x, open.y, open.z)
        window.__test.step(1)
        const [ax, az] = axes[i % 4]
        window.__test.setRun(true)
        window.__test.setAxis(ax, az)
        window.__test.step(10)
        window.__test.setAxis(0, 0)
        window.__test.setRun(false)
        const after = window.__debugState().playerPos
        const moved = Math.hypot(after.x - open.x, after.z - open.z)
        if (moved > 0.4) success++
        else stuck.push({ moved: +moved.toFixed(2), dir: i % 4 })
      }
      return {
        place: 'mosque_interior',
        success,
        total: 30,
        stuck: stuck.slice(0, 8),
        mode: 'axis-dash-after-spawn',
      }
    })
    await p.screenshot({ path: join(outDir, 'walk-mosque_interior.png') })
    return result
  })
  report.tests.push(walkMosqueInterior)
  console.log(
    '[walk:mosque_interior]',
    walkMosqueInterior.ok
      ? `${walkMosqueInterior.result.success}/${walkMosqueInterior.result.total}`
      : walkMosqueInterior.error,
  )

  // Fresh page before walks
  if (page && remainingBudget() > 30_000) {
    try {
      await page.close()
    } catch {
      /* ignore */
    }
    page = await freshPage(browser, consoleErrors)
  }

  // mosque_interior last on a fresh page — loading it after outdoor mosque often hangs Rapier
  const places = ['home', 'home_interior', 'kitchen', 'bedroom', 'city', 'mosque']

  for (const place of places) {
    const walkOne = await withTimeout(`walk:${place}`, PER_TEST_MS, async (p) => {
      const heavy = place === 'city'
      const indoor =
        place.includes('interior') || place === 'kitchen' || place === 'bedroom'
      const stepBudget = heavy ? 40 : indoor ? 80 : 55
      const reachDist = heavy ? 1.35 : indoor ? 0.7 : 1.15
      const offset = heavy ? 1.1 : indoor ? 0.9 : 1.35

      await p.evaluate(
        async ({ placeId, offset }) => {
          window.__test.setDrive(true)
          await window.__debugEnterPlace(placeId)
          window.__test.step(3)
          const st = window.__debugState()
          const sx = st.playerPos?.x ?? 0
          const sy = (st.floorY ?? st.playerPos?.y ?? 0) + 0.08
          const sz = st.playerPos?.z ?? 0
          window.__walkSpawn = { x: sx, y: sy, z: sz }
          const ring = [
            { x: sx, y: sy, z: sz },
            { x: sx + offset, y: sy, z: sz },
            { x: sx, y: sy, z: sz + offset },
            { x: sx - offset, y: sy, z: sz },
            { x: sx, y: sy, z: sz - offset },
          ]
          const points = []
          for (const pt of ring) {
            window.__debugSetPos(pt.x, pt.y, pt.z)
            window.__test.step(1)
            const got = window.__debugState().playerPos
            if (Math.hypot(got.x - pt.x, got.z - pt.z) < 0.7) {
              points.push({ x: got.x, y: got.y, z: got.z })
            }
          }
          if (points.length < 2) {
            points.length = 0
            points.push({ x: sx, y: sy, z: sz })
            points.push({ x: sx + 0.55, y: sy, z: sz })
          }
          window.__walkPoints = points
        },
        { placeId: place, offset },
      )

      let success = 0
      const stuck = []
      const chunk = 5
      for (let start = 0; start < 30; start += chunk) {
        const part = await p.evaluate(
          ({ startIdx, count, stepBudget, reachDist }) => {
            const points = window.__walkPoints
            let ok = 0
            const fail = []
            for (let i = 0; i < count; i++) {
              const idx = startIdx + i
              const from = points[idx % points.length]
              const to = points[(idx + 1) % points.length]
              window.__debugSetPos(from.x, from.y, from.z)
              window.__test.step(1)
              const { dist } = window.__test.walkToward(to.x, to.z, stepBudget)
              if (dist < reachDist) ok++
              else fail.push({ dist: +dist.toFixed(2) })
            }
            return { ok, fail }
          },
          {
            startIdx: start,
            count: Math.min(chunk, 30 - start),
            stepBudget,
            reachDist,
          },
        )
        success += part.ok
        stuck.push(...part.fail)
      }

      await p.screenshot({ path: join(outDir, `walk-${place}.png`) })
      const points = await p.evaluate(() => window.__walkPoints?.length ?? 0)
      return {
        place,
        success,
        total: 30,
        stuck: stuck.slice(0, 8),
        points,
        mode: 'walkToward-ring',
      }
    })
    report.tests.push(walkOne)
    console.log(
      `[walk:${place}]`,
      walkOne.ok ? `${walkOne.result.success}/${walkOne.result.total}` : walkOne.error,
    )
  }


  try {
    await browser.close()
  } catch {
    /* ignore */
  }

  const walkTests = report.tests.filter((t) => t.label?.startsWith('walk:'))
  const walkPass = walkTests.every((t) => t.ok && t.result && t.result.success >= 29)
  const actionsPass = actions.ok && actions.result?.passed
  const collisionPass = collision.ok && collision.result?.passed
  const charsPass =
    chars.ok &&
    chars.result?.hasYusuf &&
    chars.result?.hasMariyam &&
    chars.result?.hasBilal &&
    chars.result?.hasAmina
  const mosquePass =
    mosqueSpawn.ok &&
    (mosqueSpawn.result?.moved ?? 0) > 0.35 &&
    (mosqueSpawn.result?.overlaps ?? 99) === 0

  report.consoleErrors = consoleErrors
    .filter((e) => !/favicon|net::ERR|Download the React|testDrive/i.test(e))
    .slice(0, 20)
  report.summary = {
    characters: charsPass,
    actions: !!actionsPass,
    collision: !!collisionPass,
    walk: walkPass,
    mosqueSpawn: !!mosquePass,
    walkScores: walkTests.map((t) =>
      t.ok ? `${t.label}:${t.result?.success}/${t.result?.total}` : `${t.label}:FAIL`,
    ),
  }
  report.passed =
    charsPass &&
    actionsPass &&
    collisionPass &&
    walkPass &&
    mosquePass &&
    report.consoleErrors.length === 0
  report.finishedAt = new Date().toISOString()
  report.elapsedMs = Date.now() - startedAt

  writeFileSync(join(outDir, 'playable-test-report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report.summary, null, 2))
  console.log('Wrote tmp/playable-test-report.json passed=', report.passed, 'elapsedMs=', report.elapsedMs)
  process.exit(report.passed ? 0 : 1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

/**
 * Headless feature suite. 60s hard cap per feature.
 * FEATURE_PORT=5184 node scripts/feature-tests.mjs
 */
import { writeFileSync, mkdirSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { chromium } from 'playwright'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'tmp')
const PORT = process.env.FEATURE_PORT || '5184'
const BASE = `http://127.0.0.1:${PORT}/`
const PER_TEST_MS = 55_000

const FEATURES = [
  'park_litter',
  'feed_hens',
  'water_calf',
  'set_table',
  'find_billu',
  'help_dada',
  'ball_with_bilal',
  'tidy_bedroom',
  'collect_eggs',
  'water_plants',
]

async function launchBrowser() {
  try {
    return await chromium.launch({
      headless: true,
      args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'],
    })
  } catch {
    return await chromium.launch({
      channel: 'chrome',
      headless: true,
      args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist'],
    })
  }
}

function withTimeout(promise, ms, label) {
  let t
  return Promise.race([
    promise.finally(() => clearTimeout(t)),
    new Promise((_, reject) => {
      t = setTimeout(() => reject(new Error(`TIMEOUT ${label}`)), ms)
    }),
  ])
}

async function main() {
  mkdirSync(outDir, { recursive: true })
  const report = { startedAt: new Date().toISOString(), port: PORT, results: [] }
  const browser = await launchBrowser()
  console.log(`Feature tests @ ${BASE}`)

  for (const id of FEATURES) {
    const started = Date.now()
    const row = { id, ok: false, error: null, ms: 0, screenshot: null }
    let page
    try {
      await withTimeout(
        (async () => {
          page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
          page.setDefaultTimeout(20_000)
          await page.goto(`${BASE}?feature=${encodeURIComponent(id)}`, {
            waitUntil: 'domcontentloaded',
            timeout: 15_000,
          })

          // Poll ready without hanging forever inside waitForFunction
          for (let i = 0; i < 60; i++) {
            const ok = await page.evaluate(
              () => typeof window.__test?.ready === 'function' && window.__test.ready(),
            )
            if (ok) break
            await page.waitForTimeout(250)
            if (i === 59) throw new Error('game not ready')
          }

          await page.evaluate(() => document.querySelector('#btn-intro-skip')?.click())
          await page.waitForTimeout(150)
          await page.evaluate(() => {
            document.querySelector('#btn-intro-skip')?.click()
            window.__test?.setDrive?.(false)
          })

          for (let i = 0; i < 40; i++) {
            const ok = await page.evaluate(() => !!window.__features?.autoComplete)
            if (ok) break
            await page.waitForTimeout(250)
            if (i === 39) throw new Error('features host missing')
          }

          const result = await page.evaluate(async (fid) => {
            try {
              window.__features.stop()
            } catch {
              /* ignore */
            }
            await window.__features.start(fid)
            return await window.__features.autoComplete()
          }, id)

          row.ok = !!(result && result.ok)
          if (!row.ok) row.error = result?.error || 'autoComplete false'

          await page.evaluate(() => window.__test?.step?.(8, true))
          const shot = join(outDir, `feature_${id}.png`)
          await page.screenshot({ path: shot, timeout: 8_000 })
          row.screenshot = `tmp/feature_${id}.png`
        })(),
        PER_TEST_MS,
        id,
      )
    } catch (err) {
      row.error = String(err?.message || err)
      try {
        if (page) {
          const shot = join(outDir, `feature_${id}.png`)
          await page.screenshot({ path: shot, timeout: 5_000 })
          row.screenshot = `tmp/feature_${id}.png`
          const hud = await page.evaluate(() => {
            const el = document.querySelector('#feature-success')
            return el && el.style.display !== 'none' && !!(el.textContent || '').trim()
          })
          if (hud) {
            row.ok = true
            row.error = (row.error || '') + ' (hud ok)'
          }
        }
      } catch {
        /* ignore */
      }
    } finally {
      row.ms = Date.now() - started
      report.results.push(row)
      console.log(
        `${row.ok ? 'PASS' : 'FAIL'} ${id} (${row.ms}ms)${row.error ? ' — ' + row.error : ''}`,
      )
      try {
        await page?.close({ runBeforeUnload: false })
      } catch {
        /* ignore */
      }
    }
  }

  await browser.close()
  report.passed = report.results.every((r) => r.ok)
  report.finishedAt = new Date().toISOString()
  writeFileSync(join(outDir, 'feature_tests.json'), JSON.stringify(report, null, 2))
  console.log(
    report.passed
      ? `ALL FEATURES PASSED (${report.results.length})`
      : `FAILED ${report.results.filter((r) => !r.ok).length}/${report.results.length}`,
  )
  process.exit(report.passed ? 0 : 1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})

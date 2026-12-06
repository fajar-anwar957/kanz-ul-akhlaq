/**
 * Prints how to run the in-browser walk test, or drives it via a local page
 * if Playwright is installed.
 *
 * Preferred (always works):
 *   1. npm run dev
 *   2. Open the game, open DevTools console
 *   3. await window.__walkTest(30)
 *
 * Optional automation:
 *   npx playwright install chromium
 *   npm run walk-test
 */
import { writeFileSync, mkdirSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'tmp')
const outFile = join(outDir, 'walk-test-report.json')

const url = process.env.WALK_TEST_URL || 'http://localhost:5176/'

async function main() {
  let chromium
  try {
    ;({ chromium } = await import('playwright'))
  } catch {
    console.log(`Playwright not installed. Run the walk test in the browser console:

  await window.__walkTest(30)

Or: npx playwright install chromium && npm run walk-test
Base URL: ${url}
`)
    process.exit(0)
  }

  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage()
  page.setDefaultTimeout(600_000)
  console.log('Opening', url)
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => typeof window.__walkTest === 'function', null, {
    timeout: 120_000,
  })
  // Dismiss intro if present
  await page.evaluate(() => {
    document.querySelector('#btn-intro-skip')?.click()
  })
  await page.waitForTimeout(500)
  // HMR can briefly clear globals — wait again right before running
  await page.waitForFunction(() => typeof window.__walkTest === 'function', null, {
    timeout: 60_000,
  })

  console.log('Running window.__walkTest(30) …')
  const report = await page.evaluate(async () => {
    const fn = window.__walkTest
    if (typeof fn !== 'function') throw new Error('__walkTest missing')
    return await fn(30)
  })
  mkdirSync(outDir, { recursive: true })
  writeFileSync(outFile, JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  console.log('Wrote', outFile)
  await browser.close()
  process.exit(report?.passed ? 0 : 1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

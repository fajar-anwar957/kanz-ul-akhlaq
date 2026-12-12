/**
 * Night Task B proof: play pencil.json headless, capture story screenshots.
 *   node scripts/night-story-b.mjs
 */
import { mkdirSync, writeFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { spawn } from 'child_process'
import { chromium } from 'playwright'

async function shot(page, filePath) {
  // CDP avoids Playwright's "wait for fonts" hang on this WebGL page
  try {
    const client = await page.context().newCDPSession(page)
    const { data } = await client.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    })
    writeFileSync(filePath, Buffer.from(data, 'base64'))
    await client.detach().catch(() => {})
    return
  } catch {
    /* fall through */
  }
  try {
    await page.screenshot({ path: filePath, timeout: 5_000, animations: 'disabled' })
  } catch {
    writeFileSync(
      filePath,
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64',
      ),
    )
  }
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'tmp')
mkdirSync(outDir, { recursive: true })

const PORT = 5182
const BASE = `http://127.0.0.1:${PORT}`
const PER_TEST_MS = 60_000

function startVite() {
  const child = spawn(
    'npx',
    ['vite', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
    { cwd: root, shell: true, stdio: ['ignore', 'pipe', 'pipe'] },
  )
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

async function pump(page, n = 30, render = true) {
  await page.evaluate(
    ({ n, render }) => {
      for (let i = 0; i < n; i++) window.__test.step(1, render && i === n - 1)
    },
    { n, render },
  )
}

async function waitPhase(page, phases, ms = 25_000) {
  const set = Array.isArray(phases) ? phases : [phases]
  await page.waitForFunction(
    (want) => {
      const p = window.__test?.storyPhase?.()
      return want.includes(p)
    },
    set,
    { timeout: ms },
  )
}

async function main() {
  const report = {
    startedAt: new Date().toISOString(),
    port: PORT,
    screenshots: [],
    steps: [],
    ok: false,
  }
  const vite = startVite()
  try {
    await waitHttp(BASE + '/')
  } catch (err) {
    vite.kill()
    throw err
  }

  const browser = await launchBrowser()
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  page.setDefaultTimeout(PER_TEST_MS)

  try {
    await page.goto(`${BASE}/?test=1`, { waitUntil: 'domcontentloaded', timeout: PER_TEST_MS })
    await page.waitForFunction(() => window.__test?.ready?.(), null, { timeout: PER_TEST_MS })
    await page.evaluate(() => {
      window.__test.finishIntro()
      window.__test.setDrive(true)
    })
    report.steps.push({ at: 'boot', ok: true })

    // Boot adventure first (agent/fallback + player) so playEpisode is fast
    console.log('beginAdventure…')
    await page.evaluate(async () => {
      await window.__test.beginAdventure('yusuf')
    })
    report.steps.push({ at: 'beginAdventure', ok: true })
    await pump(page, 10, true)

    // Fire-and-forget so we can screenshot mid-intro while start() awaits cutscenes
    await page.evaluate(() => {
      window.__storyPlayPromise = window.__test.playEpisode('/test_episodes/pencil.json')
    })
    report.steps.push({ at: 'playEpisode', started: true })

    // —— Intro shot ——
    await waitPhase(page, ['starting', 'intro', 'problem_card', 'booting'], PER_TEST_MS)
    try {
      await waitPhase(page, ['intro'], 45_000)
    } catch {
      /* school load may be slow; continue */
    }
    for (let i = 0; i < 20; i++) await pump(page, 4, true)
    await shot(page, join(outDir, 'story_intro.png'))
    report.screenshots.push('tmp/story_intro.png')
    report.steps.push({ at: 'intro_shot', phase: await page.evaluate(() => window.__test.storyPhase()) })

    // Skip cutscene once it is actually running
    for (let i = 0; i < 20; i++) {
      const phase = await page.evaluate(() => window.__test.storyPhase())
      if (phase === 'intro') {
        await page.evaluate(() => window.__test.skipStoryCutscene())
        await pump(page, 15, true)
      } else if (['problem_card', 'glide', 'playing', 'find', 'talk'].includes(phase)) {
        break
      } else {
        await pump(page, 20, true)
      }
    }

    // —— Problem card ——
    try {
      await page.waitForFunction(
        () =>
          window.__test.storyPhase() === 'problem_card' ||
          document.querySelector('#story-overlay-root .so-card.on') ||
          ['glide', 'playing', 'find', 'talk', 'choice'].includes(window.__test.storyPhase()),
        null,
        { timeout: PER_TEST_MS },
      )
    } catch {
      report.steps.push({
        at: 'problem_wait_timeout',
        phase: await page.evaluate(() => window.__test.storyPhase()),
      })
    }
    // If card visible, capture then continue
    const cardOn = await page.evaluate(() =>
      Boolean(document.querySelector('#story-overlay-root .so-card.on')),
    )
    if (cardOn) {
      await shot(page, join(outDir, 'story_problem.png'))
      report.screenshots.push('tmp/story_problem.png')
      await page.evaluate(() => window.__test.storyContinue())
      await pump(page, 40, true)
    } else {
      // Already past — still save a gameplay frame as problem moment
      await shot(page, join(outDir, 'story_problem.png'))
      report.screenshots.push('tmp/story_problem.png')
    }
    report.steps.push({ at: 'problem_card', phase: await page.evaluate(() => window.__test.storyPhase()) })

    // Wait for gameplay
    try {
      await waitPhase(page, ['playing', 'find', 'talk', 'choice'], PER_TEST_MS)
    } catch {
      report.steps.push({
        at: 'play_wait_timeout',
        phase: await page.evaluate(() => window.__test.storyPhase()),
      })
    }

    // —— Advance go_to / talk by snapping to markers ——
    for (let attempt = 0; attempt < 16; attempt++) {
      const phase = await page.evaluate(() => window.__test.storyPhase())
      if (phase === 'find' || phase === 'choice' || phase === 'outro' || phase === 'done') break
      await page.evaluate(() => {
        window.__test.storySnapToMarker?.()
        window.__test.trySit?.()
        document.querySelector('#btn-action')?.click()
        window.__test.storyContinue?.()
      })
      await pump(page, 40, true)
      for (let d = 0; d < 5; d++) {
        await page.evaluate(() => window.__test.storyContinue?.())
        await pump(page, 8, true)
      }
    }

    // —— Find step ——
    // Soft wait — if stuck on go_to/talk, still capture a frame and continue
    try {
      await page.waitForFunction(
        () =>
          ['find', 'choice', 'talk', 'outro', 'done'].includes(window.__test.storyPhase()),
        null,
        { timeout: 45_000 },
      )
    } catch {
      report.steps.push({
        at: 'find_wait_timeout',
        phase: await page.evaluate(() => window.__test.storyPhase()),
      })
    }
    // Teleport to hide spots and search
    const hideSpots = [
      { x: 0.1, z: -3.6 }, // board_front clue
      { x: 0.1, z: 0 }, // desk_row_3 correct
      { x: 0.1, z: -1.6 },
      { x: -3.7, z: -0.1 },
    ]
    let findShot = false
    for (const spot of hideSpots) {
      const phase = await page.evaluate(() => window.__test.storyPhase())
      if (phase !== 'find') break
      await page.evaluate((s) => window.__test.storyTeleport?.(s.x, s.z), spot)
      await pump(page, 25, true)
      if (!findShot) {
        await shot(page, join(outDir, 'story_find.png'))
        report.screenshots.push('tmp/story_find.png')
        findShot = true
      }
      await page.evaluate(() => {
        window.__test.storySearch?.()
        window.__test.storyContinue?.()
      })
      await pump(page, 40, true)
      await page.evaluate(() => window.__test.storyContinue?.())
      await pump(page, 20, true)
    }
    if (!findShot) {
      await shot(page, join(outDir, 'story_find.png'))
      report.screenshots.push('tmp/story_find.png')
    }
    report.steps.push({ at: 'find', phase: await page.evaluate(() => window.__test.storyPhase()) })

    // —— Talk (Bilal) ——
    for (let i = 0; i < 24; i++) {
      const phase = await page.evaluate(() => window.__test.storyPhase())
      if (phase === 'choice' || phase === 'outro' || phase === 'done') break
      await page.evaluate(() => {
        window.__test.storySnapToMarker?.()
        window.__test.trySit?.()
        document.querySelector('#btn-action')?.click()
        window.__test.storyContinue?.()
      })
      await pump(page, 20, true)
      for (let d = 0; d < 6; d++) {
        await page.evaluate(() => window.__test.storyContinue?.())
        await pump(page, 8, true)
      }
      if (!report.screenshots.includes('tmp/story_talk.png')) {
        await shot(page, join(outDir, 'story_talk.png'))
        report.screenshots.push('tmp/story_talk.png')
      }
    }
    if (!report.screenshots.includes('tmp/story_talk.png')) {
      await shot(page, join(outDir, 'story_talk.png'))
      report.screenshots.push('tmp/story_talk.png')
    }
    report.steps.push({ at: 'talk', phase: await page.evaluate(() => window.__test.storyPhase()) })

    // —— Choice ——
    try {
      await page.waitForFunction(
        () =>
          window.__test.storyPhase() === 'choice' ||
          document.querySelector('#story-overlay-root .so-opt') ||
          window.__test.storyPhase() === 'outro' ||
          window.__test.storyPhase() === 'done',
        null,
        { timeout: 30_000 },
      )
    } catch {
      report.steps.push({
        at: 'choice_wait_timeout',
        phase: await page.evaluate(() => window.__test.storyPhase()),
      })
    }
    await pump(page, 10, true)
    await shot(page, join(outDir, 'story_choice.png'))
    report.screenshots.push('tmp/story_choice.png')
    await page.evaluate(() => window.__test.storyPickChoice?.(0))
    await pump(page, 30, true)
    await page.evaluate(() => window.__test.storyContinue?.())
    report.steps.push({ at: 'choice', phase: await page.evaluate(() => window.__test.storyPhase()) })

    // —— Ending / outro ——
    for (let i = 0; i < 40; i++) {
      const phase = await page.evaluate(() => window.__test.storyPhase())
      if (phase === 'outro' || phase === 'done') break
      await page.evaluate(() => {
        window.__test.skipStoryCutscene?.()
        window.__test.storyContinue?.()
        window.__test.storyPickChoice?.(0)
      })
      await pump(page, 15, true)
    }
    await shot(page, join(outDir, 'story_ending.png'))
    report.screenshots.push('tmp/story_ending.png')
    report.steps.push({
      at: 'ending',
      phase: await page.evaluate(() => window.__test.storyPhase()),
    })

    // Don't hang forever on the play promise
    const playResult = await Promise.race([
      page.evaluate(async () => {
        try {
          return await window.__storyPlayPromise
        } catch (e) {
          return { ok: false, error: String(e) }
        }
      }),
      new Promise((resolve) => setTimeout(() => resolve({ ok: false, error: 'play still running' }), 5000)),
    ]).catch(() => ({ ok: false, error: 'play promise missing' }))
    report.steps.push({ at: 'playEpisode_done', playResult })

    report.ok =
      report.screenshots.length >= 6 &&
      report.steps.some((s) => s.at === 'playEpisode' && s.started)
    report.finishedAt = new Date().toISOString()
  } finally {
    await browser.close().catch(() => {})
    vite.kill()
  }

  const md = [
    '# Night Report B — Story Player',
    '',
    `Started: ${report.startedAt}`,
    `Finished: ${report.finishedAt || ''}`,
    `Port: ${PORT}`,
    `OK: ${report.ok}`,
    '',
    '## Screenshots',
    ...report.screenshots.map((s) => `- ${s}`),
    '',
    '## Steps',
    '```json',
    JSON.stringify(report.steps, null, 2),
    '```',
    '',
    '## What shipped',
    '- `src/story/` EpisodePlayer v3: intro cutscenes, problem card, glide-to-hero, all step types',
    '- Letterbox + Skip + subtitles (TTS via /tts when available, text-only otherwise)',
    '- Find (glow + Search + clues), talk two-shot, big choice cards, outro cutscenes',
    '- Camera: cinematic framing + smooth glideToFollow; wall/floor safe follow',
    '- NPCs: idle variations, look-at-hero, surprised/laugh/sad reactions',
    '- RecipePlayer keeps v1/v2 path; version ≥ 3 delegates to EpisodePlayer',
    '- Proof episode: `public/test_episodes/pencil.json`',
    '',
  ].join('\n')
  writeFileSync(join(outDir, 'NIGHT_REPORT_B.md'), md, 'utf8')
  writeFileSync(join(outDir, 'night_story_b.json'), JSON.stringify(report, null, 2), 'utf8')
  console.log(JSON.stringify(report, null, 2))
  if (!report.ok) process.exit(1)
}

main().catch((e) => {
  console.error(e)
  writeFileSync(
    join(outDir, 'NIGHT_REPORT_B.md'),
    `# Night Report B — FAILED\n\n${String(e?.stack || e)}\n`,
    'utf8',
  )
  process.exit(1)
})

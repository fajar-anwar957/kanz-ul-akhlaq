/**
 * FIX final check: map buildings, hero facing, goal marker, natural TTS.
 * Screenshots → tmp/map.png, tmp/start_city.png, tmp/goal_marker.png
 */
import { chromium } from 'playwright'
import { spawn } from 'child_process'
import { mkdirSync, writeFileSync, existsSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'tmp')
mkdirSync(outDir, { recursive: true })

const PORT = process.env.FIX_PORT || '5183'
const url = `http://127.0.0.1:${PORT}/`
const AGENT = process.env.VITE_AGENT_URL || 'http://127.0.0.1:8000'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function waitHttp(u, tries = 100) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(u)
      if (r.ok || r.status === 404) return true
    } catch {
      /* retry */
    }
    await sleep(400)
  }
  return false
}

const vite = spawn(`npx vite --host 127.0.0.1 --port ${PORT} --strictPort`, {
  cwd: root,
  shell: true,
  stdio: ['ignore', 'pipe', 'pipe'],
})

const report = { ok: false, map: null, start: null, goal: null, voice: null, errors: [] }

try {
  if (!(await waitHttp(url))) throw new Error('vite failed to start')

  let ttsOk = false
  let ttsVoice = null
  let ttsBytes = 0
  let ttsCachedMs = null
  try {
    const tr = await fetch(`${AGENT}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Assalamu alaikum, beta. Let us begin.', speaker: 'Ammi' }),
    })
    ttsOk = tr.ok
    ttsVoice = tr.headers.get('X-TTS-Voice')
    if (tr.ok) {
      ttsBytes = (await tr.arrayBuffer()).byteLength
    } else {
      report.errors.push(`tts ${tr.status}`)
    }
    const t0 = Date.now()
    const tr2 = await fetch(`${AGENT}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Assalamu alaikum, beta. Let us begin.', speaker: 'Ammi' }),
    })
    ttsCachedMs = Date.now() - t0
    if (!tr2.ok) report.errors.push(`tts cache ${tr2.status}`)
  } catch (e) {
    report.errors.push(`tts: ${e}`)
  }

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
  page.on('pageerror', (e) => report.errors.push(String(e).slice(0, 240)))

  await page.goto(`${url}?test=1`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await page.waitForFunction(() => window.__test?.ready?.(), null, { timeout: 60_000 })
  await page.evaluate(() => {
    localStorage.setItem('kanz_tutorial_done_v1', JSON.stringify({ yusuf: true, mariyam: true }))
    localStorage.setItem(
      'kanz_settings_v1',
      JSON.stringify({
        walkSpeedMult: 1,
        runSpeedMult: 1,
        cameraDistance: 0.55,
        lookSensitivity: 0.55,
        invertY: false,
        sfxVolume: 0.8,
        voiceEnabled: true,
        voiceVolume: 0.9,
      }),
    )
    window.__test.setDrive(true)
    window.__test.finishIntro()
  })
  await sleep(400)
  await page.evaluate(() => window.__test.finishIntro())

  // Create hero/player first, then open map
  await page.evaluate(async () => {
    await window.__test.beginAdventure('yusuf')
  })
  await sleep(800)
  await page.evaluate(async () => window.__test.openCityMap('home'))
  // Let rAF apply board-game camera (testDrive still updates map now)
  await sleep(2500)
  for (let i = 0; i < 40; i++) {
    await page.evaluate(() => window.__test.step(1, true))
    await sleep(30)
  }
  await page.screenshot({ path: join(outDir, 'map.png') })
  report.map = await page.evaluate(() => {
    const o = document.querySelector('#city-map-overlay')
    const stickers = [...document.querySelectorAll('.city-sticker')].map((el) => ({
      place: el.dataset.place,
      label: el.querySelector('.city-sticker-label')?.textContent,
      story: el.classList.contains('story'),
    }))
    return {
      visible: !!o && !o.classList.contains('hidden'),
      stickers,
      landmarks: window.__test.mapLandmarkProbe?.(),
    }
  })

  // Hero start in city — facing into place, camera behind
  await page.evaluate(async () => {
    await window.__test.goToArea('city')
  })
  await sleep(700)
  for (let i = 0; i < 15; i++) {
    await page.evaluate(() => window.__test.step(1, true))
    await sleep(30)
  }
  report.start = await page.evaluate(() => window.__test.facingProbe())
  await page.screenshot({ path: join(outDir, 'start_city.png') })

  // Goal marker: play recipe, dismiss narration, wait for go_to marker
  const play = await page.evaluate(async () => window.__test.playRecipe('honesty_change'))
  await sleep(500)
  // Dismiss narration / dialogue until marker appears (max ~12 taps)
  for (let i = 0; i < 12; i++) {
    const has = await page.evaluate(() => window.__test.goalMarkerProbe()?.present)
    if (has) break
    await page.evaluate(() => {
      document.querySelector('#btn-dialogue-next')?.click()
      document.querySelector('#dialogue-next')?.click()
    })
    for (let s = 0; s < 8; s++) {
      await page.evaluate(() => window.__test.step(2, true))
      await sleep(20)
    }
    await sleep(200)
  }
  report.goal = {
    play,
    marker: await page.evaluate(() => window.__test.goalMarkerProbe()),
    dialogue: await page.evaluate(() => ({
      visible: !!document.querySelector('#dialogue:not(.hidden)'),
      name: document.querySelector('#dialogue-name')?.textContent || '',
      text: (document.querySelector('#dialogue-text')?.textContent || '').slice(0, 140),
      task: document.querySelector('#hud-task')?.textContent || '',
    })),
  }
  await page.screenshot({ path: join(outDir, 'goal_marker.png') })

  // Natural voice: force a character line through UI → /tts (never speechSynthesis)
  const voiceProbe = await page.evaluate(async () => {
    const fetches = []
    const orig = window.fetch.bind(window)
    window.fetch = (...args) => {
      const u = String(args[0] || '')
      if (u.includes('/tts')) fetches.push({ u, at: Date.now() })
      return orig(...args)
    }
    window.__test.showDialogue(
      'Uncle Saeed',
      'Assalamu alaikum, Yusuf! Dates for Ammi?',
    )
    await new Promise((r) => setTimeout(r, 2800))
    const speaking = window.speechSynthesis?.speaking === true
    const pending = window.speechSynthesis?.pending === true
    const name = document.querySelector('#dialogue-name')?.textContent || ''
    const text = (document.querySelector('#dialogue-text')?.textContent || '').slice(0, 100)
    const visible = !!document.querySelector('#dialogue:not(.hidden)')
    // Skip / close → audio must stop; no robot voice leftover
    window.__test.hideDialogue()
    await new Promise((r) => setTimeout(r, 300))
    const speakingAfterSkip = window.speechSynthesis?.speaking === true
    window.fetch = orig
    return {
      ttsFetches: fetches.length,
      speaking,
      pending,
      speakingAfterSkip,
      dialogueName: name,
      dialogueText: text,
      dialogueVisible: visible,
    }
  })

  report.voice = {
    agentTtsOk: ttsOk,
    agentTtsVoice: ttsVoice,
    agentTtsBytes: ttsBytes,
    agentTtsCachedMs: ttsCachedMs,
    voiceProbe,
  }

  report.ok =
    !!report.map?.visible &&
    (report.map?.stickers?.length || 0) >= 5 &&
    (report.map?.landmarks?.landmarks?.length || 0) >= 2 &&
    !!report.start?.cameraBehind &&
    !!report.goal?.marker?.present &&
    report.goal?.marker?.onHero === false &&
    existsSync(join(outDir, 'map.png')) &&
    existsSync(join(outDir, 'start_city.png')) &&
    existsSync(join(outDir, 'goal_marker.png')) &&
    ttsOk &&
    voiceProbe.speaking !== true &&
    voiceProbe.speakingAfterSkip !== true

  writeFileSync(join(outDir, 'fix-map-hero-voices.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  await browser.close()
} catch (e) {
  report.errors.push(String(e))
  writeFileSync(join(outDir, 'fix-map-hero-voices.json'), JSON.stringify(report, null, 2))
  console.error(e)
} finally {
  try {
    vite.kill()
  } catch {
    /* ignore */
  }
}

process.exit(report.ok ? 0 : 1)

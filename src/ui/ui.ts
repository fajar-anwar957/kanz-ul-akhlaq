import { gameState } from '../state/gameState'
import { sound } from '../audio/sound'
import { skipVoiceLine, speakLine, stopVoice } from '../audio/voice'
import { gameSettings, DEFAULT_SETTINGS } from '../game/gameSettings'
import { portraitHtml } from '../game/softCharacter'
import {
  bindButtonJuice,
  burstConfetti,
  ensureGoalSparkles,
  flyStarToCounter,
  clearIris,
  nextLoadingTip,
  setStoredQuality,
  type QualityLevel,
} from '../look'
import { fetchNotedHadith, peekStoryQuestion, type NotedHadith } from '../agent/AgentClient'
import type { AreaDef, ChoiceDef, DialogueLine, HeroId } from '../types/data'
import { getKidsReturnUrl, goKidsReturn, openKidsApp } from '../game/kidsReturn'
import { mountProgress } from '../progress/main'

export interface LibraryEpisodeSummary {
  id: string
  title: string
  value: string
  place: string
}

export interface UICallbacks {
  onPlay: () => void
  onOpenSettings: () => void
  onCloseSettings: () => void
  onSettingsChanged?: () => void
  onSkipIntro: () => void
  onIntroPlay: () => void
  onSelectHero: (hero: HeroId) => void
  onEnterArea: (areaId: string) => void
  onPause: () => void
  onResume: () => void
  onBackToMap: () => void
  onBackToMenu: () => void
  onHint: () => void
  /** Cycle Behind / Shoulder / Ahead. */
  onCycleView?: () => void
  /** Positive zooms out, negative zooms in. */
  onZoom?: (delta: number) => void
  onDialogueNext: () => void
  onChoice: (choice: ChoiceDef) => void
  onRewardContinue: () => void
  onToggleSound: (enabled: boolean) => void
  onReplayTutorial?: () => void
  onQualityChange?: (level: QualityLevel) => void
  /** Dev: open authored library picker. */
  onOpenLibrary?: () => void
  /** Dev library was opened from Settings — go back there. */
  onCloseLibrary?: () => void
  /** Pick Yusuf or Mariyam again. The choice is saved; the story does not start. */
  onChangeHero?: () => void
  /** Reward screen: open the city map for free play. */
  onExploreCity?: () => void
  /** Dev: launch one library episode by id. */
  onPlayLibraryEpisode?: (episodeId: string) => void
  /** LOCAL TEST: open Daily Tasks panel from the main menu. */
  onOpenDailyTasks?: () => void
}

export interface IntroScreenOptions {
  videoSrc: string
  titleFadeDuration: number
}

export interface UIController {
  root: HTMLElement
  setLoadingProgress(p: number): void
  showLoading(hint?: string): void
  /** Friendly card while today's story is fetched and its place loads. */
  showStoryLoading(place?: string): void
  hideLoading(): void
  /** Map button on the HUD is only for free play after "Explore the city". */
  setCityExplore(on: boolean): void
  /** Leave the reward screen. Drops a reward that has not finished painting yet. */
  holdOffReward(): void
  fadeOut(ms?: number): Promise<void>
  fadeIn(ms?: number): Promise<void>
  /** Hide the blue iris and screen fade so they cannot stick. */
  clearCovers(): void
  showIntro(opts: IntroScreenOptions): void
  revealIntroTitle(): void
  revealIntroPlay(): void
  resumeIntroVideo(): void
  stopIntroMedia(): void
  showMenu(): void
  showSettings(from: 'menu' | 'pause'): void
  showLibrary(episodes: LibraryEpisodeSummary[]): void
  showHeroSelect(): void
  showMap(areas: AreaDef[]): void
  showHud(): void
  hideHud(): void
  setTask(text: string): void
  setTaskPanel(opts: {
    title?: string
    goal: string
    step?: number
    total?: number
  }): void
  setMinimap(opts: {
    hero: { x: number; z: number }
    goal?: { x: number; z: number } | null
    doors?: { x: number; z: number }[]
    span?: number
  } | null): void
  setStars(n: number, pop?: boolean, delta?: number): void
  showHint(text: string): void
  showTutorialHost(html: string): void
  hideTutorialHost(): void
  showGoalComplete(): void
  showDialogue(line: DialogueLine): void
  hideDialogue(): void
  showChoices(prompt: string, choices: ChoiceDef[]): void
  hideChoices(): void
  showPause(): void
  showReward(
    stars: number,
    value: string,
    headline: string,
    message: string,
    outcome?: { points?: number; celebrate?: boolean; starsLost?: number; brief?: boolean },
  ): void
  hideAllScreens(): void
  bindMobilePad(handlers: {
    setAxis: (x: number, z: number) => void
  }): void
  /** Hold Look buttons. The returned function releases that hold. */
  bindLookPad(onHold: (yaw: number, pitch: number) => () => void): void
  setCameraViewLabel(label: string): void
  setAgentStatus(
    status: 'live' | 'offline' | 'unknown' | 'hidden' | 'agent' | 'backup',
    reason?: string,
  ): void
}

export function createUI(host: HTMLElement, cb: UICallbacks): UIController {
  host.innerHTML = buildMarkup()
  wire(host, cb)
  bindButtonJuice(host)

  const $ = <T extends HTMLElement>(sel: string) => host.querySelector<T>(sel)!
  let tipTimer: number | null = null
  /** While true, place loads keep the story card instead of the boot screen. */
  let storyCardOn = false
  let rewardToken = 0
  /** True after showReward has painted. A fast tap before that skips the late paint. */
  let rewardPainted = false
  let skipNextReward = false
  let capturedReward: { hadith: NotedHadith | null; question: string } = {
    hadith: null,
    question: '',
  }

  watchHadithOverlay()

  function hideAllScreens(): void {
    host.querySelectorAll('.screen, .overlay-panel').forEach((el) => el.classList.add('hidden'))
    hideDialogue()
    hideChoices()
    hideHud()
    document.body.classList.remove('dialogue-active')
  }

  function show(id: string): void {
    hideAllScreens()
    host.querySelector(id)?.classList.remove('hidden')
  }

  function setLoadingProgress(p: number): void {
    const bar = host.querySelector<HTMLElement>('#loading-fill')
    if (bar) bar.style.width = `${Math.round(p * 100)}%`
  }

  function paintLoadingTip(text?: string): void {
    const hintEl = host.querySelector<HTMLElement>('.loading-hint')
    if (!hintEl) return
    const tip = text || nextLoadingTip()
    hintEl.innerHTML = `<span class="loading-tip-label">Tip</span>${tip}`
  }

  function showLoading(hint?: string): void {
    if (storyCardOn) {
      paintStoryPlace(hint)
      host.querySelector('#screen-story-loading')?.classList.remove('hidden')
      host.querySelector('#screen-loading')?.classList.add('hidden')
      return
    }
    paintLoadingTip(hint)
    if (tipTimer != null) window.clearInterval(tipTimer)
    tipTimer = window.setInterval(() => paintLoadingTip(), 3200)
    show('#screen-loading')
  }

  function showStoryLoading(place?: string): void {
    storyCardOn = true
    if (!place) resetStoryScene()
    else paintStoryPlace(place)
    show('#screen-story-loading')
  }

  function resetStoryScene(): void {
    const scene = host.querySelector<HTMLElement>('#story-load-scene')
    const emoji = host.querySelector<HTMLElement>('#story-load-emoji')
    const name = host.querySelector<HTMLElement>('#story-load-place-name')
    if (scene) scene.className = 'story-load-scene'
    if (emoji) emoji.textContent = '📖'
    if (name) name.textContent = ''
  }

  function paintStoryPlace(place?: string): void {
    const key = placeKey(place)
    if (!key) return
    const scene = host.querySelector<HTMLElement>('#story-load-scene')
    const emoji = host.querySelector<HTMLElement>('#story-load-emoji')
    const name = host.querySelector<HTMLElement>('#story-load-place-name')
    if (scene) scene.className = `story-load-scene place-${key}`
    if (emoji) emoji.textContent = PLACE_EMOJI[key] || '📖'
    if (name) name.textContent = PLACE_LABEL[key] || ''
  }

  function setCityExplore(on: boolean): void {
    host.querySelector('#hud')?.classList.toggle('city-explore', on)
  }

  function holdOffReward(): void {
    if (!rewardPainted) skipNextReward = true
    rewardPainted = false
    rewardToken += 1
    host.querySelector('#screen-reward')?.classList.add('hidden')
  }

  function hideLoading(): void {
    if (tipTimer != null) {
      window.clearInterval(tipTimer)
      tipTimer = null
    }
    storyCardOn = false
    host.querySelector('#screen-loading')?.classList.add('hidden')
    host.querySelector('#screen-story-loading')?.classList.add('hidden')
  }

  function clearCovers(): void {
    clearIris(host)
    const el = host.querySelector<HTMLElement>('#screen-fade')
    if (!el) return
    el.style.opacity = '0'
    el.classList.add('hidden')
  }

  function fadeOut(ms = 420): Promise<void> {
    // Never use the blue iris. A soft dim always ends in fadeIn / clearCovers.
    clearCovers()
    const el = host.querySelector<HTMLElement>('#screen-fade')
    if (!el) return wait(ms)
    el.classList.remove('hidden')
    el.style.transition = `opacity ${ms}ms ease`
    void el.offsetWidth
    el.style.opacity = '0.45'
    return wait(ms)
  }

  function fadeIn(ms = 420): Promise<void> {
    const el = host.querySelector<HTMLElement>('#screen-fade')
    if (el) {
      el.style.transition = `opacity ${ms}ms ease`
      el.style.opacity = '0'
    }
    return wait(ms).then(() => {
      clearCovers()
    })
  }

  function showIntro(opts: IntroScreenOptions): void {
    show('#screen-intro')
    const title = $('#intro-title')
    title.classList.remove('show')
    title.style.setProperty('--intro-title-fade', `${opts.titleFadeDuration}s`)
    $('#intro-actions').classList.remove('show')

    const video = host.querySelector<HTMLVideoElement>('#intro-video')
    if (video) {
      const tryPlay = () => {
        void video.play().catch(() => {
          /* autoplay can wait for a gesture; first tap also unlocks audio */
        })
      }

      video.muted = true
      video.loop = true
      video.playsInline = true
      video.setAttribute('playsinline', '')
      video.setAttribute('webkit-playsinline', '')

      // If OneDrive / sync empties intro.mp4, fall back to the backup copy
      video.onerror = () => {
        const backup = '/intro/intro.backup.mp4'
        if (!video.src.includes('intro.backup.mp4')) {
          console.warn('Intro video failed; trying backup.', video.error)
          video.src = backup
          video.load()
          tryPlay()
        }
      }

      video.onloadeddata = () => tryPlay()
      video.src = `${opts.videoSrc}?t=${Date.now()}`
      video.load()
      tryPlay()
    }
  }

  function revealIntroTitle(): void {
    $('#intro-title').classList.add('show')
  }

  function revealIntroPlay(): void {
    $('#intro-actions').classList.add('show')
  }

  function resumeIntroVideo(): void {
    const video = host.querySelector<HTMLVideoElement>('#intro-video')
    if (!video) return
    if (video.paused) void video.play().catch(() => undefined)
  }

  function stopIntroMedia(): void {
    const video = host.querySelector<HTMLVideoElement>('#intro-video')
    if (!video) return
    video.pause()
    video.removeAttribute('src')
    video.load()
  }

  function syncKidsReturnButtons(): void {
    const on = Boolean(getKidsReturnUrl())
    host.querySelectorAll('.kids-return-btn').forEach((el) => {
      el.classList.toggle('hidden', !on)
    })
  }

  function showMenu(): void {
    const params = new URLSearchParams(window.location.search)
    const devTool = params.get('characters') === '1' || params.has('recipe') || params.has('actiontest')
    if (getKidsReturnUrl()) {
      goKidsReturn()
      return
    }
    if (!devTool) {
      openKidsApp()
      return
    }
    show('#screen-menu')
    syncKidsReturnButtons()
  }

  function showProgress(): void {
    show('#screen-progress')
    const el = host.querySelector<HTMLElement>('#progress-in-game')
    if (el) mountProgress(el, { onBack: () => showMenu() })
  }

  host.querySelector('#btn-menu-progress')?.addEventListener('click', () => {
    sound.play('click')
    showProgress()
  })

  function showLibrary(episodes: LibraryEpisodeSummary[]): void {
    show('#screen-library')
    const list = host.querySelector<HTMLElement>('#library-list')
    if (!list) return
    list.innerHTML = ''
    for (const ep of episodes) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'btn btn-secondary library-ep-btn'
      btn.style.cssText = 'display:block;width:100%;text-align:left;margin:0 0 8px;'
      btn.innerHTML = `<strong>${ep.title}</strong><br/><span style="opacity:.75;font-size:.85em">${ep.value} · ${ep.place}</span>`
      btn.addEventListener('click', () => {
        sound.play('click')
        cb.onPlayLibraryEpisode?.(ep.id)
      })
      list.appendChild(btn)
    }
  }

  function showSettings(from: 'menu' | 'pause'): void {
    hideAllScreens()
    if (from === 'pause') $('#screen-pause').classList.remove('hidden')
    else $('#screen-menu').classList.remove('hidden')
    $('#screen-settings').classList.remove('hidden')
    syncSoundToggle()
    syncSettingsForm()
  }

  function syncSettingsForm(): void {
    const s = gameSettings.get()
    const set = (id: string, v: number | boolean) => {
      const el = host.querySelector<HTMLInputElement>(id)
      if (!el) return
      if (el.type === 'checkbox') el.checked = Boolean(v)
      else el.value = String(v)
    }
    set('#set-walk', s.walkSpeedMult)
    set('#set-run', s.runSpeedMult)
    set('#set-cam-dist', s.cameraDistance)
    set('#set-look-sens', s.lookSensitivity)
    set('#set-invert-y', s.invertY)
    set('#set-sfx', s.sfxVolume)
    set('#set-voice-on', s.voiceEnabled !== false)
    set('#set-voice', s.voiceVolume ?? 0.85)
    updateSettingLabels()
  }

  function updateSettingLabels(): void {
    const s = gameSettings.get()
    const label = (id: string, text: string) => {
      const el = host.querySelector<HTMLElement>(id)
      if (el) el.textContent = text
    }
    label('#set-walk-val', `${s.walkSpeedMult.toFixed(1)}x`)
    label('#set-run-val', `${s.runSpeedMult.toFixed(1)}x`)
    label('#set-cam-dist-val', s.cameraDistance < 0.34 ? 'Near' : s.cameraDistance > 0.66 ? 'Far' : 'Medium')
    label('#set-look-sens-val', s.lookSensitivity < 0.4 ? 'Slow' : s.lookSensitivity > 0.9 ? 'Fast' : 'Medium')
    label('#set-voice-val', `${Math.round((s.voiceVolume ?? 0.85) * 100)}%`)
    label('#set-sfx-val', `${Math.round(s.sfxVolume * 100)}%`)
  }

  function showHeroSelect(): void {
    show('#screen-hero')
  }

  function showMap(areas: AreaDef[]): void {
    show('#screen-map')
    const grid = $('#map-grid')
    grid.innerHTML = ''
    for (const area of areas) {
      if (!area.map.unlocked) continue
      const btn = document.createElement('button')
      btn.className = 'map-area'
      btn.style.background = `linear-gradient(160deg, ${area.map.color}, ${shade(area.map.color, -25)})`
      btn.innerHTML = `
        <h3>${area.map.label}</h3>
        <p>${area.name}</p>
        <span class="tag">${area.map.isPlaceholder ? 'Playground' : 'Real room'}</span>
      `
      btn.addEventListener('click', () => {
        sound.play('click')
        cb.onEnterArea(area.id)
      })
      grid.appendChild(btn)
    }
  }

  function showHud(): void {
    host.querySelector('#hud')?.classList.remove('hidden')
  }

  function hideHud(): void {
    host.querySelector('#hud')?.classList.add('hidden')
  }

  function setTask(text: string): void {
    setTaskPanel({ goal: text })
  }

  function setTaskPanel(opts: {
    title?: string
    goal: string
    step?: number
    total?: number
  }): void {
    const panel = host.querySelector<HTMLElement>('#hud-task-panel')
    const title = host.querySelector('#hud-task-title')
    const goal = host.querySelector('#hud-task')
    const step = host.querySelector('#hud-task-step')
    if (title) title.textContent = opts.title ?? ''
    if (goal) goal.textContent = opts.goal
    if (step) {
      if (opts.step && opts.total) {
        step.textContent = `${opts.step} of ${opts.total}`
        step.classList.remove('hidden')
      } else {
        step.textContent = ''
        step.classList.add('hidden')
      }
    }
    panel?.classList.toggle('has-title', Boolean(opts.title))
    ensureGoalSparkles(panel)
  }

  function setMinimap(
    opts: {
      hero: { x: number; z: number }
      goal?: { x: number; z: number } | null
      doors?: { x: number; z: number }[]
      span?: number
    } | null,
  ): void {
    const el = host.querySelector<HTMLElement>('#hud-minimap')
    if (!el) return
    if (!opts) {
      el.classList.add('hidden')
      return
    }
    el.classList.remove('hidden')
    const span = opts.span ?? 24
    const toPct = (x: number, z: number) => ({
      left: `${((x / span) * 0.5 + 0.5) * 100}%`,
      top: `${((z / span) * 0.5 + 0.5) * 100}%`,
    })
    const hero = el.querySelector<HTMLElement>('.mm-hero')
    if (hero) {
      const p = toPct(opts.hero.x, opts.hero.z)
      hero.style.left = p.left
      hero.style.top = p.top
    }
    const goal = el.querySelector<HTMLElement>('.mm-goal')
    if (goal) {
      if (opts.goal) {
        const p = toPct(opts.goal.x, opts.goal.z)
        goal.style.left = p.left
        goal.style.top = p.top
        goal.classList.remove('hidden')
      } else goal.classList.add('hidden')
    }
    const doorsHost = el.querySelector('.mm-doors')
    if (doorsHost) {
      doorsHost.innerHTML = ''
      for (const d of opts.doors ?? []) {
        const dot = document.createElement('i')
        const p = toPct(d.x, d.z)
        dot.style.left = p.left
        dot.style.top = p.top
        doorsHost.appendChild(dot)
      }
    }
  }

  function showTutorialHost(html: string): void {
    const el = host.querySelector<HTMLElement>('#tutorial-host')
    if (!el) return
    el.innerHTML = html
    el.classList.remove('hidden')
  }

  function hideTutorialHost(): void {
    const el = host.querySelector<HTMLElement>('#tutorial-host')
    if (!el) return
    el.innerHTML = ''
    el.classList.add('hidden')
  }

  function showGoalComplete(): void {
    const el = host.querySelector<HTMLElement>('#hud-goal-star')
    if (!el) return
    el.classList.remove('hidden')
    el.classList.remove('pop')
    void el.offsetWidth
    el.classList.add('pop')
    flyStarToCounter(host)
    window.setTimeout(() => el.classList.add('hidden'), 1400)
  }

  function setStars(n: number, pop = false, delta = 0): void {
    const el = host.querySelector<HTMLElement>('#hud-stars')
    const count = host.querySelector('#hud-star-count')
    if (count) count.textContent = String(Math.max(0, n))
    if (pop && el) {
      flyStarToCounter(host)
      el.classList.remove('pop')
      void el.offsetWidth
      el.classList.add('pop')
    }
    if (el && delta < 0) {
      let badge = el.querySelector<HTMLElement>('.star-loss')
      if (!badge) {
        badge = document.createElement('span')
        badge.className = 'star-loss'
        el.appendChild(badge)
      }
      badge.textContent = `−${-delta}`
      badge.classList.remove('show')
      void badge.offsetWidth
      badge.classList.add('show')
      window.setTimeout(() => badge?.classList.remove('show'), 4200)
    }
  }

  function showHint(text: string): void {
    const el = host.querySelector<HTMLElement>('#hud-hint')
    if (!el) return
    el.textContent = text
    el.classList.add('show')
    window.setTimeout(() => el.classList.remove('show'), 3200)
  }

  function showDialogue(line: DialogueLine): void {
    const box = $('#dialogue')
    box.classList.remove('hidden')
    document.body.classList.add('dialogue-active')
    const speaker = (line.speaker ?? '').trim()
    const isNarrator = !!line.narrator || !speaker
    box.classList.toggle('narrator', isNarrator)
    const nameEl = $('#dialogue-name')
    if (isNarrator) {
      nameEl.textContent = ''
      nameEl.classList.add('hidden')
    } else {
      nameEl.textContent = speaker
      nameEl.classList.remove('hidden')
    }
    $('#dialogue-text').textContent = line.text
    // Natural voices for characters only; narration stays text-only
    if (isNarrator) stopVoice()
    else speakLine(line.text, speaker)
    const portrait = $('#dialogue-portrait')
    if (isNarrator) {
      // Narration: no name, no portrait — simple story text only
      portrait.innerHTML = ''
      portrait.classList.add('narrator', 'hidden')
    } else {
      portrait.classList.remove('narrator', 'hidden')
      // Colour disc + initial — never an orange ball placeholder
      portrait.innerHTML = portraitHtml(line.portrait || speaker, speaker)
    }
    sound.play('chime', 0.4)
  }

  function hideDialogue(): void {
    stopVoice()
    host.querySelector('#dialogue')?.classList.add('hidden')
    const choiceOpen = !host.querySelector('#choice-popup')?.classList.contains('hidden')
    if (!choiceOpen) document.body.classList.remove('dialogue-active')
  }

  function showChoices(prompt: string, choices: ChoiceDef[]): void {
    const box = $('#choice-popup')
    box.classList.remove('hidden')
    document.body.classList.add('dialogue-active')
    $('#choice-prompt').textContent = prompt
    const list = $('#choice-list')
    list.innerHTML = ''
    sound.play('pop', 0.45)
    choices.forEach((choice, i) => {
      const btn = document.createElement('button')
      btn.className = 'btn'
      if (i === 1) btn.classList.add('btn-secondary')
      if (i === 2) btn.classList.add('btn-danger-soft')
      btn.textContent = choice.label
      btn.addEventListener('click', () => {
        sound.play('click')
        cb.onChoice(choice)
      })
      list.appendChild(btn)
    })
  }

  function hideChoices(): void {
    host.querySelector('#choice-popup')?.classList.add('hidden')
    const dialogueOpen = !host.querySelector('#dialogue')?.classList.contains('hidden')
    if (!dialogueOpen) document.body.classList.remove('dialogue-active')
  }

  function showPause(): void {
    hideAllScreens()
    showHud()
    $('#screen-pause').classList.remove('hidden')
    syncKidsReturnButtons()
  }

  function showReward(
    stars: number,
    value: string,
    headline: string,
    message: string,
    outcome?: { points?: number; celebrate?: boolean; starsLost?: number; brief?: boolean },
  ): void {
    if (skipNextReward) {
      skipNextReward = false
      return
    }
    const celebrate = outcome?.celebrate !== false && stars > 0
    rewardPainted = true
    const screen = $('#screen-reward')
    screen.classList.toggle('reward-miss', !celebrate)
    show('#screen-reward')
    const starRow = $('#reward-stars')
    starRow.innerHTML = ''
    const count = celebrate ? Math.max(1, Math.min(5, stars || 1)) : 0
    for (let i = 0; i < count; i++) {
      const s = document.createElement('span')
      s.textContent = '⭐'
      starRow.appendChild(s)
    }
    const pointsEl = $('#reward-points')
    if (typeof outcome?.points === 'number') {
      const n = outcome.points
      const lost = outcome.starsLost ?? 0
      const pointLine = `Points: ${n > 0 ? '+' : ''}${n}`
      pointsEl.textContent = lost > 0
        ? `${pointLine}\nStars lost: ${lost}`
        : pointLine
      pointsEl.classList.remove('hidden', 'up', 'down')
      pointsEl.classList.add(lost > 0 || n < 0 ? 'down' : 'up')
    } else {
      pointsEl.classList.add('hidden')
    }
    const pretty = String(value ?? '').replace(/_/g, ' ')
    $('#reward-value').textContent = pretty.charAt(0).toUpperCase() + pretty.slice(1)
    $('#reward-headline').textContent = headline
    const captured = takeCapturedReward()
    const brief = outcome?.brief === true
    const question = brief ? '' : captured.question || peekStoryQuestion()
    const blurb = reflectionBlurb(message, question)
    const msgEl = $('#reward-msg')
    msgEl.textContent = blurb
    msgEl.classList.toggle('hidden', !blurb)
    const qEl = $('#reward-question')
    qEl.textContent = question
    qEl.classList.toggle('hidden', !question)
    const hadithEl = $('#reward-hadith')
    if (brief) {
      hadithEl.classList.add('hidden')
    } else if (captured.hadith) paintHadith(captured.hadith)
    else {
      hadithEl.classList.add('hidden')
      const token = ++rewardToken
      void fetchNotedHadith().then((hadith) => {
        if (token !== rewardToken) return
        if (host.querySelector('#screen-reward')?.classList.contains('hidden')) return
        if (hadith) paintHadith(hadith)
      })
    }
    if (celebrate) {
      burstConfetti($('#confetti'), 72)
      sound.play('level_complete', 0.6)
    }
    syncKidsReturnButtons()
  }

  function paintHadith(hadith: NotedHadith): void {
    const card = $('#reward-hadith')
    $('#reward-hadith-ar').textContent = hadith.arabic
    $('#reward-hadith-en').textContent = hadith.english
    $('#reward-hadith-ref').textContent = hadith.reference
    card.classList.remove('hidden')
  }

  function takeCapturedReward(): { hadith: NotedHadith | null; question: string } {
    const captured = capturedReward
    capturedReward = { hadith: null, question: '' }
    return captured
  }

  function watchHadithOverlay(): void {
    const grab = () => {
      const overlay = document.getElementById('hadith-card-overlay')
      if (!overlay || overlay.dataset.captured === '1') return
      overlay.dataset.captured = '1'
      capturedReward = readHadithOverlay(overlay)
    }
    grab()
    const observer = new MutationObserver(grab)
    observer.observe(document.body, { childList: true })
  }

  function syncSoundToggle(): void {
    const t = $('#sound-toggle')
    t.classList.toggle('on', gameState.soundEnabled)
    t.setAttribute('aria-pressed', String(gameState.soundEnabled))
  }

  function setAgentStatus(
    status: 'live' | 'offline' | 'unknown' | 'hidden' | 'agent' | 'backup',
    reason?: string,
  ): void {
    const el = host.querySelector<HTMLElement>('#agent-status')
    if (!el) return
    if (status === 'hidden') {
      el.classList.add('hidden')
      return
    }
    el.classList.remove('hidden', 'live', 'offline', 'unknown', 'agent', 'backup')
    if (status === 'live' || status === 'agent') {
      el.classList.add('live', 'agent')
      el.textContent = reason ? `Agent: AGENT — ${reason}` : 'Agent: AGENT'
    } else if (status === 'offline' || status === 'backup') {
      el.classList.add('offline', 'backup')
      el.textContent = reason
        ? `Agent: BACKUP — ${reason}`
        : 'Agent: BACKUP — using backup story'
    } else {
      el.classList.add('unknown')
      el.textContent = reason || 'Agent: Preparing…'
    }
  }

  function bindMobilePad(handlers: { setAxis: (x: number, z: number) => void }): void {
    const base = host.querySelector<HTMLElement>('#joy-base')
    const knob = host.querySelector<HTMLElement>('#joy-knob')
    if (!base || !knob) return

    let active = false
    let pid: number | null = null

    const setFromEvent = (e: PointerEvent) => {
      const rect = base.getBoundingClientRect()
      const max = Math.max(36, rect.width * 0.34)
      const cx = rect.left + rect.width / 2
      const cy = rect.top + rect.height / 2
      let dx = e.clientX - cx
      let dy = e.clientY - cy
      const len = Math.hypot(dx, dy)
      if (len > max) {
        dx = (dx / len) * max
        dy = (dy / len) * max
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`
      // Screen: up = forward (-z), right = +x
      handlers.setAxis(dx / max, dy / max)
    }

    const clear = () => {
      active = false
      pid = null
      knob.style.transform = 'translate(0px, 0px)'
      handlers.setAxis(0, 0)
    }

    base.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      active = true
      pid = e.pointerId
      base.setPointerCapture(e.pointerId)
      setFromEvent(e)
    })
    base.addEventListener('pointermove', (e) => {
      if (!active || e.pointerId !== pid) return
      e.preventDefault()
      setFromEvent(e)
    })
    base.addEventListener('pointerup', clear)
    base.addEventListener('pointercancel', clear)
    base.addEventListener('pointerleave', (e) => {
      if (e.pointerId === pid) clear()
    })
  }

  function bindLookPad(onHold: (yaw: number, pitch: number) => () => void): void {
    const bind = (id: string, yaw: number, pitch: number) => {
      const el = host.querySelector<HTMLElement>(id)
      if (!el) return
      let release: (() => void) | null = null
      const start = (e: PointerEvent) => {
        e.preventDefault()
        e.stopPropagation()
        if (release) return
        release = onHold(yaw, pitch)
        try {
          el.setPointerCapture(e.pointerId)
        } catch {
          /* ignore */
        }
      }
      const end = (e: PointerEvent) => {
        if (e.pointerId != null) e.preventDefault()
        release?.()
        release = null
      }
      el.addEventListener('pointerdown', start)
      el.addEventListener('pointerup', end)
      el.addEventListener('pointercancel', end)
    }
    bind('#look-left', -1, 0)
    bind('#look-right', 1, 0)
    bind('#look-up', 0, -1)
    bind('#look-down', 0, 1)
  }

  function setCameraViewLabel(label: string): void {
    const el = host.querySelector('#view-mode-label')
    if (el) el.textContent = label
    const btn = host.querySelector<HTMLButtonElement>('#btn-view')
    if (btn) btn.setAttribute('aria-label', `Camera view: ${label}. Press to change.`)
  }

  return {
    root: host,
    setLoadingProgress,
    showLoading,
    showStoryLoading,
    hideLoading,
    setCityExplore,
    holdOffReward,
    fadeOut,
    fadeIn,
    clearCovers,
    showIntro,
    revealIntroTitle,
    revealIntroPlay,
    resumeIntroVideo,
    stopIntroMedia,
    showMenu,
    showSettings,
    showLibrary,
    showHeroSelect,
    showMap,
    showHud,
    hideHud,
    setTask,
    setTaskPanel,
    setMinimap,
    setStars,
    showHint,
    showTutorialHost,
    hideTutorialHost,
    showGoalComplete,
    showDialogue,
    hideDialogue,
    showChoices,
    hideChoices,
    showPause,
    showReward,
    hideAllScreens,
    bindMobilePad,
    bindLookPad,
    setCameraViewLabel,
    setAgentStatus,
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

function bindZoomHold(host: HTMLElement, sel: string, fire: () => void): void {
  const el = host.querySelector<HTMLElement>(sel)
  if (!el) return
  let timer = 0
  const end = () => {
    if (timer) window.clearInterval(timer)
    timer = 0
  }
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    sound.play('click')
    fire()
    timer = window.setInterval(fire, 150)
  })
  el.addEventListener('pointerup', end)
  el.addEventListener('pointercancel', end)
  el.addEventListener('pointerleave', end)
}

function wire(host: HTMLElement, cb: UICallbacks): void {
  const click = (sel: string, fn: () => void) => {
    host.querySelector(sel)?.addEventListener('click', () => {
      sound.play('click')
      fn()
    })
  }

  click('#btn-intro-play', () => cb.onIntroPlay())
  click('#btn-intro-skip', () => cb.onSkipIntro())
  click('#btn-menu-play', () => cb.onPlay())
  click('#btn-menu-daily-tasks', () => cb.onOpenDailyTasks?.())
  click('#btn-menu-parents', () => {
    window.location.href = '/parent.html'
  })
  click('#btn-menu-library', () => cb.onOpenLibrary?.())
  click('#btn-library-back', () => (cb.onCloseLibrary ? cb.onCloseLibrary() : cb.onBackToMenu()))
  click('#btn-menu-settings', () => cb.onOpenSettings())
  click('#btn-settings-back', () => cb.onCloseSettings())
  click('#btn-hero-yusuf', () => cb.onSelectHero('yusuf'))
  click('#btn-hero-mariyam', () => cb.onSelectHero('mariyam'))
  click('#btn-pause', () => cb.onPause())
  click('#btn-hint', () => cb.onHint())
  click('#btn-view', () => cb.onCycleView?.())
  bindZoomHold(host, '#zoom-in', () => cb.onZoom?.(-0.95))
  bindZoomHold(host, '#zoom-out', () => cb.onZoom?.(0.95))
  click('#btn-back-map', () => cb.onBackToMap())
  click('#btn-resume', () => cb.onResume())
  click('#btn-pause-settings', () => cb.onOpenSettings())
  click('#btn-back-menu', () => cb.onBackToMenu())
  click('#btn-kids-return-pause', () => goKidsReturn())
  click('#btn-kids-return-reward', () => goKidsReturn())
  click('#btn-kids-return-menu', () => goKidsReturn())
  click('#btn-dialogue-next', () => {
    skipVoiceLine()
    cb.onDialogueNext()
  })
  // Tap dialogue panel to skip the spoken line
  host.querySelector('#dialogue')?.addEventListener('click', (e) => {
    const t = e.target as HTMLElement
    if (t?.id === 'btn-dialogue-next' || t?.closest?.('#btn-dialogue-next')) return
    skipVoiceLine()
  })
  click('#btn-reward-continue', () => cb.onRewardContinue())
  click('#btn-reward-explore', () => cb.onExploreCity?.())
  click('#btn-change-hero', () => cb.onChangeHero?.())
  click('#btn-settings-library', () => cb.onOpenLibrary?.())
  click('#btn-settings-reset', () => {
    gameSettings.reset()
    const walk = host.querySelector<HTMLInputElement>('#set-walk')
    const run = host.querySelector<HTMLInputElement>('#set-run')
    const cam = host.querySelector<HTMLInputElement>('#set-cam-dist')
    const sens = host.querySelector<HTMLInputElement>('#set-look-sens')
    const inv = host.querySelector<HTMLInputElement>('#set-invert-y')
    const sfx = host.querySelector<HTMLInputElement>('#set-sfx')
    const voiceOn = host.querySelector<HTMLInputElement>('#set-voice-on')
    const voice = host.querySelector<HTMLInputElement>('#set-voice')
    const d = DEFAULT_SETTINGS
    if (walk) walk.value = String(d.walkSpeedMult)
    if (run) run.value = String(d.runSpeedMult)
    if (cam) cam.value = String(d.cameraDistance)
    if (sens) sens.value = String(d.lookSensitivity)
    if (inv) inv.checked = d.invertY
    if (sfx) sfx.value = String(d.sfxVolume)
    if (voiceOn) voiceOn.checked = d.voiceEnabled
    if (voice) voice.value = String(d.voiceVolume)
    cb.onSettingsChanged?.()
  })
  click('#btn-replay-tutorial', () => cb.onReplayTutorial?.())

  const bindRange = (
    id: string,
    key: 'walkSpeedMult' | 'runSpeedMult' | 'cameraDistance' | 'lookSensitivity' | 'sfxVolume' | 'voiceVolume',
  ) => {
    const el = host.querySelector<HTMLInputElement>(id)
    el?.addEventListener('input', () => {
      gameSettings.set({ [key]: Number(el.value) })
      cb.onSettingsChanged?.()
    })
  }
  bindRange('#set-walk', 'walkSpeedMult')
  bindRange('#set-run', 'runSpeedMult')
  bindRange('#set-cam-dist', 'cameraDistance')
  bindRange('#set-look-sens', 'lookSensitivity')
  bindRange('#set-sfx', 'sfxVolume')
  bindRange('#set-voice', 'voiceVolume')

  host.querySelector('#set-invert-y')?.addEventListener('change', (e) => {
    const checked = (e.target as HTMLInputElement).checked
    gameSettings.set({ invertY: checked })
    cb.onSettingsChanged?.()
  })
  host.querySelector('#set-voice-on')?.addEventListener('change', (e) => {
    const checked = (e.target as HTMLInputElement).checked
    gameSettings.set({ voiceEnabled: checked })
    if (!checked) stopVoice()
    cb.onSettingsChanged?.()
  })

  gameSettings.subscribe(() => {
    const s = gameSettings.get()
    const label = (id: string, text: string) => {
      const el = host.querySelector<HTMLElement>(id)
      if (el) el.textContent = text
    }
    label('#set-walk-val', `${s.walkSpeedMult.toFixed(1)}x`)
    label('#set-run-val', `${s.runSpeedMult.toFixed(1)}x`)
    label('#set-cam-dist-val', s.cameraDistance < 0.34 ? 'Near' : s.cameraDistance > 0.66 ? 'Far' : 'Medium')
    label('#set-look-sens-val', s.lookSensitivity < 0.4 ? 'Slow' : s.lookSensitivity > 0.9 ? 'Fast' : 'Medium')
    label('#set-sfx-val', `${Math.round(s.sfxVolume * 100)}%`)
    label('#set-voice-val', `${Math.round((s.voiceVolume ?? 0.85) * 100)}%`)
    const voiceOn = host.querySelector<HTMLInputElement>('#set-voice-on')
    if (voiceOn) voiceOn.checked = s.voiceEnabled !== false
  })

  host.querySelector('#sound-toggle')?.addEventListener('click', () => {
    sound.play('click')
    cb.onToggleSound(!gameState.soundEnabled)
    const t = host.querySelector('#sound-toggle')!
    t.classList.toggle('on', gameState.soundEnabled)
  })

  host.querySelectorAll<HTMLButtonElement>('#quality-row [data-quality]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sound.play('pop', 0.35)
      const level = (btn.dataset.quality || 'auto') as QualityLevel
      setStoredQuality(level)
      const bridge = (
        window as unknown as {
          __lookQuality?: { set: (l: QualityLevel) => void }
        }
      ).__lookQuality
      bridge?.set(level)
      cb.onQualityChange?.(level)
      host.querySelectorAll('#quality-row [data-quality]').forEach((b) => b.classList.remove('active'))
      btn.classList.add('active')
    })
  })
}

function buildMarkup(): string {
  return `
  <div id="agent-status" class="agent-status hidden" aria-live="polite"></div>

  <div id="screen-loading" class="screen">
    <img class="loading-logo" src="/assets/title.svg" alt="Kanz AI" />
    <div class="loading-title-ar">كنز الأخلاق</div>
    <h1 class="loading-title">Kanz ul Akhlaq</h1>
    <div class="loading-bar"><span id="loading-fill"></span></div>
    <p class="loading-hint"><span class="loading-tip-label">Tip</span>Kindness makes everyone smile!</p>
  </div>

  <div id="screen-fade" class="screen-fade hidden" aria-hidden="true"></div>
  <div id="look-iris" class="look-iris hidden" aria-hidden="true"></div>

  <div id="screen-intro" class="screen hidden">
    <video
      id="intro-video"
      class="intro-video"
      muted
      loop
      playsinline
      preload="auto"
      aria-hidden="true"
    ></video>
    <div class="intro-video-shade" aria-hidden="true"></div>
    <button id="btn-intro-skip" class="btn btn-ghost btn-skip">Skip</button>
    <div class="intro-foreground">
      <div id="intro-title" class="intro-title-wrap">
        <img src="/assets/title.svg" alt="Kanz ul Akhlaq — كنز الأخلاق" />
      </div>
      <div id="intro-actions" class="intro-actions">
        <button id="btn-intro-play" class="btn btn-play">Play</button>
      </div>
    </div>
  </div>

  <div id="screen-menu" class="screen hidden">
    <div class="menu-bg" aria-hidden="true"></div>
    <div class="menu-bg-cloud c1" aria-hidden="true"></div>
    <div class="menu-bg-cloud c2" aria-hidden="true"></div>
    <div class="menu-bg-cloud c3" aria-hidden="true"></div>
    <div class="menu-shell">
      <div class="menu-title">
        <img src="/assets/title.svg" alt="Kanz AI — Kanz ul Akhlaq" />
      </div>
      <div class="menu-actions">
        <button id="btn-menu-play" class="btn btn-play">Play today's story</button>
        <button id="btn-menu-daily-tasks" class="btn btn-secondary" type="button">Daily Tasks</button>
        <button id="btn-menu-parents" class="btn btn-secondary">Parents</button>
        <button id="btn-menu-progress" class="btn btn-secondary">Progress</button>
        <button id="btn-menu-library" class="btn btn-secondary">Library</button>
      </div>
    </div>
    <button id="btn-menu-settings" class="menu-gear" type="button" aria-label="Settings">⚙</button>
  </div>

  <div id="screen-progress" class="screen hidden">
    <div id="progress-in-game"></div>
  </div>

  <div id="screen-library" class="screen hidden">
    <div class="library-shell">
      <h2 class="screen-heading">Library</h2>
      <p class="screen-sub">Dev: launch any authored episode.</p>
      <div id="library-list" class="library-list"></div>
      <button id="btn-library-back" class="btn btn-secondary" style="margin-top:16px">Back</button>
    </div>
  </div>

  <div id="screen-hero" class="screen hidden">
    <div class="hero-select-shell">
      <h2 class="screen-heading">Who will you play as?</h2>
      <p class="screen-sub">Pick your hero for this adventure.</p>
      <div class="hero-cards">
        <button id="btn-hero-yusuf" class="hero-card yusuf">
          <div class="hero-avatar">👦</div>
          <h3>Yusuf</h3>
          <p>Brave and cheerful</p>
        </button>
        <button id="btn-hero-mariyam" class="hero-card mariyam">
          <div class="hero-avatar">👧</div>
          <h3>Mariyam</h3>
          <p>Kind and curious</p>
        </button>
      </div>
    </div>
  </div>

  <div id="screen-map" class="screen hidden" aria-hidden="true">
    <!-- Legacy 2D grid kept hidden; home screen is the 3D city map -->
    <div id="map-grid" class="map-grid"></div>
  </div>

  <div id="hud" class="hud hidden">
    <div class="hud-left">
      <button id="btn-back-map" class="btn-back-map" type="button" aria-label="Open city map">
        <span class="map-btn-label">Map</span>
      </button>
      <div class="hud-stars" id="hud-stars">
        <span class="star-icon">⭐</span>
        <span id="hud-star-count">0</span>
      </div>
    </div>
    <div class="hud-top hud-task-panel" id="hud-task-panel">
      <div id="hud-task-title" class="hud-task-title"></div>
      <div id="hud-task" class="hud-task-goal"></div>
      <div id="hud-task-step" class="hud-task-step hidden"></div>
    </div>
    <div id="hud-minimap" class="hud-minimap hidden" aria-label="Where you are">
      <div class="mm-doors"></div>
      <i class="mm-goal hidden"></i>
      <i class="mm-hero"></i>
    </div>
    <div id="hud-goal-star" class="hud-goal-star hidden" aria-hidden="true">⭐</div>
    <div class="hud-actions">
      <button id="btn-view" class="btn btn-secondary" type="button" aria-label="Camera view: Behind. Press to change.">
        View
        <em id="view-mode-label">Behind</em>
      </button>
      <button id="btn-hint" class="btn btn-ghost">Hint</button>
      <button id="btn-pause" class="btn btn-secondary">Pause</button>
    </div>
    <div id="hud-hint" class="hud-hint"></div>
    <div class="mobile-pad" aria-label="Move">
      <div id="joy-base" class="joy-base">
        <div id="joy-knob" class="joy-knob"></div>
      </div>
    </div>
    <div class="look-pad" aria-label="Turn to look around">
      <button id="look-up" class="look-btn" type="button" aria-label="Look up">▲</button>
      <button id="look-left" class="look-btn" type="button" aria-label="Turn left">◀</button>
      <span class="look-pad-label">Turn</span>
      <button id="look-right" class="look-btn" type="button" aria-label="Turn right">▶</button>
      <button id="look-down" class="look-btn" type="button" aria-label="Look down">▼</button>
    </div>
    <div class="zoom-pad" aria-label="Zoom">
      <span class="zoom-pad-label">Zoom</span>
      <button id="zoom-in" class="zoom-btn" type="button" aria-label="Zoom in, come closer">+</button>
      <button id="zoom-out" class="zoom-btn" type="button" aria-label="Zoom out, step back">−</button>
    </div>
  </div>

  <div id="tutorial-host" class="tutorial-host hidden"></div>

  <div id="dialogue" class="dialogue hidden">
    <div id="dialogue-portrait" class="dialogue-portrait">✨</div>
    <div class="dialogue-body">
      <p id="dialogue-name" class="dialogue-name">Friend</p>
      <p id="dialogue-text" class="dialogue-text"></p>
    </div>
    <button id="btn-dialogue-next" class="btn">Next</button>
  </div>

  <div id="choice-popup" class="choice-popup hidden">
    <h2 id="choice-prompt">What will you do?</h2>
    <div id="choice-list"></div>
  </div>

  <div id="screen-pause" class="overlay-panel hidden">
    <div class="panel-card">
      <h2>Paused</h2>
      <div class="stack">
        <button id="btn-resume" class="btn btn-play">Resume</button>
        <button id="btn-pause-settings" class="btn btn-secondary">Settings</button>
        <button id="btn-back-menu" class="btn btn-ghost">Back to menu</button>
        <button id="btn-kids-return-pause" class="btn btn-play kids-return-btn hidden" type="button">Back to Kanz AI</button>
      </div>
    </div>
  </div>

  <div id="screen-settings" class="overlay-panel hidden">
    <div class="panel-card settings-card">
      <h2>Settings</h2>
      <div class="toggle-row">
        <span>Sound</span>
        <button id="sound-toggle" class="toggle on" aria-pressed="true" aria-label="Toggle sound"></button>
      </div>
      <div class="setting-row">
        <span>Graphics quality</span>
        <div class="quality-row" id="quality-row">
          <button type="button" class="btn btn-ghost" data-quality="auto">Auto</button>
          <button type="button" class="btn btn-ghost" data-quality="low">Low</button>
          <button type="button" class="btn btn-ghost" data-quality="medium">Medium</button>
          <button type="button" class="btn btn-ghost" data-quality="high">High</button>
        </div>
      </div>
      <label class="setting-row">
        <span>Walk speed <em id="set-walk-val">1.0x</em></span>
        <input id="set-walk" type="range" min="0.5" max="2" step="0.1" value="1" />
      </label>
      <label class="setting-row">
        <span>Run speed <em id="set-run-val">1.0x</em></span>
        <input id="set-run" type="range" min="0.5" max="2" step="0.1" value="1" />
      </label>
      <label class="setting-row">
        <span>Camera distance <em id="set-cam-dist-val">Medium</em></span>
        <input id="set-cam-dist" type="range" min="0" max="1" step="0.05" value="0.55" />
      </label>
      <label class="setting-row">
        <span>Look sensitivity <em id="set-look-sens-val">Medium</em></span>
        <input id="set-look-sens" type="range" min="0.15" max="1.5" step="0.05" value="0.55" />
      </label>
      <label class="setting-row setting-check">
        <span>Invert vertical look</span>
        <input id="set-invert-y" type="checkbox" />
      </label>
      <label class="setting-row">
        <span>Sound effects <em id="set-sfx-val">80%</em></span>
        <input id="set-sfx" type="range" min="0" max="1" step="0.05" value="0.8" />
      </label>
      <label class="setting-row setting-check">
        <span>Spoken voices</span>
        <input id="set-voice-on" type="checkbox" checked />
      </label>
      <label class="setting-row">
        <span>Voice volume <em id="set-voice-val">85%</em></span>
        <input id="set-voice" type="range" min="0" max="1" step="0.05" value="0.85" />
      </label>
      <div class="stack">
        <button id="btn-change-hero" class="btn btn-secondary" type="button">Change hero</button>
        <button id="btn-replay-tutorial" class="btn btn-secondary" type="button">Replay tutorial</button>
        <button id="btn-settings-library" class="btn btn-ghost" type="button">Library</button>
        <button id="btn-settings-reset" class="btn btn-secondary" type="button">Reset to default</button>
        <button id="btn-settings-back" class="btn">Done</button>
      </div>
    </div>
  </div>

  <div id="screen-story-loading" class="screen hidden">
    <div class="story-load-card">
      <div id="story-load-scene" class="story-load-scene" aria-hidden="true">
        <div class="story-sun"></div>
        <div class="story-cloud c1"></div>
        <div class="story-cloud c2"></div>
        <div id="story-load-emoji" class="story-load-emoji">📖</div>
      </div>
      <h1 class="story-load-title">Your story is getting ready...</h1>
      <p id="story-load-place-name" class="story-load-sub"></p>
    </div>
  </div>

  <div id="screen-reward" class="screen hidden">
    <div id="confetti" class="confetti"></div>
    <div class="reward-card">
      <div id="reward-stars" class="reward-stars"></div>
      <p id="reward-points" class="reward-points hidden"></p>
      <p id="reward-value" class="reward-value"></p>
      <h2 id="reward-headline" class="reward-headline">You did it!</h2>
      <p id="reward-msg" class="reward-msg"></p>
      <p id="reward-question" class="reward-question hidden"></p>
      <div id="reward-hadith" class="reward-hadith hidden">
        <p id="reward-hadith-ar" lang="ar" dir="rtl"></p>
        <p id="reward-hadith-en"></p>
        <p id="reward-hadith-ref"></p>
      </div>
      <p class="reward-tomorrow">Come back tomorrow for a new story!</p>
      <div class="reward-actions">
        <button id="btn-kids-return-reward" class="btn btn-play kids-return-btn hidden" type="button">Back to Kanz AI</button>
        <button id="btn-reward-continue" class="btn btn-play">Play again</button>
        <button id="btn-reward-explore" class="btn btn-ghost reward-explore" type="button">Explore the city</button>
      </div>
    </div>
  </div>
  `
}

const PLACE_EMOJI: Record<string, string> = {
  home: '🏠',
  mosque: '🕌',
  school: '🏫',
  park: '🌳',
  market: '🧺',
  kitchen: '🍲',
  bedroom: '🛏️',
  city: '🏙️',
  outdoor: '🌿',
}

const PLACE_LABEL: Record<string, string> = {
  home: 'Home',
  mosque: 'The mosque',
  school: 'School',
  park: 'The park',
  market: 'The market',
  kitchen: 'The kitchen',
  bedroom: 'The bedroom',
  city: 'The city',
  outdoor: 'The yard',
}

function placeKey(place?: string): string {
  const p = (place || '').toLowerCase()
  if (!p) return ''
  if (p.includes('mosque')) return 'mosque'
  if (p.includes('school')) return 'school'
  if (p.includes('market')) return 'market'
  if (p.includes('park')) return 'park'
  if (p.includes('kitchen')) return 'kitchen'
  if (p.includes('bed')) return 'bedroom'
  if (p.includes('city')) return 'city'
  if (p.includes('outdoor') || p.includes('yard')) return 'outdoor'
  if (p.includes('home') || p.includes('living')) return 'home'
  return ''
}

function reflectionBlurb(message: string, question: string): string {
  let text = (message || '').trim()
  if (!text) return ''
  if (question && text.includes(question)) text = text.replace(question, '').trim()
  return text.replace(/\n{3,}/g, '\n\n').trim()
}

function readHadithOverlay(overlay: HTMLElement): { hadith: NotedHadith | null; question: string } {
  const paragraphs = [...overlay.querySelectorAll('p')].map((p) => (p.textContent || '').trim())
  const arabic = overlay.querySelector('[lang="ar"]')?.textContent?.trim() || ''
  let english = ''
  let reference = ''
  let question = ''
  if (arabic) {
    english = paragraphs[1] || ''
    reference = paragraphs[2] || ''
    question = paragraphs.find((line, i) => i > 2 && line && line !== 'Think about it') || ''
  } else {
    question = paragraphs.find((line) => line && line !== 'Think about it') || ''
  }
  const hadith =
    arabic && english ? { arabic, english, reference } : null
  return { hadith, question }
}

function shade(hex: string, percent: number): string {
  const n = parseInt(hex.replace('#', ''), 16)
  const r = Math.min(255, Math.max(0, ((n >> 16) & 0xff) + percent))
  const g = Math.min(255, Math.max(0, ((n >> 8) & 0xff) + percent))
  const b = Math.min(255, Math.max(0, (n & 0xff) + percent))
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`
}


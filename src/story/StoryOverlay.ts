import { colorForCharacter, portraitHtml } from '../game/softCharacter'
import {
  isSilentNarrator,
  isStorytellerSpeaker,
  isVoiceEnabled,
  speakLine,
  skipVoiceLine,
  stopVoice,
} from '../audio/voice'
import { playCachedLine, stopCachedVoice } from './lineVoice'

/**
 * Story-owned HUD overlays (letterbox, skip, subtitles, problem card, find/search, choice cards).
 * Injected into document.body — does not edit src/ui/.
 */

const STYLE_ID = 'story-overlay-style'
const ROOT_ID = 'story-overlay-root'

function choiceIcon(label: string, index: number): string {
  const s = label.toLowerCase()
  if (/help|kind|share|give|care|hug/.test(s)) return '🤝'
  if (/honest|truth|tell|sorry|admit/.test(s)) return '💛'
  if (/think|wait|ask|wonder/.test(s)) return '💭'
  if (/ignore|leave|walk away|hide/.test(s)) return '🚪'
  if (/angry|shout|blame|yell/.test(s)) return '😠'
  return ['💛', '🌟', '🤝', '🌈'][index % 4]
}

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
#${ROOT_ID}{position:fixed;inset:0;pointer-events:none;z-index:40;font-family:"Segoe UI",system-ui,sans-serif}
#${ROOT_ID} .so-fade{position:absolute;inset:0;background:#1a1c24;opacity:0;pointer-events:none;transition:opacity .32s ease}
#${ROOT_ID} .so-letterbox{position:absolute;left:0;right:0;height:11vh;background:#0a0a0c;opacity:0;transition:opacity .35s ease;pointer-events:none}
#${ROOT_ID} .so-letterbox.top{top:0}
#${ROOT_ID} .so-letterbox.bottom{bottom:0}
#${ROOT_ID} .so-letterbox.on{opacity:.92}
body.kanz-embed #${ROOT_ID} .so-letterbox{height:0;opacity:0!important}
/* Kids-app chrome (Back / title / Library) covers the top ~56px of the iframe. */
body.kanz-embed #${ROOT_ID} .so-skip{top:calc(58px + env(safe-area-inset-top,0px));right:10px;padding:10px 16px;font-size:16px}
body.kanz-embed #${ROOT_ID} .so-skip-hint{top:calc(60px + env(safe-area-inset-top,0px));font-size:12px}
body.kanz-embed #${ROOT_ID} .so-subs{bottom:calc(16px + env(safe-area-inset-bottom,0px));width:min(920px,96vw);gap:10px;align-items:flex-end}
body.kanz-embed #${ROOT_ID} .so-portrait{width:52px;height:52px}
body.kanz-embed #${ROOT_ID} .so-portrait .portrait-disc{width:52px;height:52px;font-size:22px}
body.kanz-embed #${ROOT_ID} .so-bubble{padding:12px 14px;border-radius:16px;min-width:0}
body.kanz-embed #${ROOT_ID} .so-name{font-size:15px;margin-bottom:2px}
body.kanz-embed #${ROOT_ID} .so-text{font-size:17px;line-height:1.35;font-weight:700}
@media (max-width:420px){
  #${ROOT_ID} .so-subs{width:min(920px,96vw);gap:8px;align-items:flex-end}
  #${ROOT_ID} .so-portrait{width:48px;height:48px}
  #${ROOT_ID} .so-portrait .portrait-disc{width:48px;height:48px;font-size:20px}
  #${ROOT_ID} .so-bubble{padding:10px 12px;border-radius:14px;min-width:0}
  #${ROOT_ID} .so-name{font-size:14px}
  #${ROOT_ID} .so-text{font-size:16px;line-height:1.35}
}
#${ROOT_ID} .so-tap{position:absolute;inset:0;z-index:1;border:0;background:transparent;pointer-events:none;cursor:pointer}
#${ROOT_ID} .so-tap.on{pointer-events:auto}
#${ROOT_ID} .so-skip{position:absolute;z-index:5;top:calc(11vh + 12px);right:18px;pointer-events:auto;padding:12px 22px;border:0;border-radius:12px;background:rgba(20,20,28,.72);color:#fff;font-size:20px;font-weight:800;cursor:pointer;opacity:0;transition:opacity .25s}
#${ROOT_ID} .so-skip.on{opacity:1}
#${ROOT_ID} .so-skip:hover{background:rgba(40,40,55,.9)}
#${ROOT_ID} .so-skip-hint{position:absolute;z-index:5;top:calc(11vh + 14px);left:50%;transform:translateX(-50%);pointer-events:none;padding:4px 12px;border-radius:999px;background:rgba(10,12,18,.55);color:#fff;font-size:14px;font-weight:700;letter-spacing:.01em;opacity:0;transition:opacity .25s}
#${ROOT_ID} .so-skip-hint.on{opacity:.92}
#${ROOT_ID} .so-subs{position:absolute;left:50%;bottom:calc(11vh + 28px);transform:translateX(-50%);width:min(920px,94vw);pointer-events:none;display:none;align-items:flex-end;gap:16px}
#${ROOT_ID} .so-subs.on{display:flex}
#${ROOT_ID} .so-portrait{width:84px;height:84px;border-radius:50%;overflow:hidden;flex-shrink:0;background:#333}
#${ROOT_ID} .so-portrait .portrait-disc{width:84px;height:84px;display:flex;align-items:center;justify-content:center;font-size:36px;font-weight:800;color:#fff}
#${ROOT_ID} .so-bubble{flex:1;background:rgba(10,12,20,.9);color:#fff;border-radius:20px;padding:16px 22px;box-shadow:0 8px 24px rgba(0,0,0,.35)}
#${ROOT_ID} .so-name{font-size:22px;font-weight:800;letter-spacing:.01em;margin-bottom:4px}
#${ROOT_ID} .so-text{font-size:30px;font-weight:700;line-height:1.28;color:#fff}
#${ROOT_ID} .so-card{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) scale(.92);width:min(440px,90vw);pointer-events:auto;display:none;flex-direction:column;align-items:center;gap:14px;padding:28px 26px 24px;border-radius:22px;background:linear-gradient(160deg,#fff8e7 0%,#ffe0b2 45%,#ffcc80 100%);box-shadow:0 18px 48px rgba(0,0,0,.28),inset 0 1px 0 rgba(255,255,255,.7);opacity:0;transition:opacity .4s ease,transform .45s cubic-bezier(.2,.8,.2,1)}
#${ROOT_ID} .so-card.on{display:flex;opacity:1;transform:translate(-50%,-50%) scale(1)}
#${ROOT_ID} .so-card-title{font-size:26px;font-weight:800;color:#5d4037;text-align:center;line-height:1.2}
#${ROOT_ID} .so-card-goal{font-size:16px;color:#6d4c41;text-align:center;line-height:1.4}
#${ROOT_ID} .so-card-btn{margin-top:6px;padding:12px 28px;border:0;border-radius:12px;background:#ef6c00;color:#fff;font-size:16px;font-weight:700;cursor:pointer}
#${ROOT_ID} .so-card-btn:hover{background:#e65100}
#${ROOT_ID} .so-search{position:absolute;left:50%;bottom:18%;transform:translateX(-50%);pointer-events:auto;display:none;padding:14px 28px;border:0;border-radius:14px;background:#43a047;color:#fff;font-size:18px;font-weight:700;cursor:pointer;box-shadow:0 8px 22px rgba(0,0,0,.25)}
#${ROOT_ID} .so-search.on{display:block}
#${ROOT_ID} .so-action{position:absolute;left:50%;bottom:18%;transform:translateX(-50%);pointer-events:auto;display:none;padding:14px 28px;border:0;border-radius:14px;background:#0288d1;color:#fff;font-size:18px;font-weight:700;cursor:pointer;box-shadow:0 8px 22px rgba(0,0,0,.25)}
#${ROOT_ID} .so-action.on{display:block}
#${ROOT_ID} .so-clue{position:absolute;left:50%;top:22%;transform:translateX(-50%);width:min(420px,88vw);pointer-events:auto;display:none;padding:16px 18px;border-radius:14px;background:rgba(255,253,231,.95);color:#5d4037;font-size:16px;box-shadow:0 10px 28px rgba(0,0,0,.22)}
#${ROOT_ID} .so-clue.on{display:block}
#${ROOT_ID} .so-clue button{margin-top:10px;padding:8px 16px;border:0;border-radius:8px;background:#ffa000;color:#fff;font-weight:600;cursor:pointer}
#${ROOT_ID} .so-choices{position:absolute;inset:0;z-index:6;display:none;align-items:center;justify-content:center;pointer-events:auto;background:rgba(8,10,18,.28);padding:24px}
#${ROOT_ID} .so-choices.on{display:flex}
#${ROOT_ID} .so-choices-inner{display:flex;flex-direction:column;gap:16px;width:min(640px,94vw)}
#${ROOT_ID} .so-choices-prompt{text-align:center;color:#fff;font-size:28px;font-weight:800;margin-bottom:8px;text-shadow:0 2px 8px rgba(0,0,0,.5)}
#${ROOT_ID} .so-opt{display:flex;align-items:center;gap:16px;min-height:92px;padding:18px 22px;border:0;border-radius:22px;font-size:24px;font-weight:800;cursor:pointer;color:#3e2723;background:linear-gradient(180deg,#fffde7,#ffe082);box-shadow:0 10px 24px rgba(0,0,0,.22);opacity:0;transform:translateY(46px);animation:so-card-in .48s cubic-bezier(.2,.8,.2,1) forwards}
#${ROOT_ID} .so-opt-icon{font-size:40px;width:56px;text-align:center;flex-shrink:0}
#${ROOT_ID} .so-opt-label{text-align:left;line-height:1.25}
#${ROOT_ID} .so-opt:nth-child(2){animation-delay:.04s}
#${ROOT_ID} .so-opt:nth-child(3){background:linear-gradient(180deg,#e8f5e9,#a5d6a7);animation-delay:.12s}
#${ROOT_ID} .so-opt:nth-child(4){background:linear-gradient(180deg,#e3f2fd,#90caf9);animation-delay:.2s}
#${ROOT_ID} .so-opt:hover{filter:brightness(1.05)}
@keyframes so-card-in{to{opacity:1;transform:translateY(0)}}
#${ROOT_ID} .so-hand{position:absolute;z-index:7;width:76px;height:76px;margin:-78px 0 0 -38px;border:0;padding:0;background:transparent;font-size:58px;line-height:1;pointer-events:auto;display:none;cursor:pointer;filter:drop-shadow(0 3px 2px rgba(0,0,0,.4));animation:so-hand-bob .7s ease-in-out infinite}
#${ROOT_ID} .so-hand.on{display:block}
@keyframes so-hand-bob{50%{transform:translateY(10px)}}
#${ROOT_ID} .so-cards{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);z-index:6;width:min(980px,96vw);display:none;flex-direction:column;align-items:center;gap:12px;pointer-events:none}
#${ROOT_ID} .so-cards.on{display:flex}
#${ROOT_ID} .so-cards-prompt{pointer-events:none;padding:8px 18px;border-radius:999px;background:rgba(10,12,20,.72);color:#fff;font-size:22px;font-weight:800;text-shadow:0 1px 3px rgba(0,0,0,.4)}
#${ROOT_ID} .so-cards-row{display:flex;flex-wrap:wrap;justify-content:center;gap:14px;width:100%}
#${ROOT_ID} .so-acard{pointer-events:auto;display:flex;align-items:center;gap:12px;min-height:74px;max-width:420px;flex:1 1 240px;padding:14px 20px;border:3px solid rgba(255,255,255,.85);border-radius:22px;font-size:21px;font-weight:800;line-height:1.2;color:#3e2723;text-align:left;cursor:pointer;background:linear-gradient(180deg,#fffde7,#ffd54f);box-shadow:0 10px 22px rgba(0,0,0,.28);opacity:0;transform:translateY(30px);animation:so-card-in .42s cubic-bezier(.2,.8,.2,1) forwards}
#${ROOT_ID} .so-acard:nth-child(2){background:linear-gradient(180deg,#e8f5e9,#81c784);animation-delay:.07s}
#${ROOT_ID} .so-acard:nth-child(3){background:linear-gradient(180deg,#e3f2fd,#64b5f6);animation-delay:.14s}
#${ROOT_ID} .so-acard:nth-child(4){background:linear-gradient(180deg,#fce4ec,#f48fb1);animation-delay:.21s}
#${ROOT_ID} .so-acard:hover{filter:brightness(1.06);transform:translateY(-2px)}
#${ROOT_ID} .so-acard:active{transform:scale(.97)}
#${ROOT_ID} .so-acard-icon{font-size:36px;flex-shrink:0;width:44px;text-align:center}
body.story-playing .action-prompt,
body.story-playing #btn-action-prompt,
body.story-playing #story-overlay-root .so-hand,
body.story-playing #story-overlay-root .so-search{display:none!important}
/* Keep .so-action available — wave/jump prompts must stay tappable in stories. */
body:has(#dialogue:not(.hidden)) #btn-action-prompt,
body.story-talking #btn-action-prompt{display:none!important;visibility:hidden!important;pointer-events:none!important}
`
  document.head.appendChild(style)
}

export interface StoryOverlay {
  root: HTMLElement
  setLetterbox(on: boolean): void
  showSkip(onClick: () => void): void
  hideSkip(): void
  /** Full-screen tap advances one line. Pass null to turn it off. */
  setCutsceneTap(onTap: (() => void) | null): void
  /** Short fade down, run `atMid` while the picture is soft, then fade up. */
  fadeDip(atMid: () => void): Promise<void>
  /** Instant cut for dialogue beats — no blackout between shots. */
  hardCut(atMid: () => void): Promise<void>
  /**
   * Show one spoken line. Returns true when a voice clip is actually playing
   * and `onVoiceEnd` will fire later. False means there is no voice.
   */
  showSubtitle(
    speaker: string,
    text: string,
    portrait?: string,
    speak?: boolean,
    onVoiceEnd?: () => void,
  ): boolean
  /** Small "tap to skip" hint, the first time in this browser only. */
  showTapSkipHint(): void
  hideTapSkipHint(): void
  hideSubtitle(): void
  showProblemCard(title: string, goal: string): Promise<void>
  hideProblemCard(): void
  showSearch(onClick: () => void): void
  hideSearch(): void
  showActionPrompt(label: string, onClick: () => void): void
  hideActionPrompt(): void
  showClue(text: string): Promise<void>
  hideClue(): void
  showBigChoices(
    prompt: string,
    options: Array<{ id: string; label: string; icon?: string }>,
  ): Promise<string>
  hideChoices(): void
  setScreenArrow(x: number, y: number, visible: boolean): void
  /** Tap on the hand icon (same as tapping the glowing goal). */
  setGoalTap(onTap: (() => void) | null): void
  /**
   * Big friendly action cards at the bottom ("Go to Shamma and ask").
   * Resolves with the chosen card id, or null if the cards were hidden.
   */
  showActionCards(
    prompt: string,
    cards: Array<{ id: string; label: string; icon?: string }>,
  ): Promise<string | null>
  hideActionCards(): void
  dispose(): void
}

export function createStoryOverlay(): StoryOverlay {
  ensureStyles()
  document.getElementById(ROOT_ID)?.remove()
  const root = document.createElement('div')
  root.id = ROOT_ID
  root.innerHTML = `
    <div class="so-fade"></div>
    <div class="so-letterbox top"></div>
    <div class="so-letterbox bottom"></div>
    <button type="button" class="so-tap" aria-label="Next line"></button>
    <button type="button" class="so-skip">Skip</button>
    <div class="so-skip-hint">tap to skip</div>
    <div class="so-subs">
      <div class="so-portrait"></div>
      <div class="so-bubble"><div class="so-name"></div><div class="so-text"></div></div>
    </div>
    <div class="so-card">
      <div class="so-card-title"></div>
      <div class="so-card-goal"></div>
      <button type="button" class="so-card-btn">Let's go!</button>
    </div>
    <button type="button" class="so-search">Search (E)</button>
    <button type="button" class="so-action">Wave (Q)</button>
    <div class="so-clue"><div class="so-clue-text"></div><button type="button">OK</button></div>
    <div class="so-choices"><div class="so-choices-inner">
      <div class="so-choices-prompt"></div>
    </div></div>
    <button type="button" class="so-hand" aria-label="Tap the glowing spot">👆</button>
    <div class="so-cards"><div class="so-cards-prompt"></div><div class="so-cards-row"></div></div>
  `
  document.body.appendChild(root)

  const topBar = root.querySelector('.so-letterbox.top') as HTMLElement
  const botBar = root.querySelector('.so-letterbox.bottom') as HTMLElement
  const fadeEl = root.querySelector('.so-fade') as HTMLElement
  const tapBtn = root.querySelector('.so-tap') as HTMLButtonElement
  const skipBtn = root.querySelector('.so-skip') as HTMLButtonElement
  const skipHint = root.querySelector('.so-skip-hint') as HTMLElement
  const TAP_SKIP_KEY = 'kanzulakhlaq.tapSkipHint'
  const subs = root.querySelector('.so-subs') as HTMLElement
  const portrait = root.querySelector('.so-portrait') as HTMLElement
  const nameEl = root.querySelector('.so-name') as HTMLElement
  const textEl = root.querySelector('.so-text') as HTMLElement
  const card = root.querySelector('.so-card') as HTMLElement
  const cardTitle = root.querySelector('.so-card-title') as HTMLElement
  const cardGoal = root.querySelector('.so-card-goal') as HTMLElement
  const cardBtn = root.querySelector('.so-card-btn') as HTMLButtonElement
  const searchBtn = root.querySelector('.so-search') as HTMLButtonElement
  const actionBtn = root.querySelector('.so-action') as HTMLButtonElement
  const clue = root.querySelector('.so-clue') as HTMLElement
  const clueText = root.querySelector('.so-clue-text') as HTMLElement
  const clueBtn = clue.querySelector('button') as HTMLButtonElement
  const choices = root.querySelector('.so-choices') as HTMLElement
  const choicesInner = root.querySelector('.so-choices-inner') as HTMLElement
  const choicesPrompt = root.querySelector('.so-choices-prompt') as HTMLElement
  const hand = root.querySelector('.so-hand') as HTMLButtonElement
  const cardsEl = root.querySelector('.so-cards') as HTMLElement
  const cardsPrompt = root.querySelector('.so-cards-prompt') as HTMLElement
  const cardsRow = root.querySelector('.so-cards-row') as HTMLElement
  let cardsResolve: ((id: string | null) => void) | null = null
  let goalTap: (() => void) | null = null
  hand.addEventListener('click', (ev) => {
    ev.preventDefault()
    ev.stopPropagation()
    goalTap?.()
  })

  let skipHandler: (() => void) | null = null
  let tapHandler: (() => void) | null = null
  let searchHandler: (() => void) | null = null
  let actionHandler: (() => void) | null = null

  skipBtn.addEventListener('click', (ev) => {
    ev.stopPropagation()
    skipVoiceLine()
    stopCachedVoice()
    skipHandler?.()
  })
  tapBtn.addEventListener('click', (ev) => {
    ev.preventDefault()
    tapHandler?.()
  })
  searchBtn.addEventListener('click', () => searchHandler?.())
  actionBtn.addEventListener('click', () => actionHandler?.())

  return {
    root,
    setLetterbox(on) {
      topBar.classList.toggle('on', on)
      botBar.classList.toggle('on', on)
      document.body.classList.toggle('cutscene-active', on)
    },
    showSkip(onClick) {
      skipHandler = onClick
      skipBtn.classList.add('on')
    },
    hideSkip() {
      skipHandler = null
      skipBtn.classList.remove('on')
    },
    setCutsceneTap(onTap) {
      tapHandler = onTap
      tapBtn.classList.toggle('on', !!onTap)
    },
    fadeDip(atMid) {
      fadeEl.style.transition = 'opacity .28s ease'
      fadeEl.style.opacity = '0.55'
      return new Promise<void>((resolve) => {
        let settled = false
        const resolveOnce = () => {
          if (settled) return
          settled = true
          fadeEl.style.opacity = '0'
          resolve()
        }
        // Hard safety — never leave the cutscene frozen on a black dip.
        window.setTimeout(resolveOnce, 1200)
        const finish = () => {
          fadeEl.style.opacity = '0'
          window.setTimeout(resolveOnce, 280)
        }
        window.setTimeout(() => {
          try {
            atMid()
          } catch (err) {
            console.warn('[story] shot fade', err)
          }
          finish()
        }, 280)
      })
    },
    hardCut(atMid) {
      fadeEl.style.transition = 'none'
      fadeEl.style.opacity = '0'
      return new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          try {
            atMid()
          } catch (err) {
            console.warn('[story] shot cut', err)
          }
          resolve()
        })
      })
    },
    showSubtitle(speaker, text, portraitId, speak = true, onVoiceEnd) {
      const who = (speaker || '').trim()
      const storyteller = isStorytellerSpeaker(who)
      const isNarrator = isSilentNarrator(who) && !storyteller
      const line = (text || '').replace(/\s*\n\s*/g, ' ').trim()
      nameEl.textContent = isNarrator ? '' : storyteller ? 'Storyteller' : who
      textEl.textContent = line
      if (isNarrator || storyteller) {
        portrait.innerHTML = ''
        portrait.style.display = 'none'
        nameEl.style.color = storyteller ? '#7c3aed' : ''
      } else {
        const color = colorForCharacter(portraitId || who)
        portrait.style.display = ''
        portrait.style.boxShadow = `0 0 0 4px ${color}`
        portrait.innerHTML = portraitHtml(portraitId || who, who)
        nameEl.style.color = color
      }
      subs.classList.add('on')
      const canSpeak = speak && !isNarrator && isVoiceEnabled() && !!line
      if (canSpeak) {
        // Never block story timing on voice. TTS is slow and iframe autoplay is flaky —
        // play audio as a bonus; callers advance on a short reading hold / tap.
        const played = playCachedLine(line, who)
        if (!played) speakLine(line, who)
        onVoiceEnd?.()
        return false
      }
      stopVoice()
      stopCachedVoice()
      onVoiceEnd?.()
      return false
    },
    showTapSkipHint() {
      try {
        if (localStorage.getItem(TAP_SKIP_KEY) === '1') return
        localStorage.setItem(TAP_SKIP_KEY, '1')
      } catch {
        if (skipHint.dataset.seen === '1') return
        skipHint.dataset.seen = '1'
      }
      skipHint.classList.add('on')
    },
    hideTapSkipHint() {
      skipHint.classList.remove('on')
    },
    hideSubtitle() {
      stopVoice()
      stopCachedVoice()
      subs.classList.remove('on')
      skipHint.classList.remove('on')
    },
    showProblemCard(title, goal) {
      return new Promise((resolve) => {
        cardTitle.textContent = title
        cardGoal.textContent = goal
        card.classList.add('on')
        let settled = false
        const done = () => {
          if (settled) return
          settled = true
          cardBtn.removeEventListener('click', done)
          window.clearTimeout(auto)
          card.classList.remove('on')
          resolve()
        }
        cardBtn.addEventListener('click', done)
        // Short auto-continue — kids should not sit on this card for seconds.
        const auto = window.setTimeout(done, 1800)
      })
    },
    hideProblemCard() {
      card.classList.remove('on')
    },
    showSearch(onClick) {
      searchHandler = onClick
      searchBtn.textContent = 'Search (E)'
      searchBtn.classList.add('on')
      actionBtn.classList.remove('on')
    },
    hideSearch() {
      searchHandler = null
      searchBtn.classList.remove('on')
    },
    showActionPrompt(label, onClick) {
      actionHandler = onClick
      actionBtn.textContent = label
      actionBtn.classList.add('on')
      searchBtn.classList.remove('on')
    },
    hideActionPrompt() {
      actionHandler = null
      actionBtn.classList.remove('on')
    },
    showClue(text) {
      return new Promise((resolve) => {
        clueText.textContent = text
        clue.classList.add('on')
        // Closes by itself after reading time. A tap closes it sooner.
        const words = text.trim().split(/\s+/).filter(Boolean).length
        const ms = Math.min(2800, 1200 + words * 180)
        let timer = 0
        const done = () => {
          window.clearTimeout(timer)
          clueBtn.removeEventListener('click', done)
          clue.classList.remove('on')
          resolve()
        }
        clueBtn.addEventListener('click', done)
        timer = window.setTimeout(done, ms)
      })
    },
    hideClue() {
      clue.classList.remove('on')
    },
    showBigChoices(prompt, options) {
      return new Promise((resolve) => {
        choicesPrompt.textContent = prompt
        choicesInner.querySelectorAll('.so-opt').forEach((el) => el.remove())
        options.forEach((opt, index) => {
          const btn = document.createElement('button')
          btn.type = 'button'
          btn.className = 'so-opt'
          const icon = document.createElement('span')
          icon.className = 'so-opt-icon'
          icon.textContent = opt.icon || choiceIcon(opt.label, index)
          const label = document.createElement('span')
          label.className = 'so-opt-label'
          label.textContent = opt.label
          btn.append(icon, label)
          btn.addEventListener('click', () => {
            choices.classList.remove('on')
            resolve(opt.id)
          })
          choicesInner.appendChild(btn)
        })
        choices.classList.add('on')
      })
    },
    hideChoices() {
      choices.classList.remove('on')
    },
    setScreenArrow(x, y, visible) {
      hand.classList.toggle('on', visible)
      if (visible) {
        hand.style.left = `${x}px`
        hand.style.top = `${y}px`
      }
    },
    setGoalTap(onTap) {
      goalTap = onTap
    },
    showActionCards(prompt, cards) {
      // A new set of cards replaces any set still on screen.
      if (cardsResolve) {
        const prev = cardsResolve
        cardsResolve = null
        prev(null)
      }
      return new Promise((resolve) => {
        cardsResolve = resolve
        cardsPrompt.textContent = prompt
        cardsPrompt.style.display = prompt ? '' : 'none'
        cardsRow.innerHTML = ''
        cards.forEach((card, index) => {
          const btn = document.createElement('button')
          btn.type = 'button'
          btn.className = 'so-acard'
          const icon = document.createElement('span')
          icon.className = 'so-acard-icon'
          icon.textContent = card.icon || choiceIcon(card.label, index)
          const label = document.createElement('span')
          label.textContent = card.label
          btn.append(icon, label)
          btn.addEventListener('click', (ev) => {
            ev.preventDefault()
            ev.stopPropagation()
            if (!cardsResolve) return
            const done = cardsResolve
            cardsResolve = null
            cardsEl.classList.remove('on')
            done(card.id)
          })
          cardsRow.appendChild(btn)
        })
        cardsEl.classList.add('on')
      })
    },
    hideActionCards() {
      cardsEl.classList.remove('on')
      if (cardsResolve) {
        const prev = cardsResolve
        cardsResolve = null
        prev(null)
      }
    },
    dispose() {
      cardsEl.classList.remove('on')
      cardsResolve = null
      stopVoice()
      stopCachedVoice()
      document.body.classList.remove('cutscene-active')
      root.remove()
    },
  }
}

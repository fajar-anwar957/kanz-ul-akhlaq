import { portraitHtml } from '../game/softCharacter'
import { speakLine, skipVoiceLine, stopVoice } from '../audio/voice'

/**
 * Story-owned HUD overlays (letterbox, skip, subtitles, problem card, find/search, choice cards).
 * Injected into document.body — does not edit src/ui/.
 */

const STYLE_ID = 'story-overlay-style'
const ROOT_ID = 'story-overlay-root'

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
#${ROOT_ID}{position:fixed;inset:0;pointer-events:none;z-index:40;font-family:"Segoe UI",system-ui,sans-serif}
#${ROOT_ID} .so-letterbox{position:absolute;left:0;right:0;height:11vh;background:#0a0a0c;opacity:0;transition:opacity .35s ease;pointer-events:none}
#${ROOT_ID} .so-letterbox.top{top:0}
#${ROOT_ID} .so-letterbox.bottom{bottom:0}
#${ROOT_ID} .so-letterbox.on{opacity:.92}
#${ROOT_ID} .so-skip{position:absolute;top:calc(11vh + 12px);right:18px;pointer-events:auto;padding:10px 18px;border:0;border-radius:10px;background:rgba(20,20,28,.72);color:#fff;font-size:15px;font-weight:600;cursor:pointer;opacity:0;transition:opacity .25s}
#${ROOT_ID} .so-skip.on{opacity:1}
#${ROOT_ID} .so-skip:hover{background:rgba(40,40,55,.9)}
#${ROOT_ID} .so-subs{position:absolute;left:50%;bottom:calc(11vh + 28px);transform:translateX(-50%);width:min(720px,92vw);pointer-events:none;display:none;align-items:flex-end;gap:12px}
#${ROOT_ID} .so-subs.on{display:flex}
#${ROOT_ID} .so-portrait{width:56px;height:56px;border-radius:50%;overflow:hidden;flex-shrink:0;box-shadow:0 4px 14px rgba(0,0,0,.35);background:#333}
#${ROOT_ID} .so-portrait .portrait-disc{width:56px;height:56px;display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:700;color:#fff}
#${ROOT_ID} .so-bubble{flex:1;background:rgba(12,14,22,.82);color:#f5f5f7;border-radius:14px;padding:12px 16px;box-shadow:0 6px 20px rgba(0,0,0,.3)}
#${ROOT_ID} .so-name{font-size:13px;font-weight:700;letter-spacing:.02em;color:#ffd54f;margin-bottom:4px}
#${ROOT_ID} .so-text{font-size:17px;line-height:1.35}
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
#${ROOT_ID} .so-choices{position:absolute;inset:0;display:none;align-items:center;justify-content:center;pointer-events:auto;background:rgba(8,10,18,.45);padding:24px}
#${ROOT_ID} .so-choices.on{display:flex}
#${ROOT_ID} .so-choices-inner{display:flex;flex-direction:column;gap:14px;width:min(520px,94vw)}
#${ROOT_ID} .so-choices-prompt{text-align:center;color:#fff;font-size:22px;font-weight:700;margin-bottom:6px;text-shadow:0 2px 8px rgba(0,0,0,.45)}
#${ROOT_ID} .so-opt{padding:18px 20px;border:0;border-radius:16px;font-size:18px;font-weight:700;cursor:pointer;color:#3e2723;background:linear-gradient(180deg,#fffde7,#ffe082);box-shadow:0 8px 20px rgba(0,0,0,.2)}
#${ROOT_ID} .so-opt:nth-child(3){background:linear-gradient(180deg,#e8f5e9,#a5d6a7)}
#${ROOT_ID} .so-opt:nth-child(4){background:linear-gradient(180deg,#e3f2fd,#90caf9)}
#${ROOT_ID} .so-opt:hover{filter:brightness(1.05);transform:translateY(-1px)}
#${ROOT_ID} .so-arrow{position:absolute;width:0;height:0;pointer-events:none;display:none;border-left:14px solid transparent;border-right:14px solid transparent;border-bottom:28px solid #ffca28;filter:drop-shadow(0 3px 4px rgba(0,0,0,.35));transform:translate(-50%,-50%)}
#${ROOT_ID} .so-arrow.on{display:block}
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
  showSubtitle(
    speaker: string,
    text: string,
    portrait?: string,
    speak?: boolean,
    onVoiceEnd?: () => void,
  ): void
  hideSubtitle(): void
  showProblemCard(title: string, goal: string): Promise<void>
  hideProblemCard(): void
  showSearch(onClick: () => void): void
  hideSearch(): void
  showActionPrompt(label: string, onClick: () => void): void
  hideActionPrompt(): void
  showClue(text: string): Promise<void>
  hideClue(): void
  showBigChoices(prompt: string, options: Array<{ id: string; label: string }>): Promise<string>
  hideChoices(): void
  setScreenArrow(x: number, y: number, visible: boolean): void
  dispose(): void
}

export function createStoryOverlay(): StoryOverlay {
  ensureStyles()
  document.getElementById(ROOT_ID)?.remove()
  const root = document.createElement('div')
  root.id = ROOT_ID
  root.innerHTML = `
    <div class="so-letterbox top"></div>
    <div class="so-letterbox bottom"></div>
    <button type="button" class="so-skip">Skip</button>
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
    <div class="so-arrow"></div>
  `
  document.body.appendChild(root)

  const topBar = root.querySelector('.so-letterbox.top') as HTMLElement
  const botBar = root.querySelector('.so-letterbox.bottom') as HTMLElement
  const skipBtn = root.querySelector('.so-skip') as HTMLButtonElement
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
  const arrow = root.querySelector('.so-arrow') as HTMLElement

  let skipHandler: (() => void) | null = null
  let searchHandler: (() => void) | null = null
  let actionHandler: (() => void) | null = null

  skipBtn.addEventListener('click', () => {
    skipVoiceLine()
    skipHandler?.()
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
    showSubtitle(speaker, text, portraitId, speak = true, onVoiceEnd) {
      const who = (speaker || '').trim()
      const isNarrator = !who || /^narrator$/i.test(who)
      nameEl.textContent = isNarrator ? '' : who
      textEl.textContent = text
      if (isNarrator) {
        portrait.innerHTML = ''
        portrait.style.display = 'none'
      } else {
        portrait.style.display = ''
        portrait.innerHTML = portraitHtml(portraitId || who, who)
      }
      subs.classList.add('on')
      if (speak && !isNarrator) speakLine(text, who, onVoiceEnd)
      else {
        stopVoice()
        onVoiceEnd?.()
      }
    },
    hideSubtitle() {
      stopVoice()
      subs.classList.remove('on')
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
        // Auto-continue so headless playEpisode can finish start()
        const auto = window.setTimeout(done, 4500)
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
        const done = () => {
          clueBtn.removeEventListener('click', done)
          clue.classList.remove('on')
          resolve()
        }
        clueBtn.addEventListener('click', done)
      })
    },
    hideClue() {
      clue.classList.remove('on')
    },
    showBigChoices(prompt, options) {
      return new Promise((resolve) => {
        choicesPrompt.textContent = prompt
        choicesInner.querySelectorAll('.so-opt').forEach((el) => el.remove())
        for (const opt of options) {
          const btn = document.createElement('button')
          btn.type = 'button'
          btn.className = 'so-opt'
          btn.textContent = opt.label
          btn.addEventListener('click', () => {
            choices.classList.remove('on')
            resolve(opt.id)
          })
          choicesInner.appendChild(btn)
        }
        choices.classList.add('on')
      })
    },
    hideChoices() {
      choices.classList.remove('on')
    },
    setScreenArrow(x, y, visible) {
      arrow.classList.toggle('on', visible)
      if (visible) {
        arrow.style.left = `${x}px`
        arrow.style.top = `${y}px`
      }
    },
    dispose() {
      stopVoice()
      document.body.classList.remove('cutscene-active')
      root.remove()
    },
  }
}

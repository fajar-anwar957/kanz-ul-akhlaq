/** Activity HUD: reuses the in-game task banner (one box) + success toast. */

import { gameState } from '../state/gameState'
import { sound } from '../audio/sound'

export interface FeatureHud {
  setGoal(text: string, title?: string): void
  setProgress(text: string): void
  showHint(text: string): void
  showSuccess(title: string, detail?: string, stars?: number): void
  clear(): void
  /** True when the main game HUD is visible (in a place, not menu/map/hero). */
  canShowGoal(): boolean
}

function taskPanel(): HTMLElement | null {
  return document.querySelector('#hud-task-panel')
}

function hudRoot(): HTMLElement | null {
  return document.querySelector('#hud')
}

function isHudVisible(): boolean {
  const hud = hudRoot()
  if (!hud || hud.classList.contains('hidden')) return false
  const phase = gameState.phase
  if (phase === 'menu' || phase === 'hero' || phase === 'map' || phase === 'intro' || phase === 'loading') {
    return false
  }
  return phase === 'playing' || phase === 'paused' || phase === 'dialogue' || phase === 'choice'
}

function bumpHudStars(n: number): void {
  gameState.addStars(n)
  const count = document.querySelector('#hud-star-count')
  if (count) count.textContent = String(gameState.stars)
  const el = document.querySelector<HTMLElement>('#hud-stars')
  if (el) {
    el.classList.remove('pop')
    void el.offsetWidth
    el.classList.add('pop')
  }
  const fly = document.querySelector<HTMLElement>('#hud-goal-star')
  if (fly) {
    fly.classList.remove('hidden', 'pop')
    void fly.offsetWidth
    fly.classList.add('pop')
    window.setTimeout(() => fly.classList.add('hidden'), 1400)
  }
}

export function createFeatureHud(): FeatureHud {
  let root = document.getElementById('feature-hud') as HTMLDivElement | null
  if (!root) {
    root = document.createElement('div')
    root.id = 'feature-hud'
    root.style.cssText =
      'position:fixed;top:72px;left:50%;transform:translateX(-50%);z-index:52;' +
      'width:min(420px,92vw);pointer-events:none;font-family:Georgia,serif'
    document.body.appendChild(root)
  }

  if (!document.getElementById('feature-hud-stars-style')) {
    const style = document.createElement('style')
    style.id = 'feature-hud-stars-style'
    style.textContent = `
      @keyframes feature-star-pop {
        0% { transform: scale(0.2) rotate(-20deg); opacity: 0; }
        55% { transform: scale(1.25) rotate(8deg); opacity: 1; }
        100% { transform: scale(1) rotate(0deg); opacity: 1; }
      }
      #feature-stars span {
        display: inline-block;
        color: #ffe082;
        font-size: 28px;
        margin: 0 4px;
        text-shadow: 0 2px 8px rgba(0,0,0,.35);
        animation: feature-star-pop .55s ease both;
      }
      #feature-stars span:nth-child(2) { animation-delay: .08s; }
      #feature-stars span:nth-child(3) { animation-delay: .16s; }
    `
    document.head.appendChild(style)
  }

  // Only the success toast lives here — goals use #hud-task-panel (no second box).
  root.innerHTML = `
    <div id="feature-success" style="display:none;margin-top:10px;padding:14px 16px;border-radius:14px;
      background:rgba(46,90,58,.95);color:#e8ffe9;text-align:center;font-weight:700">
      <div id="feature-stars" aria-hidden="true"></div>
      <div id="feature-success-text" style="margin-top:6px"></div>
    </div>
  `

  const successEl = root.querySelector('#feature-success') as HTMLDivElement
  const starsEl = root.querySelector('#feature-stars') as HTMLDivElement
  const successText = root.querySelector('#feature-success-text') as HTMLDivElement

  let lastGoal = ''
  let lastTitle = ''
  let goalShown = false

  return {
    canShowGoal() {
      return isHudVisible()
    },
    setGoal(text, title) {
      lastGoal = text
      lastTitle = title || ''
      // Never draw a second floating goal box; replace the place banner.
      if (!isHudVisible()) {
        goalShown = false
        return
      }
      const panel = taskPanel()
      const titleEl = document.querySelector('#hud-task-title')
      const goalEl = document.querySelector('#hud-task')
      if (titleEl) titleEl.textContent = lastTitle
      if (goalEl) goalEl.textContent = text
      panel?.classList.toggle('has-title', Boolean(lastTitle))
      goalShown = true
      successEl.style.display = 'none'
    },
    setProgress(text) {
      if (!goalShown || !isHudVisible()) return
      const goalEl = document.querySelector('#hud-task')
      if (!goalEl) return
      // Keep the activity goal as the single banner line; append short progress.
      if (lastGoal && text && text !== lastGoal) {
        goalEl.textContent = `${lastGoal} — ${text}`
      } else if (text) {
        goalEl.textContent = text
      }
    },
    showHint(text) {
      const el = document.querySelector<HTMLElement>('#hud-hint')
      if (el) {
        el.textContent = text
        el.classList.add('show')
        window.setTimeout(() => el.classList.remove('show'), 3200)
        return
      }
      // Fallback toast if main hint node missing
      const hint = document.createElement('div')
      hint.textContent = text
      hint.style.cssText =
        'margin-top:8px;padding:10px 14px;border-radius:12px;background:rgba(24,36,28,.92);color:#ffe082;font-size:14px'
      root!.appendChild(hint)
      window.setTimeout(() => hint.remove(), 3200)
    },
    showSuccess(title, detail, stars = 3) {
      bumpHudStars(stars)
      sound.play('level_complete', 0.45)
      sound.play('reward', 0.35)
      successEl.style.display = 'block'
      starsEl.innerHTML = '<span>★</span><span>★</span><span>★</span>'
      successText.textContent = detail ? `${title} — ${detail}` : title
      if (isHudVisible()) {
        const goalEl = document.querySelector('#hud-task')
        if (goalEl) goalEl.textContent = detail || title
      }
    },
    clear() {
      goalShown = false
      lastGoal = ''
      lastTitle = ''
      successEl.style.display = 'none'
      starsEl.innerHTML = ''
      successText.textContent = ''
      // Hand the banner back to the place welcome line.
      const welcome = gameState.placeWelcome
      if (welcome && isHudVisible()) {
        const goalEl = document.querySelector('#hud-task')
        const titleEl = document.querySelector('#hud-task-title')
        if (goalEl) goalEl.textContent = welcome
        if (titleEl) titleEl.textContent = ''
        taskPanel()?.classList.remove('has-title')
        gameState.currentTask = welcome
      }
    },
  }
}

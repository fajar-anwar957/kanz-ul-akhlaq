/** Lightweight goal / hint / success HUD for activities (owned by features). */

export interface FeatureHud {
  setGoal(text: string): void
  setProgress(text: string): void
  showHint(text: string): void
  showSuccess(title: string, detail?: string): void
  clear(): void
}

export function createFeatureHud(): FeatureHud {
  let root = document.getElementById('feature-hud') as HTMLDivElement | null
  if (!root) {
    root = document.createElement('div')
    root.id = 'feature-hud'
    root.style.cssText =
      'position:fixed;top:64px;left:50%;transform:translateX(-50%);z-index:52;' +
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

  root.innerHTML = `
    <div id="feature-goal" style="display:none;padding:12px 16px;border-radius:14px;
      background:rgba(24,36,28,.9);color:#f4efe4;box-shadow:0 10px 28px rgba(0,0,0,.28)">
      <div id="feature-goal-title" style="font-weight:700;font-size:16px;margin-bottom:4px"></div>
      <div id="feature-goal-progress" style="font-size:14px;opacity:.9"></div>
      <div id="feature-hint" style="display:none;margin-top:8px;font-size:13px;color:#ffe082"></div>
    </div>
    <div id="feature-success" style="display:none;margin-top:10px;padding:14px 16px;border-radius:14px;
      background:rgba(46,90,58,.95);color:#e8ffe9;text-align:center;font-weight:700">
      <div id="feature-stars" aria-hidden="true"></div>
      <div id="feature-success-text" style="margin-top:6px"></div>
    </div>
  `

  const goalBox = root.querySelector('#feature-goal') as HTMLDivElement
  const titleEl = root.querySelector('#feature-goal-title') as HTMLDivElement
  const progressEl = root.querySelector('#feature-goal-progress') as HTMLDivElement
  const hintEl = root.querySelector('#feature-hint') as HTMLDivElement
  const successEl = root.querySelector('#feature-success') as HTMLDivElement
  const starsEl = root.querySelector('#feature-stars') as HTMLDivElement
  const successText = root.querySelector('#feature-success-text') as HTMLDivElement

  return {
    setGoal(text) {
      goalBox.style.display = 'block'
      titleEl.textContent = text
      successEl.style.display = 'none'
    },
    setProgress(text) {
      progressEl.textContent = text
    },
    showHint(text) {
      hintEl.style.display = 'block'
      hintEl.textContent = text
    },
    showSuccess(title, detail) {
      goalBox.style.display = 'none'
      successEl.style.display = 'block'
      starsEl.innerHTML = '<span>★</span><span>★</span><span>★</span>'
      successText.textContent = detail ? `${title} — ${detail}` : title
    },
    clear() {
      goalBox.style.display = 'none'
      successEl.style.display = 'none'
      hintEl.style.display = 'none'
      hintEl.textContent = ''
      progressEl.textContent = ''
      titleEl.textContent = ''
      starsEl.innerHTML = ''
      successText.textContent = ''
    },
  }
}

import { sound } from '../audio/sound'

const STAR_COLORS = ['#FFD54F', '#FFCA28', '#FFE082', '#FF8F00']
const CONFETTI_COLORS = ['#FFD54F', '#26C6DA', '#FF8A65', '#81C784', '#4FC3F7', '#F48FB1', '#CE93D8']

/** Fly a star from a world/screen point into the stars counter. */
export function flyStarToCounter(
  host: HTMLElement,
  from?: { x: number; y: number } | null,
): void {
  const target = host.querySelector<HTMLElement>('#hud-stars')
  if (!target) return
  const tr = target.getBoundingClientRect()
  const startX = from?.x ?? window.innerWidth * 0.5
  const startY = from?.y ?? window.innerHeight * 0.42
  const endX = tr.left + tr.width * 0.35
  const endY = tr.top + tr.height * 0.5

  const el = document.createElement('div')
  el.className = 'look-fly-star'
  el.textContent = '⭐'
  el.style.left = `${startX}px`
  el.style.top = `${startY}px`
  host.appendChild(el)
  sound.play('star', 0.45)

  requestAnimationFrame(() => {
    el.style.transform = `translate(${endX - startX}px, ${endY - startY}px) scale(0.55)`
    el.style.opacity = '0.15'
  })
  window.setTimeout(() => {
    el.remove()
    target.classList.remove('pop')
    void target.offsetWidth
    target.classList.add('pop')
  }, 620)
}

/** Bigger confetti burst for episode success. */
export function burstConfetti(host: HTMLElement, count = 64): void {
  host.innerHTML = ''
  for (let i = 0; i < count; i++) {
    const bit = document.createElement('i')
    const color = CONFETTI_COLORS[i % CONFETTI_COLORS.length]
    bit.style.left = `${8 + Math.random() * 84}%`
    bit.style.background = color
    bit.style.width = `${8 + Math.random() * 8}px`
    bit.style.height = `${10 + Math.random() * 10}px`
    bit.style.animationDuration = `${1.8 + Math.random() * 2.4}s`
    bit.style.animationDelay = `${Math.random() * 0.45}s`
    bit.style.setProperty('--spin', `${180 + Math.random() * 540}deg`)
    host.appendChild(bit)
  }
  sound.play('reward', 0.5)
}

/** Soft floating sparkles near the goal / task card. */
export function ensureGoalSparkles(panel: HTMLElement | null): void {
  if (!panel) return
  let layer = panel.querySelector<HTMLElement>('.look-goal-sparkles')
  if (!layer) {
    layer = document.createElement('div')
    layer.className = 'look-goal-sparkles'
    layer.setAttribute('aria-hidden', 'true')
    for (let i = 0; i < 6; i++) {
      const s = document.createElement('span')
      s.textContent = i % 2 === 0 ? '✦' : '✧'
      s.style.color = STAR_COLORS[i % STAR_COLORS.length]
      s.style.animationDelay = `${i * 0.35}s`
      layer.appendChild(s)
    }
    panel.appendChild(layer)
  }
}

/** Soft pop on pressable UI. */
export function bindButtonJuice(root: HTMLElement): void {
  root.addEventListener(
    'pointerdown',
    (e) => {
      const t = e.target as HTMLElement | null
      const btn = t?.closest?.(
        'button, .btn, .hero-card, .map-area, .city-sticker, .toggle',
      ) as HTMLElement | null
      if (!btn) return
      btn.classList.add('look-pressed')
      sound.play('pop', 0.28)
      window.setTimeout(() => btn.classList.remove('look-pressed'), 160)
    },
    true,
  )
}

export function irisWipeElement(): HTMLElement {
  const el = document.createElement('div')
  el.id = 'look-iris'
  el.className = 'look-iris hidden'
  el.setAttribute('aria-hidden', 'true')
  return el
}

export async function irisOut(host: HTMLElement, ms = 480): Promise<void> {
  let el = host.querySelector<HTMLElement>('#look-iris')
  if (!el) {
    el = irisWipeElement()
    host.appendChild(el)
  }
  el.classList.remove('hidden', 'in')
  el.classList.add('out')
  void el.offsetWidth
  el.classList.add('active')
  await wait(ms)
}

export async function irisIn(host: HTMLElement, ms = 480): Promise<void> {
  const el = host.querySelector<HTMLElement>('#look-iris')
  if (!el) return wait(ms)
  el.classList.remove('out')
  el.classList.add('in', 'active')
  await wait(ms)
  el.classList.add('hidden')
  el.classList.remove('active', 'in')
}

function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

import confetti from 'canvas-confetti'

export function celebrate(): void {
  try {
    void confetti({ particleCount: 90, spread: 70, origin: { y: 0.7 }, scalar: 0.9 })
  } catch {
    /* confetti is optional */
  }
}

export function burstCoins(count = 6): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent('kanz-coins', { detail: count }))
}

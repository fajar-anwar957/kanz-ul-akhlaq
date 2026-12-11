export function haptic(pattern: number | number[] = 10): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern)
    }
  } catch {
    /* this device does not vibrate */
  }
}

export function hapticSuccess(): void {
  haptic([12, 40, 12])
}

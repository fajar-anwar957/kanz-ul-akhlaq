type ZoomListener = (scale: number) => void

const listeners = new Set<ZoomListener>()

/** scale < 1 moves closer, scale > 1 moves farther. */
export function requestWorldZoom(scale: number) {
  listeners.forEach((listener) => listener(scale))
}

export function subscribeWorldZoom(listener: ZoomListener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

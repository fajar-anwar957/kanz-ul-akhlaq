/**
 * Keep the WebGL canvas filling the viewport without CSS stretch blur or letterboxing.
 * Uses client box + visualViewport when available (mobile browser chrome).
 */

export interface ViewportBox {
  width: number
  height: number
  dpr: number
}

export function readViewportBox(pixelRatioCap = 1.5): ViewportBox {
  const vv = window.visualViewport
  const width = Math.max(1, Math.floor(vv?.width ?? window.innerWidth))
  const height = Math.max(1, Math.floor(vv?.height ?? window.innerHeight))
  const dpr = Math.min(window.devicePixelRatio || 1, pixelRatioCap)
  return { width, height, dpr }
}

export function fitCanvasCss(canvas: HTMLCanvasElement): void {
  canvas.style.position = 'absolute'
  canvas.style.inset = '0'
  canvas.style.width = '100%'
  canvas.style.height = '100%'
  canvas.style.display = 'block'
  canvas.style.touchAction = 'none'
  // Avoid browser image-smoothing when CSS size ≈ buffer size
  canvas.style.imageRendering = 'auto'
}

export function onViewportChange(cb: () => void): () => void {
  const run = () => cb()
  window.addEventListener('resize', run)
  window.addEventListener('orientationchange', run)
  const vv = window.visualViewport
  vv?.addEventListener('resize', run)
  vv?.addEventListener('scroll', run)
  document.addEventListener('fullscreenchange', run)
  return () => {
    window.removeEventListener('resize', run)
    window.removeEventListener('orientationchange', run)
    vv?.removeEventListener('resize', run)
    vv?.removeEventListener('scroll', run)
    document.removeEventListener('fullscreenchange', run)
  }
}

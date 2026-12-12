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
  const pinScroll = () => {
    // Page must never scroll — keep HUD and overlays on-screen
    if (window.scrollX !== 0 || window.scrollY !== 0) {
      window.scrollTo(0, 0)
    }
    const vv = window.visualViewport
    if (vv && (vv.offsetTop !== 0 || vv.pageTop !== 0)) {
      window.scrollTo(0, 0)
    }
  }
  const run = () => {
    pinScroll()
    cb()
  }
  window.addEventListener('resize', run)
  window.addEventListener('orientationchange', run)
  window.addEventListener('scroll', pinScroll, { passive: true })
  const vv = window.visualViewport
  vv?.addEventListener('resize', run)
  vv?.addEventListener('scroll', run)
  document.addEventListener('fullscreenchange', run)
  return () => {
    window.removeEventListener('resize', run)
    window.removeEventListener('orientationchange', run)
    window.removeEventListener('scroll', pinScroll)
    vv?.removeEventListener('resize', run)
    vv?.removeEventListener('scroll', run)
    document.removeEventListener('fullscreenchange', run)
  }
}

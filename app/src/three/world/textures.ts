import * as THREE from 'three'

function canvasTexture(size: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    const fallback = new THREE.CanvasTexture(canvas)
    fallback.colorSpace = THREE.SRGBColorSpace
    return fallback
  }
  draw(ctx, size)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

export function makeMosqueFloor(): THREE.CanvasTexture {
  return canvasTexture(512, (ctx, size) => {
    ctx.fillStyle = '#f4e2c4'
    ctx.fillRect(0, 0, size, size)
    const cells = 10
    const cell = size / cells
    for (let y = 0; y < cells; y += 1) {
      for (let x = 0; x < cells; x += 1) {
        ctx.fillStyle = (x + y) % 2 === 0 ? '#f7ead2' : '#e7d0a4'
        ctx.fillRect(x * cell + 2, y * cell + 2, cell - 4, cell - 4)
      }
    }
    ctx.strokeStyle = '#2f8f5b'
    ctx.lineWidth = 18
    ctx.strokeRect(16, 16, size - 32, size - 32)
    ctx.strokeStyle = '#e0b03a'
    ctx.lineWidth = 6
    ctx.strokeRect(28, 28, size - 56, size - 56)
    star(ctx, size / 2, size / 2, 70, '#e7b33a')
    star(ctx, size / 2, size / 2, 28, '#fff6d8')
  })
}

export function makeKitchenFloor(): THREE.CanvasTexture {
  return canvasTexture(256, (ctx, size) => {
    const cells = 8
    const cell = size / cells
    for (let y = 0; y < cells; y += 1) {
      for (let x = 0; x < cells; x += 1) {
        ctx.fillStyle = (x + y) % 2 === 0 ? '#f7f1e4' : '#e7b089'
        ctx.fillRect(x * cell, y * cell, cell, cell)
      }
    }
  })
}

export function makeClockFace(): THREE.CanvasTexture {
  return canvasTexture(128, (ctx) => {
    ctx.fillStyle = '#fffaf0'
    ctx.beginPath()
    ctx.arc(64, 64, 60, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#1f3a8a'
    ctx.lineWidth = 6
    ctx.stroke()
    ctx.fillStyle = '#1f3a8a'
    for (let i = 0; i < 12; i += 1) {
      const angle = (i / 12) * Math.PI * 2
      ctx.beginPath()
      ctx.arc(64 + Math.sin(angle) * 46, 64 - Math.cos(angle) * 46, i % 3 === 0 ? 4 : 2.2, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.strokeStyle = '#1f3a8a'
    ctx.lineCap = 'round'
    ctx.lineWidth = 5
    ctx.beginPath()
    ctx.moveTo(64, 64)
    ctx.lineTo(64, 28)
    ctx.stroke()
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(64, 64)
    ctx.lineTo(88, 74)
    ctx.stroke()
    ctx.fillStyle = '#e23d3d'
    ctx.beginPath()
    ctx.arc(64, 64, 4, 0, Math.PI * 2)
    ctx.fill()
  })
}

export function makeSign(text: string, bg: string, fg: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = bg
    roundRect(ctx, 8, 8, 496, 112, 28)
    ctx.fill()
    ctx.fillStyle = fg
    ctx.font = '700 64px Nunito, Baloo 2, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, 256, 70)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

export function makeFootball(): THREE.CanvasTexture {
  return canvasTexture(128, (ctx) => {
    ctx.fillStyle = '#f7f9fc'
    ctx.fillRect(0, 0, 128, 128)
    ctx.fillStyle = '#1b2430'
    ctx.beginPath()
    ctx.arc(64, 64, 16, 0, Math.PI * 2)
    ctx.fill()
    for (let i = 0; i < 6; i += 1) {
      const angle = (i / 6) * Math.PI * 2
      ctx.beginPath()
      ctx.ellipse(64 + Math.cos(angle) * 38, 64 + Math.sin(angle) * 38, 12, 18, angle, 0, Math.PI * 2)
      ctx.fill()
    }
  })
}

function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, color: string): void {
  ctx.fillStyle = color
  ctx.beginPath()
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2 - Math.PI / 2
    const rad = i % 2 === 0 ? radius : radius * 0.42
    const x = cx + Math.cos(angle) * rad
    const y = cy + Math.sin(angle) * rad
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
  ctx.fill()
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

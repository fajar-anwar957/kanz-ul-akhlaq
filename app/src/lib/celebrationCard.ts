/** A shareable "grew in a value" card, drawn on a canvas so it works offline. */

export type CardInput = {
  name: string
  valueLabel: string
  percent: number
  line: string
}

const W = 1080
const H = 1080

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** Wrap text into lines that fit the width. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width > width && line) {
      lines.push(line)
      line = word
    } else {
      line = next
    }
  }
  if (line) lines.push(line)
  return lines
}

export async function drawCelebrationCard(input: CardInput): Promise<Blob | null> {
  if (typeof document === 'undefined') return null
  try {
    await document.fonts?.ready
  } catch {
    /* fonts are optional */
  }
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  // Background: warm gradient with soft confetti.
  const bg = ctx.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, '#8fd3ff')
  bg.addColorStop(0.55, '#ffe08a')
  bg.addColorStop(1, '#ffb3c7')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)
  const dots = ['#ffffff', '#ff7aa2', '#5ee09a', '#5b8def', '#f5b94a']
  for (let i = 0; i < 60; i += 1) {
    ctx.globalAlpha = 0.35
    ctx.fillStyle = dots[i % dots.length]
    const x = (i * 197) % W
    const y = (i * 331) % H
    ctx.beginPath()
    ctx.arc(x, y, 6 + (i % 5) * 4, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1

  // Card.
  ctx.fillStyle = '#1a2744'
  roundRect(ctx, 72, 92, W - 144, H - 164, 56)
  ctx.fill()
  ctx.fillStyle = '#fffaf2'
  roundRect(ctx, 72, 72, W - 144, H - 164, 56)
  ctx.fill()
  ctx.lineWidth = 10
  ctx.strokeStyle = '#1a2744'
  ctx.stroke()

  const zuzu = await loadImage('/portraits/zuzu_card.png')
  if (zuzu) {
    const h = 560
    const w = (zuzu.width / zuzu.height) * h
    ctx.drawImage(zuzu, W - 120 - w * 0.78, H - 150 - h, w, h)
  }

  ctx.fillStyle = '#c45c26'
  ctx.font = '800 34px Nunito, "Trebuchet MS", sans-serif'
  ctx.fillText('KANZ AI · GOOD NEWS', 130, 170)

  ctx.fillStyle = '#1a2744'
  ctx.font = '700 82px Fredoka, Nunito, "Trebuchet MS", sans-serif'
  const title = wrap(ctx, `${input.name} grew in ${input.valueLabel}!`, 640)
  title.slice(0, 3).forEach((line, index) => ctx.fillText(line, 130, 270 + index * 92))
  const afterTitle = 270 + Math.min(3, title.length) * 92

  // Big percent badge.
  ctx.fillStyle = '#2fbf71'
  roundRect(ctx, 130, afterTitle + 10, 330, 150, 40)
  ctx.fill()
  ctx.strokeStyle = '#1a2744'
  ctx.lineWidth = 8
  ctx.stroke()
  ctx.fillStyle = '#ffffff'
  ctx.font = '700 96px Fredoka, Nunito, sans-serif'
  ctx.fillText(`${Math.round(input.percent)}%`, 160, afterTitle + 122)

  ctx.fillStyle = '#4a5f8f'
  ctx.font = '600 38px Nunito, "Trebuchet MS", sans-serif'
  const body = wrap(ctx, input.line, 560)
  body.slice(0, 4).forEach((line, index) => ctx.fillText(line, 130, afterTitle + 230 + index * 50))

  ctx.fillStyle = '#1a2744'
  ctx.font = '800 30px Nunito, "Trebuchet MS", sans-serif'
  ctx.fillText('One small good deed a day · Made by Kanz AI', 130, H - 130)

  return await new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'))
}

import { useEffect, useRef } from 'react'
import { GameShell } from '../shell/GameShell'
import { AmbientFx } from '../shell/AmbientFx'
import { useProfile } from '../../state/profile'
import { useRewards } from '../../state/rewards'
import { useT } from '../../i18n'
import type { Stars } from '../../types'

export function RunnerGame() {
  const { t } = useT()
  return (
    <GameShell gameId="runner" title={t('game_run')} rules={t('rules_run')} seconds={70}>
      {(api) => (
        <Run
          running={api.running}
          difficulty={api.difficulty}
          onDone={api.finish}
          onFeedback={api.feedback}
        />
      )}
    </GameShell>
  )
}

function Run({
  running,
  difficulty,
  onDone,
  onFeedback,
}: {
  running: boolean
  difficulty: 1 | 2 | 3
  onDone: (stars: Stars) => void
  onFeedback: (ok: boolean) => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const runningRef = useRef(running)
  runningRef.current = running
  const activeId = useProfile((state) => state.activeId)
  const hero = useProfile((state) => state.children.find((item) => item.id === state.activeId)?.hero ?? 'yusuf')
  const best = useRewards((state) => state.byChild[activeId]?.bestRunner ?? 0)
  const { t } = useT()
  const feedbackRef = useRef(onFeedback)
  feedbackRef.current = onFeedback
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const width = canvas.width
    const height = canvas.height
    let y = height - 80
    let vy = 0
    let speed = 3 + difficulty
    let stars = 0
    let frame = 0
    let groundX = 0
    let cloudPhase = 0
    const obstacles: { x: number; kind: 'star' | 'cloud'; bob: number }[] = []
    let alive = true
    let finished = false
    let wasRunning = false

    const jump = () => {
      if (!runningRef.current || !alive) return
      if (y >= height - 82) vy = -11
    }
    canvas.addEventListener('pointerdown', jump)

    const drawBackground = (scroll: number) => {
      const sky = ctx.createLinearGradient(0, 0, 0, height)
      sky.addColorStop(0, '#9ad0f5')
      sky.addColorStop(0.45, '#dff1ff')
      sky.addColorStop(1, '#c8f0b8')
      ctx.fillStyle = sky
      ctx.fillRect(0, 0, width, height)

      // Sun
      ctx.beginPath()
      ctx.arc(width - 48, 36, 18, 0, Math.PI * 2)
      ctx.fillStyle = '#f5c84c'
      ctx.fill()
      ctx.beginPath()
      ctx.arc(width - 48, 36, 24, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(245, 200, 76, 0.25)'
      ctx.fill()

      // Parallax clouds
      for (let i = 0; i < 4; i++) {
        const cx = ((i * 110 + cloudPhase * (0.3 + i * 0.08)) % (width + 80)) - 40
        const cy = 28 + (i % 3) * 18
        drawCloud(ctx, cx, cy, 0.7 + (i % 3) * 0.15)
      }

      // Distant hills
      ctx.fillStyle = '#8fcf7a'
      ctx.beginPath()
      ctx.moveTo(0, height - 70)
      for (let x = 0; x <= width; x += 40) {
        const h = Math.sin((x + scroll * 0.15) * 0.02) * 10
        ctx.lineTo(x, height - 78 + h)
      }
      ctx.lineTo(width, height)
      ctx.lineTo(0, height)
      ctx.fill()

      // Ground strip
      ctx.fillStyle = '#6bb35a'
      ctx.fillRect(0, height - 48, width, 48)
      ctx.fillStyle = '#163a5f'
      ctx.fillRect(0, height - 50, width, 3)
      // scrolling dashes
      ctx.strokeStyle = 'rgba(255,255,255,0.45)'
      ctx.lineWidth = 3
      ctx.setLineDash([14, 10])
      ctx.lineDashOffset = -scroll
      ctx.beginPath()
      ctx.moveTo(0, height - 28)
      ctx.lineTo(width, height - 28)
      ctx.stroke()
      ctx.setLineDash([])
    }

    const drawHero = (hx: number, hy: number, idle: boolean) => {
      const bounce = idle ? Math.sin(frame * 0.12) * 4 : 0
      const legSwing = idle ? Math.sin(frame * 0.18) * 4 : Math.sin(frame * 0.35) * 8
      const bodyY = hy + bounce
      const color = hero === 'mariyam' ? '#E0567A' : '#1e6fa8'
      const accent = hero === 'mariyam' ? '#f5c84c' : '#163a5f'

      // Shadow
      ctx.fillStyle = 'rgba(22, 58, 95, 0.18)'
      ctx.beginPath()
      ctx.ellipse(hx + 14, height - 52, 16, 5, 0, 0, Math.PI * 2)
      ctx.fill()

      // Legs
      ctx.strokeStyle = accent
      ctx.lineWidth = 4
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(hx + 12, bodyY + 28)
      ctx.lineTo(hx + 8 - legSwing * 0.4, bodyY + 42)
      ctx.moveTo(hx + 16, bodyY + 28)
      ctx.lineTo(hx + 20 + legSwing * 0.4, bodyY + 42)
      ctx.stroke()

      // Body
      ctx.fillStyle = color
      roundRect(ctx, hx + 4, bodyY + 4, 20, 26, 6)
      ctx.fill()

      // Arms
      ctx.strokeStyle = color
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(hx + 6, bodyY + 12)
      ctx.lineTo(hx - 2, bodyY + 18 + legSwing * 0.3)
      ctx.moveTo(hx + 22, bodyY + 12)
      ctx.lineTo(hx + 30, bodyY + 18 - legSwing * 0.3)
      ctx.stroke()

      // Head
      ctx.beginPath()
      ctx.arc(hx + 14, bodyY, 11, 0, Math.PI * 2)
      ctx.fillStyle = '#f2c9a0'
      ctx.fill()
      ctx.strokeStyle = '#163a5f'
      ctx.lineWidth = 2
      ctx.stroke()

      // Cap / hair
      ctx.fillStyle = accent
      ctx.beginPath()
      ctx.arc(hx + 14, bodyY - 4, 10, Math.PI, 0)
      ctx.fill()
    }

    const drawStar = (sx: number, sy: number, spin: number) => {
      ctx.save()
      ctx.translate(sx, sy)
      ctx.rotate(spin)
      ctx.fillStyle = '#f5c84c'
      ctx.strokeStyle = '#163a5f'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      for (let i = 0; i < 5; i++) {
        const a = (i * Math.PI * 2) / 5 - Math.PI / 2
        const r = i % 2 === 0 ? 11 : 5
        const px = Math.cos(a) * r
        const py = Math.sin(a) * r
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }

    let raf = 0
    const loop = () => {
      if (!alive && finished) return
      frame += 1
      const isRunning = runningRef.current && alive

      if (isRunning && !wasRunning) {
        // Reset when gameplay actually starts
        y = height - 80
        vy = 0
        speed = 3 + difficulty
        stars = 0
        obstacles.length = 0
        finished = false
      }
      wasRunning = isRunning

      if (isRunning) {
        speed += 0.002
        vy += 0.45
        y = Math.min(height - 80, y + vy)
        groundX += speed
        cloudPhase += speed * 0.4
        if (frame % 70 === 0) {
          obstacles.push({ x: width + 10, kind: Math.random() > 0.45 ? 'star' : 'cloud', bob: Math.random() * Math.PI })
        }
      } else {
        groundX += 0.6
        cloudPhase += 0.25
        y = height - 80 + Math.sin(frame * 0.1) * 3
      }

      drawBackground(groundX)
      drawHero(60, y, !isRunning)

      if (isRunning) {
        obstacles.forEach((item) => {
          item.x -= speed
          const bobY = Math.sin(frame * 0.08 + item.bob) * 6
          if (item.kind === 'star') {
            drawStar(item.x + 8, height - 112 + bobY, frame * 0.08)
            if (Math.abs(item.x - 70) < 22 && y < height - 90) {
              stars += 1
              item.x = -100
              if (stars === 1 || stars % 3 === 0) feedbackRef.current(true)
            }
          } else {
            // Rock obstacle with wobble
            const ox = item.x
            const oy = height - 90 + Math.sin(frame * 0.1 + item.bob) * 2
            ctx.fillStyle = '#7a8694'
            ctx.beginPath()
            ctx.moveTo(ox, oy + 24)
            ctx.lineTo(ox + 8, oy)
            ctx.lineTo(ox + 22, oy + 6)
            ctx.lineTo(ox + 36, oy)
            ctx.lineTo(ox + 40, oy + 24)
            ctx.closePath()
            ctx.fill()
            ctx.strokeStyle = '#163a5f'
            ctx.lineWidth = 2
            ctx.stroke()
            if (Math.abs(item.x - 70) < 24 && y > height - 110) {
              alive = false
              feedbackRef.current(false)
            }
          }
        })
      } else {
        // Idle collectible preview
        drawStar(width * 0.55, height - 120 + Math.sin(frame * 0.1) * 8, frame * 0.06)
        drawStar(width * 0.75, height - 100 + Math.cos(frame * 0.08) * 6, -frame * 0.05)
      }

      ctx.fillStyle = '#163a5f'
      ctx.font = '700 16px Nunito'
      ctx.fillText(`★ ${stars}`, 12, 24)

      if (!isRunning) {
        // Soft pulse ring under feet while idle / paused
        ctx.strokeStyle = `rgba(75, 163, 227, ${0.35 + Math.sin(frame * 0.08) * 0.2})`
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.ellipse(74, height - 52, 22 + Math.sin(frame * 0.1) * 3, 6, 0, 0, Math.PI * 2)
        ctx.stroke()
      }

      if (isRunning && alive) {
        raf = requestAnimationFrame(loop)
      } else if (isRunning && !alive && !finished) {
        finished = true
        const bag = useRewards.getState().bag(activeId)
        if (stars > bag.bestRunner) useRewards.getState().write(activeId, { ...bag, bestRunner: stars })
        const result: Stars = stars >= 18 ? 3 : stars >= 10 ? 2 : stars >= 5 ? 1 : 0
        onDoneRef.current(result)
        raf = requestAnimationFrame(loop)
      } else {
        raf = requestAnimationFrame(loop)
      }
    }
    raf = requestAnimationFrame(loop)
    return () => {
      alive = false
      finished = true
      cancelAnimationFrame(raf)
      canvas.removeEventListener('pointerdown', jump)
    }
  }, [difficulty, hero, activeId, t])

  return (
    <div className="stack runner-stage">
      <AmbientFx theme="stars" />
      <p className="tiny">{t('best')}: {best}</p>
      <canvas ref={canvasRef} width={340} height={220} className="play-area runner-canvas" />
    </div>
  )
}

function drawCloud(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  ctx.beginPath()
  ctx.arc(x, y, 12 * s, 0, Math.PI * 2)
  ctx.arc(x + 14 * s, y - 4 * s, 14 * s, 0, Math.PI * 2)
  ctx.arc(x + 28 * s, y, 11 * s, 0, Math.PI * 2)
  ctx.fill()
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

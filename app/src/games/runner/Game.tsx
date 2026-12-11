import { useEffect, useRef } from 'react'
import { GameShell } from '../shell/GameShell'
import { useProfile } from '../../state/profile'
import { useRewards } from '../../state/rewards'
import { useT } from '../../i18n'
import type { Stars } from '../../types'

export function RunnerGame() {
  const { t } = useT()
  return (
    <GameShell gameId="runner" title={t('game_run')} rules={t('rules_run')} seconds={70}>
      {(api) => <Run running={api.running} difficulty={api.difficulty} onDone={api.finish} />}
    </GameShell>
  )
}

function Run({ running, difficulty, onDone }: { running: boolean; difficulty: 1 | 2 | 3; onDone: (stars: Stars) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const activeId = useProfile((state) => state.activeId)
  const hero = useProfile((state) => state.children.find((item) => item.id === state.activeId)?.hero ?? 'yusuf')
  const best = useRewards((state) => state.byChild[activeId]?.bestRunner ?? 0)
  const { t } = useT()

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !running) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const width = canvas.width
    const height = canvas.height
    let y = height - 80
    let vy = 0
    let speed = 3 + difficulty
    let stars = 0
    let frame = 0
    const obstacles: { x: number; kind: 'star' | 'cloud' }[] = []
    let alive = true
    const jump = () => {
      if (y >= height - 82) vy = -11
    }
    canvas.addEventListener('pointerdown', jump)
    let raf = 0
    const loop = () => {
      if (!alive) return
      frame += 1
      speed += 0.002
      vy += 0.45
      y = Math.min(height - 80, y + vy)
      if (frame % 70 === 0) obstacles.push({ x: width, kind: Math.random() > 0.45 ? 'star' : 'cloud' })
      ctx.clearRect(0, 0, width, height)
      ctx.fillStyle = '#efe7ff'
      ctx.fillRect(0, 0, width, height)
      ctx.fillStyle = hero === 'mariyam' ? '#E0567A' : '#3B2A6B'
      ctx.fillRect(60, y, 28, 40)
      ctx.beginPath()
      ctx.arc(74, y, 12, 0, Math.PI * 2)
      ctx.fill()
      obstacles.forEach((item) => {
        item.x -= speed
        if (item.kind === 'star') {
          ctx.fillStyle = '#F6C343'
          ctx.fillRect(item.x, height - 120, 16, 16)
          if (Math.abs(item.x - 70) < 20 && y < height - 90) {
            stars += 1
            item.x = -100
          }
        } else {
          ctx.fillStyle = '#9aa0a6'
          ctx.fillRect(item.x, height - 90, 36, 24)
          if (Math.abs(item.x - 70) < 24 && y > height - 110) alive = false
        }
      })
      ctx.fillStyle = '#3B2A6B'
      ctx.font = '16px Nunito'
      ctx.fillText(String(stars), 12, 24)
      if (alive) raf = requestAnimationFrame(loop)
      else {
        const bag = useRewards.getState().bag(activeId)
        if (stars > bag.bestRunner) useRewards.getState().write(activeId, { ...bag, bestRunner: stars })
        const result: Stars = stars >= 18 ? 3 : stars >= 10 ? 2 : stars >= 5 ? 1 : 0
        onDone(result)
      }
    }
    raf = requestAnimationFrame(loop)
    return () => {
      alive = false
      cancelAnimationFrame(raf)
      canvas.removeEventListener('pointerdown', jump)
    }
  }, [running, difficulty, hero, activeId, onDone])

  return (
    <div>
      <p className="tiny">{t('best')}: {best}</p>
      <canvas ref={canvasRef} width={340} height={220} className="play-area" />
    </div>
  )
}

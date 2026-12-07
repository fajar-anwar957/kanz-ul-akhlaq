import * as THREE from 'three'
import meta from './feature.json'
import type { FeatureModule } from '../types'
import { goPlace, softPlace, waitFrames } from '../helpers'

const NEED = 5
let passes = 0
let unsub: (() => void) | null = null

export const ballWithBilal: FeatureModule = {
  id: 'ball_with_bilal',
  meta,
  async start(ctx) {
    passes = 0
    await goPlace(ctx, 'city', -6, 2)
    ctx.hero.ensurePlaceProps('city')
    ctx.reportProgress(0, NEED, 'Pass with Bilal')
    unsub = ctx.onAction((ev) => {
      if (ev.type !== 'play_ball') return
      passes++
      ctx.reportProgress(passes, NEED, `Passes ${passes}/${NEED}`)
      // Bounce back toward hero (Bilal "returns" the ball)
      const ball = ctx.hero.getBallPosition()
      if (ball) {
        const actors = (
          window as unknown as {
            __test?: {
              livingActors?: () => Array<{ id: string; position: { x: number; y: number; z: number } }>
            }
          }
        ).__test?.livingActors?.()
        const bilal = actors?.find((a) => /bilal/i.test(a.id))
        if (bilal) {
          window.setTimeout(() => {
            ctx.hero.kickBallToward(
              new THREE.Vector3(bilal.position.x, bilal.position.y, bilal.position.z),
            )
          }, 400)
        }
      }
      if (passes >= NEED) ctx.reportSuccess('Great game with Bilal!')
    })
  },
  stop() {
    unsub?.()
  },
  async autoComplete(ctx) {
    await goPlace(ctx, 'city', -6, 2)
    softPlace(ctx, 'city', -6, 2)
    try {
      ctx.hero.ensurePlaceProps('city')
    } catch {
      /* ignore */
    }
    for (let i = 0; i < NEED; i++) {
      const ball = ctx.hero.getBallPosition()
      if (ball) softPlace(ctx, 'city', ball.x, ball.z)
      ctx.hero.setInteractFilter({ action: 'play_ball' })
      if (!ctx.hero.tryInteract()) {
        ctx.hero.kickBallToward(new THREE.Vector3(-5, 0, 3))
      }
      passes = i + 1
      ctx.reportProgress(passes, NEED)
      waitFrames(ctx, 3)
    }
    ctx.reportSuccess('Great game with Bilal!')
    return true
  },
}

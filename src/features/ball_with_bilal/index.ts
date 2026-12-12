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
    // Guarantee a finishable ball even if world ball is missing
    ctx.spawnMarker('football', 'city', { x: -5.4, z: 2.2 }, ['play_ball', 'pick_up', 'kick'], {
      type: 'ball',
      item: 'football',
      prop: 'football',
      label: 'Football',
      color: 0xffffff,
    })
    ctx.spawnMarker('bilal_pass', 'city', { x: -6.8, z: 2.6 }, ['give', 'place', 'put_down', 'play_ball'], {
      type: 'npc',
      label: 'Bilal',
      color: 0x81c784,
    })
    ctx.reportProgress(0, NEED, 'Pass with Bilal')
    unsub = ctx.onAction((ev) => {
      const ballPass =
        ev.type === 'play_ball' ||
        ((ev.type === 'place' || ev.type === 'put_down' || ev.type === 'give') &&
          ev.item === 'football')
      if (!ballPass) return
      passes++
      ctx.reportProgress(passes, NEED, `Passes ${passes}/${NEED}`)
      if (ev.item === 'football' && passes < NEED) {
        ctx.hero.setCarriedItem(null)
        // Re-offer the ball so the next pass can always happen
        ctx.spawnMarker(
          `football_${passes}`,
          'city',
          { x: -5.4 + passes * 0.05, z: 2.2 },
          ['play_ball', 'pick_up', 'kick'],
          {
            type: 'ball',
            item: 'football',
            prop: 'football',
            label: 'Football',
          },
        )
      }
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
    unsub = null
  },
  async autoComplete(ctx) {
    await goPlace(ctx, 'city', -6, 2)
    softPlace(ctx, 'city', -6, 2)
    try {
      ctx.hero.ensurePlaceProps('city')
    } catch {
      /* ignore */
    }
    ctx.spawnMarker('football', 'city', { x: -5.4, z: 2.2 }, ['play_ball', 'pick_up'], {
      type: 'ball',
      item: 'football',
      prop: 'football',
    })
    ctx.spawnMarker('bilal_pass', 'city', { x: -6.8, z: 2.6 }, ['give', 'place', 'play_ball'], {
      type: 'npc',
      label: 'Bilal',
    })
    for (let i = 0; i < NEED; i++) {
      softPlace(ctx, 'city', -5.4, 2.2)
      ctx.hero.setInteractFilter({ action: 'play_ball' })
      if (!ctx.hero.tryInteract()) {
        ctx.hero.setInteractFilter({ action: 'pick_up' })
        ctx.hero.tryInteract()
        softPlace(ctx, 'city', -6.8, 2.6)
        ctx.hero.setInteractFilter({ action: 'place' })
        ctx.hero.tryInteract()
      }
      ctx.hero.kickBallToward(new THREE.Vector3(-5, 0, 3))
      passes = i + 1
      ctx.reportProgress(passes, NEED)
      waitFrames(ctx, 3)
    }
    ctx.reportSuccess('Great game with Bilal!')
    return true
  },
}

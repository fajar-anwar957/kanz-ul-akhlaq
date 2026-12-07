import meta from './feature.json'
import type { FeatureModule } from '../types'
import { goPlace, softPlace, waitFrames } from '../helpers'

const NEED = 5
let done = 0
let unsub: (() => void) | null = null

export const tidyBedroom: FeatureModule = {
  id: 'tidy_bedroom',
  meta,
  async start(ctx) {
    done = 0
    await goPlace(ctx, 'bedroom', 0, 0)
    for (let i = 0; i < NEED; i++) {
      ctx.spawnMarker(
        `toy_${i}`,
        'bedroom',
        { x: -0.5 + i * 0.45, z: 0.8 },
        ['pick_up'],
        { type: 'toy', item: 'toy', label: 'Toy', color: 0xf48fb1 },
      )
    }
    ctx.spawnMarker('toy_shelf', 'bedroom', { x: -1.5, z: -1 }, ['place', 'put_down', 'put_in'], {
      type: 'shelf',
      label: 'Toy shelf',
      color: 0xce93d8,
    })
    ctx.reportProgress(0, NEED)
    unsub = ctx.onAction((ev) => {
      if (
        (ev.type === 'place' || ev.type === 'put_down' || ev.type === 'put_in') &&
        ev.item === 'toy'
      ) {
        done++
        ctx.reportProgress(done, NEED, `Toys ${done}/${NEED}`)
        if (done >= NEED) ctx.reportSuccess('Bedroom is tidy')
      }
    })
  },
  stop() {
    unsub?.()
  },
  async autoComplete(ctx) {
    await goPlace(ctx, 'bedroom', 0, 0.8)
    softPlace(ctx, 'bedroom', 0, 0.8)
    for (let i = 0; i < NEED; i++) {
      ctx.spawnMarker(`toy_${i}`, 'bedroom', { x: -0.5 + i * 0.45, z: 0.8 }, ['pick_up'], {
        type: 'toy',
        item: 'toy',
      })
    }
    ctx.spawnMarker('toy_shelf', 'bedroom', { x: -1.5, z: -1 }, ['place', 'put_down'], {
      type: 'shelf',
    })
    for (let i = 0; i < NEED; i++) {
      softPlace(ctx, 'bedroom', -0.5 + i * 0.45, 0.8)
      ctx.hero.setInteractFilter({ action: 'pick_up' })
      ctx.hero.tryInteract()
      softPlace(ctx, 'bedroom', -1.5, -1)
      ctx.hero.setInteractFilter({ action: 'place' })
      ctx.hero.tryInteract()
      done = i + 1
      ctx.reportProgress(done, NEED)
      waitFrames(ctx, 2)
    }
    ctx.reportSuccess('Bedroom is tidy')
    return true
  },
}

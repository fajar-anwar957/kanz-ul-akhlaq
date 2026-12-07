import meta from './feature.json'
import type { FeatureModule } from '../types'
import { goPlace, softPlace, waitFrames } from '../helpers'

let unsub: (() => void) | null = null

export const waterCalf: FeatureModule = {
  id: 'water_calf',
  meta,
  async start(ctx) {
    await goPlace(ctx, 'outdoor', 4.2, 2.5)
    ctx.spawnMarker('water_bucket', 'outdoor', { x: 3.6, z: 2.0 }, ['pick_up'], {
      type: 'water',
      item: 'water_bucket',
      label: 'Water bucket',
      color: 0x4fc3f7,
    })
    ctx.spawnMarker('calf_bowl', 'outdoor', { x: 4.2, z: 2.5 }, ['place', 'put_down', 'put_in'], {
      type: 'bowl',
      label: 'Water bowl',
      color: 0x90caf9,
    })
    ctx.reportProgress(0, 1, 'Get water')
    unsub = ctx.onAction((ev) => {
      if (ev.type === 'pick_up' && ev.item === 'water_bucket') {
        ctx.reportProgress(0, 1, 'Pour at the bowl')
      }
      if (
        (ev.type === 'place' || ev.type === 'put_down' || ev.type === 'put_in') &&
        ev.item === 'water_bucket'
      ) {
        ctx.reportProgress(1, 1)
        ctx.reportSuccess('Calf has fresh water')
      }
    })
  },
  stop() {
    unsub?.()
  },
  async autoComplete(ctx) {
    await goPlace(ctx, 'outdoor', 3.6, 2.0)
    softPlace(ctx, 'outdoor', 3.6, 2.0)
    ctx.spawnMarker('water_bucket', 'outdoor', { x: 3.6, z: 2.0 }, ['pick_up'], {
      type: 'water',
      item: 'water_bucket',
    })
    ctx.spawnMarker('calf_bowl', 'outdoor', { x: 4.2, z: 2.5 }, ['place', 'put_down'], {
      type: 'bowl',
    })
    waitFrames(ctx, 2)
    ctx.hero.setInteractFilter({ action: 'pick_up' })
    ctx.hero.tryInteract()
    softPlace(ctx, 'outdoor', 4.2, 2.5)
    ctx.hero.setInteractFilter({ action: 'place' })
    ctx.hero.tryInteract()
    ctx.reportSuccess('Calf has fresh water')
    return true
  },
}

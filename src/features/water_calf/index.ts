import meta from './feature.json'
import type { FeatureModule } from '../types'
import { goPlace, softPlace, waitFrames } from '../helpers'

let unsub: (() => void) | null = null
let done = false

export const waterCalf: FeatureModule = {
  id: 'water_calf',
  meta,
  async start(ctx) {
    done = false
    await goPlace(ctx, 'outdoor', 4.2, 2.5)
    ctx.spawnMarker('water_bucket', 'outdoor', { x: 3.6, z: 2.0 }, ['pick_up'], {
      type: 'water',
      item: 'water_bucket',
      prop: 'water_bucket',
      label: 'Water bucket',
      color: 0x4fc3f7,
    })
    // Floor pad beside the calf pen bowl stand
    ctx.spawnMarker('calf_bowl', 'outdoor', { x: 4.85, z: 2.75 }, ['place', 'put_down', 'put_in'], {
      type: 'bowl',
      label: 'Water bowl',
      color: 0x90caf9,
    })
    ctx.reportProgress(0, 1, 'Get the water bucket')
    unsub = ctx.onAction((ev) => {
      if (done) return
      if (ev.type === 'pick_up' && ev.item === 'water_bucket') {
        ctx.reportProgress(0, 1, 'Pour at the bowl')
      }
      if (
        (ev.type === 'place' || ev.type === 'put_down' || ev.type === 'put_in') &&
        ev.item === 'water_bucket'
      ) {
        done = true
        ctx.reportProgress(1, 1)
        ctx.reportSuccess('Calf has fresh water')
      }
    })
  },
  stop() {
    unsub?.()
    unsub = null
  },
  async autoComplete(ctx) {
    await goPlace(ctx, 'outdoor', 3.6, 2.0)
    softPlace(ctx, 'outdoor', 3.6, 2.0)
    ctx.spawnMarker('water_bucket', 'outdoor', { x: 3.6, z: 2.0 }, ['pick_up'], {
      type: 'water',
      item: 'water_bucket',
      prop: 'water_bucket',
    })
    ctx.spawnMarker('calf_bowl', 'outdoor', { x: 4.85, z: 2.75 }, ['place', 'put_down'], {
      type: 'bowl',
    })
    waitFrames(ctx, 2)
    ctx.hero.setInteractFilter({ action: 'pick_up' })
    ctx.hero.tryInteract()
    softPlace(ctx, 'outdoor', 4.85, 2.75)
    ctx.hero.setInteractFilter({ action: 'place' })
    ctx.hero.tryInteract()
    ctx.reportSuccess('Calf has fresh water')
    return true
  },
}

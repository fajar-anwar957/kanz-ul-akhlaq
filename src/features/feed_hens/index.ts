import meta from './feature.json'
import type { FeatureModule } from '../types'
import { goPlace, waitFrames } from '../helpers'

let unsub: (() => void) | null = null

export const feedHens: FeatureModule = {
  id: 'feed_hens',
  meta,
  async start(ctx) {
    await goPlace(ctx, 'outdoor', 4.5, 2.8)
    ctx.spawnMarker('hen_feed', 'outdoor', { x: 3.5, z: 2.2 }, ['pick_up'], {
      type: 'feed',
      item: 'hen_feed',
      label: 'Hen feed',
      color: 0xffe082,
    })
    ctx.spawnMarker('coop_bowl', 'outdoor', { x: 5, z: 3 }, ['place', 'put_down', 'put_in'], {
      type: 'bowl',
      label: 'Coop bowl',
      color: 0xa1887f,
    })
    ctx.reportProgress(0, 1, 'Get the feed')
    unsub = ctx.onAction((ev) => {
      if (ev.type === 'pick_up' && ev.item === 'hen_feed') {
        ctx.reportProgress(0, 1, 'Take feed to the coop')
      }
      if (
        (ev.type === 'place' || ev.type === 'put_down' || ev.type === 'put_in') &&
        ev.item === 'hen_feed'
      ) {
        ctx.reportProgress(1, 1, 'Hens fed!')
        ctx.reportSuccess('The hens are happy')
      }
    })
  },
  stop() {
    unsub?.()
  },
  async autoComplete(ctx) {
    await goPlace(ctx, 'outdoor', 3.5, 2.2)
    ctx.spawnMarker('hen_feed', 'outdoor', { x: 3.5, z: 2.2 }, ['pick_up'], {
      type: 'feed',
      item: 'hen_feed',
      label: 'Hen feed',
    })
    ctx.spawnMarker('coop_bowl', 'outdoor', { x: 5, z: 3 }, ['place', 'put_down'], {
      type: 'bowl',
      label: 'Coop bowl',
    })
    waitFrames(ctx, 4)
    ctx.hero.setInteractFilter({ action: 'pick_up' })
    ctx.hero.tryInteract()
    ctx.setPlayerNear(5, 0.1, 3)
    waitFrames(ctx, 4)
    ctx.hero.setInteractFilter({ action: 'place' })
    ctx.hero.tryInteract()
    ctx.reportSuccess('The hens are happy')
    return true
  },
}

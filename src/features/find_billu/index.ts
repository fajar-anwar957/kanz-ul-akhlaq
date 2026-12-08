import meta from './feature.json'
import type { FeatureModule } from '../types'
import { goPlace, softPlace, waitFrames } from '../helpers'

let found = false
let searchedLiving = false
let unsub: (() => void) | null = null

export const findBillu: FeatureModule = {
  id: 'find_billu',
  meta,
  async start(ctx) {
    found = false
    searchedLiving = false
    await goPlace(ctx, 'home_interior', -1.5, 1.0)
    // egg_basket stands in for Billu's basket (no cat model in props)
    ctx.spawnMarker('billu_basket_lr', 'home', { x: -2, z: 1 }, ['search', 'inspect'], {
      type: 'basket',
      prop: 'egg_basket',
      label: 'Billu basket',
      color: 0xffcc80,
    })
    ctx.reportProgress(0, 2, 'Search living room')
    unsub = ctx.onAction(async (ev) => {
      if (found) return
      if (ev.type !== 'search' && ev.type !== 'inspect') return
      if (ev.objectId?.includes('billu_basket_lr') && !searchedLiving) {
        searchedLiving = true
        ctx.reportProgress(1, 2, 'Try the bedroom')
        await goPlace(ctx, 'bedroom', -1.5, -1.0)
        ctx.spawnMarker('billu_hide_bed', 'bedroom', { x: -1.5, z: -1 }, ['search', 'inspect'], {
          type: 'basket',
          prop: 'teddy',
          label: 'Under the bed',
          color: 0xffab91,
        })
      }
      if (ev.objectId?.includes('billu_hide_bed')) {
        found = true
        ctx.reportProgress(2, 2, 'Found Billu!')
        ctx.reportSuccess('Billu meows hello')
      }
    })
  },
  stop() {
    unsub?.()
    unsub = null
  },
  async autoComplete(ctx) {
    await goPlace(ctx, 'home_interior', -2, 1)
    softPlace(ctx, 'home', -2, 1)
    ctx.spawnMarker('billu_basket_lr', 'home', { x: -2, z: 1 }, ['search'], {
      type: 'basket',
      prop: 'egg_basket',
      label: 'Billu basket',
    })
    waitFrames(ctx, 2)
    ctx.hero.setInteractFilter({ action: 'search' })
    ctx.hero.tryInteract()
    await goPlace(ctx, 'bedroom', -1.5, -1)
    softPlace(ctx, 'bedroom', -1.5, -1)
    ctx.spawnMarker('billu_hide_bed', 'bedroom', { x: -1.5, z: -1 }, ['search'], {
      type: 'basket',
      prop: 'teddy',
      label: 'Under the bed',
    })
    waitFrames(ctx, 2)
    ctx.hero.setInteractFilter({ action: 'search' })
    ctx.hero.tryInteract()
    found = true
    ctx.reportSuccess('Billu meows hello')
    return true
  },
}

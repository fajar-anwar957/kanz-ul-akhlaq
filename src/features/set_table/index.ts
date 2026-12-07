import meta from './feature.json'
import type { FeatureModule } from '../types'
import { goPlace, softPlace, waitFrames } from '../helpers'

const NEED = 3
let placed = 0
let unsub: (() => void) | null = null

export const setTable: FeatureModule = {
  id: 'set_table',
  meta,
  async start(ctx) {
    placed = 0
    await goPlace(ctx, 'kitchen_interior', 0.5, 0.5)
    for (let i = 0; i < NEED; i++) {
      ctx.spawnMarker(`dish_${i}`, 'kitchen', { x: -1.2 + i * 0.35, z: 0.2 }, ['pick_up'], {
        type: 'dish',
        item: 'dish',
        label: 'Dish',
        color: 0xfff8e1,
      })
    }
    ctx.spawnMarker('table_spot', 'kitchen', { x: 0.8, z: -0.2 }, ['place', 'put_down', 'put_in'], {
      type: 'table',
      label: 'Kitchen table',
      color: 0xbcaaa4,
    })
    ctx.reportProgress(0, NEED)
    unsub = ctx.onAction((ev) => {
      if (
        (ev.type === 'place' || ev.type === 'put_down' || ev.type === 'put_in') &&
        ev.item === 'dish'
      ) {
        placed++
        ctx.reportProgress(placed, NEED, `Set ${placed}/${NEED}`)
        if (placed >= NEED) ctx.reportSuccess('Table is ready')
      }
    })
  },
  stop() {
    unsub?.()
  },
  async autoComplete(ctx) {
    await goPlace(ctx, 'kitchen_interior', -1.2, 0.2)
    softPlace(ctx, 'kitchen', -1.2, 0.2)
    for (let i = 0; i < NEED; i++) {
      ctx.spawnMarker(`dish_${i}`, 'kitchen', { x: -1.2 + i * 0.35, z: 0.2 }, ['pick_up'], {
        type: 'dish',
        item: 'dish',
      })
    }
    ctx.spawnMarker('table_spot', 'kitchen', { x: 0.8, z: -0.2 }, ['place', 'put_down'], {
      type: 'table',
    })
    for (let i = 0; i < NEED; i++) {
      softPlace(ctx, 'kitchen', -1.2 + i * 0.35, 0.2)
      ctx.hero.setInteractFilter({ action: 'pick_up' })
      ctx.hero.tryInteract()
      softPlace(ctx, 'kitchen', 0.8, -0.2)
      ctx.hero.setInteractFilter({ action: 'place' })
      ctx.hero.tryInteract()
      placed = i + 1
      ctx.reportProgress(placed, NEED)
      waitFrames(ctx, 2)
    }
    ctx.reportSuccess('Table is ready')
    return true
  },
}

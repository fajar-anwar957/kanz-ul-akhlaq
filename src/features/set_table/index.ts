import meta from './feature.json'
import type { FeatureModule } from '../types'
import { goPlace, softPlace, waitFrames } from '../helpers'

const PLATES = ['plate', 'plate', 'tea_cup'] as const
let placed = 0
let unsub: (() => void) | null = null

function isTableItem(item?: string | null): boolean {
  return item === 'plate' || item === 'tea_cup' || item === 'dish'
}

export const setTable: FeatureModule = {
  id: 'set_table',
  meta,
  async start(ctx) {
    placed = 0
    await goPlace(ctx, 'kitchen_interior', 0.5, 0.5)
    PLATES.forEach((prop, i) => {
      ctx.spawnMarker(`dish_${i}`, 'kitchen', { x: -1.2 + i * 0.35, z: 0.2 }, ['pick_up'], {
        type: 'dish',
        item: prop,
        prop,
        label: prop === 'tea_cup' ? 'Cup' : 'Plate',
        color: 0xfff8e1,
      })
    })
    // Floor spot in front of the table (not on the tabletop)
    ctx.spawnMarker('table_spot', 'kitchen', { x: 0.8, z: 0.55 }, ['place', 'put_down', 'put_in'], {
      type: 'table',
      label: 'Kitchen table',
      color: 0xbcaaa4,
    })
    ctx.reportProgress(0, PLATES.length, 'Set the table')
    unsub = ctx.onAction((ev) => {
      if (
        (ev.type === 'place' || ev.type === 'put_down' || ev.type === 'put_in') &&
        isTableItem(ev.item)
      ) {
        placed++
        ctx.reportProgress(placed, PLATES.length, `Set ${placed}/${PLATES.length}`)
        if (placed >= PLATES.length) ctx.reportSuccess('Table is ready')
      }
    })
  },
  stop() {
    unsub?.()
    unsub = null
  },
  async autoComplete(ctx) {
    await goPlace(ctx, 'kitchen_interior', -1.2, 0.2)
    softPlace(ctx, 'kitchen', -1.2, 0.2)
    PLATES.forEach((prop, i) => {
      ctx.spawnMarker(`dish_${i}`, 'kitchen', { x: -1.2 + i * 0.35, z: 0.2 }, ['pick_up'], {
        type: 'dish',
        item: prop,
        prop,
      })
    })
    ctx.spawnMarker('table_spot', 'kitchen', { x: 0.8, z: 0.55 }, ['place', 'put_down'], {
      type: 'table',
    })
    for (let i = 0; i < PLATES.length; i++) {
      softPlace(ctx, 'kitchen', -1.2 + i * 0.35, 0.2)
      ctx.hero.setInteractFilter({ action: 'pick_up' })
      ctx.hero.tryInteract()
      softPlace(ctx, 'kitchen', 0.8, 0.55)
      ctx.hero.setInteractFilter({ action: 'place' })
      ctx.hero.tryInteract()
      placed = i + 1
      ctx.reportProgress(placed, PLATES.length)
      waitFrames(ctx, 2)
    }
    ctx.reportSuccess('Table is ready')
    return true
  },
}

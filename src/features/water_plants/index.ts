import meta from './feature.json'
import type { FeatureModule } from '../types'
import { goPlace, waitFrames } from '../helpers'

const NEED = 3
let watered = 0
let unsub: (() => void) | null = null

export const waterPlants: FeatureModule = {
  id: 'water_plants',
  meta,
  async start(ctx) {
    watered = 0
    await goPlace(ctx, 'outdoor', -6, 4)
    ctx.spawnMarker('watering_can', 'outdoor', { x: -5.2, z: 3.5 }, ['pick_up'], {
      type: 'water',
      item: 'watering_can',
      prop: 'watering_can',
      label: 'Watering can',
      color: 0x4fc3f7,
    })
    for (let i = 0; i < NEED; i++) {
      ctx.spawnMarker(
        `plant_${i}`,
        'outdoor',
        { x: -6.5 + i * 0.8, z: 4.2 },
        ['place', 'put_down', 'put_in'],
        {
          type: 'plant',
          prop: 'flower_pot',
          label: 'Plant',
          color: 0x66bb6a,
        },
      )
    }
    ctx.reportProgress(0, NEED, 'Water each plant')
    unsub = ctx.onAction((ev) => {
      if (
        (ev.type === 'place' || ev.type === 'put_down' || ev.type === 'put_in') &&
        (ev.item === 'watering_can' || ev.item === 'water_bucket')
      ) {
        watered++
        if (watered < NEED) ctx.hero.setCarriedItem('watering_can')
        ctx.reportProgress(watered, NEED, `Watered ${watered}/${NEED}`)
        if (watered >= NEED) ctx.reportSuccess('Garden drinks happily')
      }
    })
  },
  stop() {
    unsub?.()
    unsub = null
  },
  async autoComplete(ctx) {
    await goPlace(ctx, 'outdoor', -5.2, 3.5)
    ctx.spawnMarker('watering_can', 'outdoor', { x: -5.2, z: 3.5 }, ['pick_up'], {
      type: 'water',
      item: 'watering_can',
      prop: 'watering_can',
    })
    for (let i = 0; i < NEED; i++) {
      ctx.spawnMarker(`plant_${i}`, 'outdoor', { x: -6.5 + i * 0.8, z: 4.2 }, ['place', 'put_down'], {
        type: 'plant',
        prop: 'flower_pot',
      })
    }
    waitFrames(ctx, 3)
    ctx.hero.setInteractFilter({ action: 'pick_up' })
    ctx.hero.tryInteract()
    for (let i = 0; i < NEED; i++) {
      ctx.setPlayerNear(-6.5 + i * 0.8, 0.1, 4.2)
      waitFrames(ctx, 3)
      ctx.hero.setCarriedItem('watering_can')
      ctx.hero.setInteractFilter({ action: 'place' })
      ctx.hero.tryInteract()
      watered = i + 1
      ctx.reportProgress(watered, NEED)
    }
    ctx.reportSuccess('Garden drinks happily')
    return true
  },
}

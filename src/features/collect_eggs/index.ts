import meta from './feature.json'
import type { FeatureModule } from '../types'
import { goPlace, waitFrames } from '../helpers'

const NEED = 4
let got = 0
let unsub: (() => void) | null = null

export const collectEggs: FeatureModule = {
  id: 'collect_eggs',
  meta,
  async start(ctx) {
    got = 0
    await goPlace(ctx, 'outdoor', 5, 3)
    for (let i = 0; i < NEED; i++) {
      ctx.spawnMarker(
        `egg_${i}`,
        'outdoor',
        { x: 4.4 + (i % 2) * 0.7, z: 2.6 + Math.floor(i / 2) * 0.7 },
        ['pick_up', 'inspect'],
        { type: 'egg', item: 'egg', label: 'Egg', color: 0xfff8e1 },
      )
    }
    ctx.reportProgress(0, NEED, 'Collect carefully')
    unsub = ctx.onAction((ev) => {
      if (ev.type === 'pick_up' && ev.item === 'egg') {
        got++
        ctx.hero.setCarriedItem(null)
        ctx.reportProgress(got, NEED, `Eggs ${got}/${NEED}`)
        if (got >= NEED) ctx.reportSuccess('Eggs collected')
      }
    })
  },
  stop() {
    unsub?.()
  },
  async autoComplete(ctx) {
    await goPlace(ctx, 'outdoor', 5, 3)
    for (let i = 0; i < NEED; i++) {
      const x = 4.4 + (i % 2) * 0.7
      const z = 2.6 + Math.floor(i / 2) * 0.7
      ctx.spawnMarker(`egg_${i}`, 'outdoor', { x, z }, ['pick_up'], {
        type: 'egg',
        item: 'egg',
      })
      ctx.setPlayerNear(x, 0.1, z)
      waitFrames(ctx, 3)
      ctx.hero.setInteractFilter({ action: 'pick_up' })
      ctx.hero.tryInteract()
      ctx.hero.setCarriedItem(null)
      got = i + 1
      ctx.reportProgress(got, NEED)
    }
    ctx.reportSuccess('Eggs collected')
    return true
  },
}

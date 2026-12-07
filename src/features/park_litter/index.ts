import meta from './feature.json'
import type { FeatureModule, FeatureContext } from '../types'
import { goPlace, softPlace, waitFrames } from '../helpers'

const TOTAL = 5
let collected = 0
let unsub: (() => void) | null = null

function spawnLitter(ctx: FeatureContext): void {
  const base = { x: -6, z: 2 }
  for (let i = 0; i < TOTAL; i++) {
    const ang = (i / TOTAL) * Math.PI * 2
    ctx.spawnMarker(
      `litter_${i}`,
      'city',
      { x: base.x + Math.cos(ang) * 1.4, z: base.z + Math.sin(ang) * 1.4 },
      ['pick_up'],
      { type: 'litter', item: 'litter', label: 'Litter', color: 0x8d6e63 },
    )
  }
}

export const parkLitter: FeatureModule = {
  id: 'park_litter',
  meta,
  async start(ctx) {
    collected = 0
    await goPlace(ctx, 'city', -6, 2.4)
    spawnLitter(ctx)
    ctx.reportProgress(0, TOTAL)
    unsub = ctx.onAction((ev) => {
      if (ev.type === 'pick_up' && (ev.item === 'litter' || ev.objectId?.includes('litter'))) {
        collected++
        ctx.hero.setCarriedItem(null)
        ctx.reportProgress(collected, TOTAL, `Litter ${collected}/${TOTAL}`)
        if (collected >= TOTAL) ctx.reportSuccess('Park looks tidy!')
      }
    })
  },
  stop() {
    unsub?.()
    unsub = null
  },
  async autoComplete(ctx) {
    await goPlace(ctx, 'city', -6, 2.4)
    softPlace(ctx, 'city', -6, 2.4)
    spawnLitter(ctx)
    for (let i = 0; i < TOTAL; i++) {
      const ang = (i / TOTAL) * Math.PI * 2
      softPlace(ctx, 'city', -6 + Math.cos(ang) * 1.4, 2 + Math.sin(ang) * 1.4)
      ctx.hero.setInteractFilter({ action: 'pick_up' })
      ctx.hero.tryInteract()
      ctx.hero.setCarriedItem(null)
      collected = i + 1
      ctx.reportProgress(collected, TOTAL)
      waitFrames(ctx, 2)
    }
    ctx.reportSuccess('Park looks tidy!')
    return true
  },
}

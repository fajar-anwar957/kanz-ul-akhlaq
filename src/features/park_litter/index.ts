import meta from './feature.json'
import type { FeatureModule, FeatureContext } from '../types'
import { goPlace, softPlace, waitFrames } from '../helpers'

const LITTER = ['litter_bottle', 'litter_paper', 'litter_wrapper', 'litter_bottle', 'litter_paper'] as const
let collected = 0
let unsub: (() => void) | null = null

function isLitter(item?: string | null, objectId?: string | null): boolean {
  if (item && (item === 'litter' || item.startsWith('litter_'))) return true
  return !!objectId?.includes('litter')
}

function spawnLitter(ctx: FeatureContext): void {
  const base = { x: -6, z: 2 }
  LITTER.forEach((prop, i) => {
    const ang = (i / LITTER.length) * Math.PI * 2
    ctx.spawnMarker(
      `litter_${i}`,
      'city',
      { x: base.x + Math.cos(ang) * 1.4, z: base.z + Math.sin(ang) * 1.4 },
      ['pick_up'],
      {
        type: 'litter',
        item: prop,
        prop,
        label: prop.replace('litter_', '').replace('_', ' '),
        color: 0x8d6e63,
      },
    )
  })
  // Floor pad beside the dustbin (bin mesh sits offset; pad is on the ground)
  ctx.spawnMarker('park_bin', 'city', { x: -6.75, z: 3.2 }, ['place', 'put_down', 'put_in'], {
    type: 'bin',
    prop: 'dustbin',
    label: 'Dustbin',
    color: 0x78909c,
  })
}

export const parkLitter: FeatureModule = {
  id: 'park_litter',
  meta,
  async start(ctx) {
    collected = 0
    await goPlace(ctx, 'city', -6, 2.4)
    spawnLitter(ctx)
    ctx.reportProgress(0, LITTER.length, 'Pick up litter')
    unsub = ctx.onAction((ev) => {
      if (ev.type === 'pick_up' && isLitter(ev.item, ev.objectId)) {
        collected++
        ctx.hero.setCarriedItem(null)
        ctx.reportProgress(collected, LITTER.length, `Litter ${collected}/${LITTER.length}`)
        if (collected >= LITTER.length) ctx.reportSuccess('Park looks tidy!')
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
    for (let i = 0; i < LITTER.length; i++) {
      const ang = (i / LITTER.length) * Math.PI * 2
      softPlace(ctx, 'city', -6 + Math.cos(ang) * 1.4, 2 + Math.sin(ang) * 1.4)
      ctx.hero.setInteractFilter({ action: 'pick_up' })
      ctx.hero.tryInteract()
      ctx.hero.setCarriedItem(null)
      collected = i + 1
      ctx.reportProgress(collected, LITTER.length)
      waitFrames(ctx, 2)
    }
    ctx.reportSuccess('Park looks tidy!')
    return true
  },
}

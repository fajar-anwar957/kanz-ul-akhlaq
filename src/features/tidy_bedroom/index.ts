import meta from './feature.json'
import type { FeatureModule } from '../types'
import { goPlace, softPlace, waitFrames } from '../helpers'

const TOYS = ['teddy', 'toy_car', 'pencil', 'school_bag', 'football'] as const
let done = 0
let unsub: (() => void) | null = null
const TOY_SET = new Set<string>([...TOYS, 'toy'])

export const tidyBedroom: FeatureModule = {
  id: 'tidy_bedroom',
  meta,
  async start(ctx) {
    done = 0
    await goPlace(ctx, 'bedroom', 0, 0)
    TOYS.forEach((prop, i) => {
      ctx.spawnMarker(`toy_${i}`, 'bedroom', { x: -0.5 + i * 0.45, z: 0.8 }, ['pick_up'], {
        type: 'toy',
        item: prop,
        prop,
        label: prop.replace('_', ' '),
        color: 0xf48fb1,
      })
    })
    // Floor pad in front of the shelf (not on top of it)
    ctx.spawnMarker('toy_shelf', 'bedroom', { x: -1.5, z: -0.35 }, ['place', 'put_down', 'put_in'], {
      type: 'shelf',
      label: 'Toy shelf',
      color: 0xce93d8,
    })
    ctx.reportProgress(0, TOYS.length, 'Put toys away')
    unsub = ctx.onAction((ev) => {
      if (
        (ev.type === 'place' || ev.type === 'put_down' || ev.type === 'put_in') &&
        ev.item &&
        TOY_SET.has(ev.item)
      ) {
        done++
        ctx.reportProgress(done, TOYS.length, `Toys ${done}/${TOYS.length}`)
        if (done >= TOYS.length) ctx.reportSuccess('Bedroom is tidy')
      }
    })
  },
  stop() {
    unsub?.()
    unsub = null
  },
  async autoComplete(ctx) {
    await goPlace(ctx, 'bedroom', 0, 0.8)
    softPlace(ctx, 'bedroom', 0, 0.8)
    TOYS.forEach((prop, i) => {
      ctx.spawnMarker(`toy_${i}`, 'bedroom', { x: -0.5 + i * 0.45, z: 0.8 }, ['pick_up'], {
        type: 'toy',
        item: prop,
        prop,
      })
    })
    ctx.spawnMarker('toy_shelf', 'bedroom', { x: -1.5, z: -0.35 }, ['place', 'put_down'], {
      type: 'shelf',
    })
    for (let i = 0; i < TOYS.length; i++) {
      softPlace(ctx, 'bedroom', -0.5 + i * 0.45, 0.8)
      ctx.hero.setInteractFilter({ action: 'pick_up' })
      ctx.hero.tryInteract()
      softPlace(ctx, 'bedroom', -1.5, -0.35)
      ctx.hero.setInteractFilter({ action: 'place' })
      ctx.hero.tryInteract()
      done = i + 1
      ctx.reportProgress(done, TOYS.length)
      waitFrames(ctx, 2)
    }
    ctx.reportSuccess('Bedroom is tidy')
    return true
  },
}

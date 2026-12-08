import meta from './feature.json'
import type { FeatureModule } from '../types'
import { goPlace, softPlace, waitFrames } from '../helpers'

let given = 0
let unsub: (() => void) | null = null
const NEED = 2
const ITEMS = new Set(['glasses', 'tea_cup', 'tea'])

function isHelpItem(item?: string | null): boolean {
  return !!item && ITEMS.has(item)
}

export const helpDada: FeatureModule = {
  id: 'help_dada',
  meta,
  async start(ctx) {
    given = 0
    await goPlace(ctx, 'kitchen_interior', 0.5, 0.4)
    ctx.spawnMarker('glasses', 'kitchen', { x: -0.8, z: 0.6 }, ['pick_up'], {
      type: 'glasses',
      item: 'glasses',
      prop: 'glasses',
      label: 'Glasses',
      color: 0x90caf9,
    })
    ctx.spawnMarker('tea', 'kitchen', { x: 0.2, z: 0.8 }, ['pick_up'], {
      type: 'tea',
      item: 'tea_cup',
      prop: 'tea_cup',
      label: 'Tea',
      color: 0x8d6e63,
    })
    // Always-available give target so the activity cannot soft-lock without NPC
    ctx.spawnMarker('dada_chair', 'home', { x: 1.5, z: 1.2 }, ['give', 'place', 'put_down'], {
      type: 'npc',
      label: 'Dada Jan',
      color: 0xbcaaa4,
    })
    ctx.reportProgress(0, NEED, 'Gather glasses & tea')
    unsub = ctx.onAction(async (ev) => {
      if (ev.type === 'pick_up' && isHelpItem(ev.item)) {
        ctx.reportProgress(given, NEED, `Bring ${ev.item === 'tea_cup' ? 'tea' : ev.item} to Dada Jan`)
        await goPlace(ctx, 'home_interior', 1.5, 1.2)
        ctx.hero.setInteractFilter({ action: 'give', characterId: 'Dada Jan' })
      }
      if (
        (ev.type === 'give' || ev.type === 'place' || ev.type === 'put_down') &&
        isHelpItem(ev.item)
      ) {
        given++
        ctx.reportProgress(given, NEED, `Given ${given}/${NEED}`)
        if (given < NEED) {
          await goPlace(ctx, 'kitchen_interior', 0.2, 0.8)
          ctx.hero.setInteractFilter({ action: 'pick_up' })
        } else {
          ctx.reportSuccess('Dada Jan is comfortable')
        }
      }
    })
  },
  stop() {
    unsub?.()
    unsub = null
  },
  async autoComplete(ctx) {
    await goPlace(ctx, 'kitchen_interior', -0.8, 0.6)
    softPlace(ctx, 'kitchen', -0.8, 0.6)
    ctx.spawnMarker('glasses', 'kitchen', { x: -0.8, z: 0.6 }, ['pick_up'], {
      type: 'glasses',
      item: 'glasses',
      prop: 'glasses',
    })
    ctx.spawnMarker('tea', 'kitchen', { x: 0.2, z: 0.8 }, ['pick_up'], {
      type: 'tea',
      item: 'tea_cup',
      prop: 'tea_cup',
    })
    ctx.spawnMarker('dada_chair', 'home', { x: 1.5, z: 1.2 }, ['give', 'place'], {
      type: 'npc',
      label: 'Dada Jan',
    })
    waitFrames(ctx, 2)
    ctx.hero.setInteractFilter({ action: 'pick_up' })
    ctx.hero.tryInteract()
    await goPlace(ctx, 'home_interior', 1.5, 1.2)
    softPlace(ctx, 'home', 1.5, 1.2)
    const actors = (
      window as unknown as {
        __test?: { livingActors?: () => Array<{ id: string; position: { x: number; z: number } }> }
      }
    ).__test?.livingActors?.()
    const dada = actors?.find((a) => /dada/i.test(a.id))
    if (dada) {
      softPlace(ctx, 'home', dada.position.x + 0.7, dada.position.z)
      ctx.hero.setInteractFilter({ action: 'give', characterId: dada.id })
      ctx.hero.tryInteract()
    } else {
      ctx.hero.setInteractFilter({ action: 'give' })
      if (!ctx.hero.tryInteract()) {
        ctx.hero.setInteractFilter({ action: 'place' })
        ctx.hero.tryInteract()
      }
    }
    softPlace(ctx, 'kitchen', 0.2, 0.8)
    ctx.hero.setInteractFilter({ action: 'pick_up' })
    ctx.hero.tryInteract()
    softPlace(ctx, 'home', 1.5, 1.2)
    if (dada) {
      softPlace(ctx, 'home', dada.position.x + 0.7, dada.position.z)
      ctx.hero.setInteractFilter({ action: 'give', characterId: dada.id })
      ctx.hero.tryInteract()
    } else {
      ctx.hero.setInteractFilter({ action: 'place' })
      ctx.hero.tryInteract()
    }
    given = NEED
    ctx.reportSuccess('Dada Jan is comfortable')
    return true
  },
}

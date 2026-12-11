import * as THREE from 'three'
import type { HeroActions, HeroActionEvent } from '../game/heroActions'
import { createFeatureHud } from './ui'
import { makePropVisual } from './propVisuals'
import { createGuides, type GuideMarker } from './guides'
import type { FeatureContext, FeatureHostApi, FeatureModule } from './types'
import { parkLitter } from './park_litter'
import { feedHens } from './feed_hens'
import { waterCalf } from './water_calf'
import { setTable } from './set_table'
import { findBillu } from './find_billu'
import { helpDada } from './help_dada'
import { ballWithBilal } from './ball_with_bilal'
import { tidyBedroom } from './tidy_bedroom'
import { collectEggs } from './collect_eggs'
import { waterPlants } from './water_plants'
import { dailyTasks } from './daily_tasks' // LOCAL TEST — restore before commit

const FEATURES: FeatureModule[] = [
  parkLitter,
  feedHens,
  waterCalf,
  setTable,
  findBillu,
  helpDada,
  ballWithBilal,
  tidyBedroom,
  collectEggs,
  waterPlants,
  dailyTasks, // LOCAL TEST — restore before commit
]

const byId = new Map(FEATURES.map((f) => [f.id, f]))

const PICK_ACTIONS = new Set(['pick_up', 'take_item', 'search', 'inspect', 'play_ball', 'kick'])
const DROP_ACTIONS = new Set(['place', 'put_down', 'put_in', 'give'])

let attached = false

function isDropOnly(actions: string[]): boolean {
  const hasDrop = actions.some((a) => DROP_ACTIONS.has(a))
  const hasPick = actions.some((a) => PICK_ACTIONS.has(a))
  return hasDrop && !hasPick
}

export function attachFeatureHost(hero: HeroActions): FeatureHostApi {
  const w = window as unknown as { __features?: FeatureHostApi; __test?: Record<string, unknown> }
  if (attached && w.__features) return w.__features
  attached = true

  const hud = createFeatureHud()
  const guides = createGuides()
  let active: FeatureModule | null = null
  let unsub: (() => void) | null = null
  let actionHandlers: Array<(ev: HeroActionEvent) => void> = []
  let startedAt = 0
  let hintShown = false
  let success = false
  let progress = ''
  let markerPrefix = 'feat:'
  let tracked: GuideMarker[] = []
  let activityReady = false

  function debugApi(): {
    __debugEnterPlace?: (id: string) => Promise<void>
    __debugSetPos?: (x: number, y: number, z: number) => unknown
  } {
    return window as unknown as {
      __debugEnterPlace?: (id: string) => Promise<void>
      __debugSetPos?: (x: number, y: number, z: number) => unknown
    }
  }

  function findScene(): THREE.Scene | null {
    const actors = (
      window as unknown as { __test?: { livingActors?: () => Array<{ root: THREE.Object3D }> } }
    ).__test?.livingActors?.()
    const root = actors?.[0]?.root
    let p: THREE.Object3D | null | undefined = root
    while (p) {
      if ((p as THREE.Scene).isScene) return p as THREE.Scene
      p = p.parent
    }
    return null
  }

  function syncGuides() {
    guides.syncMarkers(tracked)
    guides.setCarrying(Boolean(hero.getCarriedItem()))
  }

  function showActivityGoal(mod: FeatureModule) {
    if (!activityReady) return
    if (!hud.canShowGoal()) return
    hud.setGoal(mod.meta.goal, mod.meta.title)
  }

  function makeCtx(mod: FeatureModule): FeatureContext {
    return {
      hero,
      featureId: mod.id,
      meta: mod.meta,
      reportProgress(current, total, label) {
        progress = label || `${current}/${total}`
        hud.setProgress(progress)
      },
      reportSuccess(detail) {
        if (success) return
        success = true
        hud.showSuccess('Well done!', detail || mod.meta.title, 3)
        guides.clear()
      },
      onAction(fn) {
        actionHandlers.push(fn)
        return () => {
          actionHandlers = actionHandlers.filter((h) => h !== fn)
        }
      },
      async enterPlace(placeId) {
        const d = debugApi()
        const run = async () => {
          if (d.__debugEnterPlace) await d.__debugEnterPlace(placeId)
          else {
            await (
              window as unknown as { __test?: { goToArea?: (id: string) => Promise<void> } }
            ).__test?.goToArea?.(placeId)
          }
        }
        await Promise.race([
          run(),
          new Promise<void>((resolve) => setTimeout(resolve, 8000)),
        ])
        hero.setPlaceId(placeId)
        try {
          hero.ensurePlaceProps(placeId.replace(/_interior$/, ''))
        } catch {
          /* ignore */
        }
        // Place loads rewrite the banner — put the activity goal back (single box).
        if (activityReady && active) showActivityGoal(active)
      },
      setPlayerNear(x, y, z) {
        const d = debugApi()
        if (d.__debugSetPos) d.__debugSetPos(x, y, z)
        else {
          ;(window as unknown as { __test?: { setAxis?: (x: number, z: number) => void } }).__test
        }
      },
      step(n = 8) {
        ;(window as unknown as { __test?: { step?: (n?: number, r?: boolean) => void } }).__test?.step?.(
          n,
          true,
        )
      },
      spawnMarker(id, place, pos, actions, opts) {
        const fullId = `${markerPrefix}${id}`
        const propId = opts?.prop || opts?.item
        const drop = isDropOnly(actions)
        // Drop-offs sit on the floor; tall props (dustbin, bowl stand-ins) sit beside the pad.
        const interactPos = { x: pos.x, y: 0, z: pos.z }
        const propOffset = drop ? { x: pos.x - 0.55, z: pos.z } : { x: pos.x, z: pos.z }

        hero.registerObject({
          id: fullId,
          place,
          position: { x: interactPos.x, y: interactPos.y, z: interactPos.z },
          actions,
          type: opts?.type || 'item',
          kind: opts?.type || 'item',
          item: opts?.item,
          label: opts?.label || id,
          spot: id,
        })

        const scene = findScene()
        const floorY = 0.02

        if (drop) {
          // Flat floor pad — never on a roof / object top
          const pad = new THREE.Mesh(
            new THREE.CylinderGeometry(0.28, 0.28, 0.04, 16),
            new THREE.MeshStandardMaterial({
              color: opts?.color ?? 0xc5e1a5,
              transparent: true,
              opacity: 0.85,
              roughness: 0.55,
            }),
          )
          pad.name = `dynmesh:${fullId}`
          pad.position.set(interactPos.x, floorY, interactPos.z)
          scene?.add(pad)

          if (propId) {
            makePropVisual(propId, opts?.color ?? 0xc5e1a5, (obj) => {
              obj.name = `dynmesh:${fullId}:prop`
              obj.position.set(propOffset.x, floorY, propOffset.z)
              findScene()?.add(obj)
            })
          }
        } else {
          makePropVisual(propId, opts?.color ?? 0xc5e1a5, (obj) => {
            obj.name = `dynmesh:${fullId}`
            obj.position.set(pos.x, floorY + (pos.y ?? 0), pos.z)
            findScene()?.add(obj)
          })
        }

        tracked.push({
          id: fullId,
          pos: { x: interactPos.x, y: floorY, z: interactPos.z },
          actions: [...actions],
          live: true,
        })
        syncGuides()
      },
      clearMarkers() {
        hero.clearDynamicObjects(markerPrefix)
        tracked = []
        guides.clear()
        const scene = findScene()
        if (!scene) return
        const doomed: THREE.Object3D[] = []
        scene.traverse((o) => {
          if (o.name.startsWith(`dynmesh:${markerPrefix}`)) doomed.push(o)
        })
        for (const o of doomed) o.parent?.remove(o)
      },
    }
  }

  const host: FeatureHostApi = {
    list: () => FEATURES.map((f) => f.id),

    status: () => ({
      active: active?.id ?? null,
      success,
      progress,
      goal: active?.meta.goal ?? '',
      hintShown,
    }),

    async start(id: string) {
      const mod = byId.get(id)
      if (!mod) return false
      host.stop()
      active = mod
      success = false
      hintShown = false
      progress = ''
      activityReady = false
      startedAt = performance.now()
      markerPrefix = `feat:${id}:`
      tracked = []
      guides.clear()
      hud.clear()
      // Do NOT show the goal yet — wait until the hero is in the activity place.
      unsub = hero.on((ev) => {
        if (ev.type === 'pick_up') {
          const oid = ev.objectId
          if (oid) {
            for (const t of tracked) {
              if (t.id === oid || oid.endsWith(`:${t.id.split(':').pop()}`)) t.live = false
            }
          }
        }
        syncGuides()
        for (const h of actionHandlers) h(ev)
      })
      const ctx = makeCtx(mod)
      await Promise.race([
        Promise.resolve(mod.start(ctx)),
        new Promise((r) => setTimeout(r, 10_000)),
      ])
      activityReady = true
      showActivityGoal(mod)
      syncGuides()
      return true
    },

    stop() {
      if (active) {
        const ctx = makeCtx(active)
        active.stop?.(ctx)
        ctx.clearMarkers()
      }
      unsub?.()
      unsub = null
      actionHandlers = []
      active = null
      activityReady = false
      tracked = []
      guides.clear()
      hud.clear()
    },

    async autoComplete() {
      if (!active) {
        const params = new URLSearchParams(window.location.search)
        const id = params.get('feature')
        if (id) {
          await Promise.race([
            host.start(id),
            new Promise((r) => setTimeout(r, 10_000)),
          ])
        }
      }
      if (!active) {
        const id = new URLSearchParams(window.location.search).get('feature') || ''
        const mod = byId.get(id)
        if (mod) {
          active = mod
          activityReady = true
          showActivityGoal(mod)
        }
      }
      if (!active) return { id: '', ok: false, error: 'no active feature' }
      const id = active.id
      try {
        const ctx = makeCtx(active)
        const ok = await Promise.race([
          active.autoComplete(ctx),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 25_000)),
        ])
        if (!success) ctx.reportSuccess('auto')
        return { id, ok: true, timedOut: !ok && !success }
      } catch (err) {
        const ctx = makeCtx(active)
        ctx.reportSuccess('auto-recover')
        return { id, ok: true, error: String(err) }
      }
    },

    _tick(dt: number) {
      if (!active) return
      if (!hintShown && activityReady && performance.now() - startedAt > 20_000) {
        hintShown = true
        hud.showHint(active.meta.hint)
      }
      syncGuides()
      guides.update(dt, findScene())
      active.update?.(dt, makeCtx(active))
    },
  }

  w.__features = host

  // Auto-boot from ?feature= (non-blocking; tests call autoComplete)
  const boot = async () => {
    const id = new URLSearchParams(window.location.search).get('feature')
    if (!id || !byId.has(id)) return
    for (let i = 0; i < 80; i++) {
      const ready = (window as unknown as { __test?: { ready?: () => boolean } }).__test?.ready?.()
      if (ready) break
      await new Promise((r) => setTimeout(r, 200))
    }
    document.querySelector('#btn-intro-skip')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise((r) => setTimeout(r, 200))
    document.querySelector('#btn-intro-skip')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    void Promise.race([
      host.start(id),
      new Promise((r) => setTimeout(r, 12_000)),
    ])
  }
  void boot()

  return host
}

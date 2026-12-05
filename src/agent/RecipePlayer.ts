import * as THREE from 'three'
import type { UIController } from '../ui/ui'
import type { WorldManager } from '../world/WorldManager'
import type { PlayerController } from '../engine/player'
import type { CameraRig } from '../engine/camera'
import type { InputController } from '../engine/input'
import { sound } from '../audio/sound'
import { gameState } from '../state/gameState'
import type { PlayEvent, RecipeScene, RecipeStep, SceneRecipe } from './types'
import type { AgentClient } from './AgentClient'
import { mapPlaceId, mapSpotName } from './normalizeRecipe'

export interface RecipePlayerDeps {
  worldManager: WorldManager
  getPlayer: () => PlayerController | null
  camera: CameraRig
  ui: UIController
  input: InputController
  agent: AgentClient
  scene: THREE.Scene
  goToArea: (areaId: string, entrySpot?: string) => Promise<void>
}

export interface RecipePlayer {
  start(recipe: SceneRecipe): Promise<void>
  update(dt: number): void
  isActive(): boolean
  getEvents(): PlayEvent[]
  dispose(): void
}

const PLACE_SPOT_ALIASES: Record<string, string[]> = {
  table: ['table', 'desk', 'counter', 'centre', 'center', 'front', 'kitchen_table'],
  sofa: ['sofa', 'bench', 'left', 'sit'],
  door: ['door', 'gate', 'entrance', 'exit', 'right', 'home_door', 'classroom_door', 'neighbour_door'],
  courtyard: ['courtyard', 'path', 'street', 'yard', 'back', 'garden_corner'],
  prayer_mat: ['prayer_mat', 'mihrab', 'mat'],
  bench: ['bench', 'sofa', 'park_bench'],
  gate: ['gate', 'door', 'entrance', 'school_gate'],
  street: ['street', 'path', 'courtyard', 'neighbour_door'],
  market: ['market', 'street', 'counter'],
  park: ['park', 'tree', 'swing', 'park_bench', 'bench'],
  counter: ['counter', 'table', 'market'],
  mihrab: ['mihrab', 'prayer_mat'],
  entrance: ['entrance', 'door', 'gate'],
  school_gate: ['gate', 'door'],
  kitchen_table: ['table'],
  park_bench: ['park', 'bench'],
  neighbour_door: ['street', 'door'],
  garden_corner: ['courtyard', 'path'],
  swing: ['park', 'tree'],
  home_door: ['door'],
}

export function createRecipePlayer(deps: RecipePlayerDeps): RecipePlayer {
  let recipe: SceneRecipe | null = null
  let sceneIndex = 0
  let stepIndex = 0
  let active = false
  let startedAt = 0
  let events: PlayEvent[] = []
  let hintsUsed = 0
  let points = 0
  let marker: THREE.Mesh | null = null
  let npcRoot = new THREE.Group()
  const npcs = new Map<string, THREE.Object3D>()
  let awaitingChoice = false
  let talkReady = false
  let clickTarget: string | null = null
  let unfinishedFields: string[] = []

  function log(type: string, extra: Partial<PlayEvent> = {}): void {
    if (!recipe) return
    events.push({
      t: (performance.now() - startedAt) / 1000,
      type,
      hints_used: hintsUsed,
      ...extra,
    })
  }

  function placeScale(): number {
    const cur = deps.worldManager.current
    if (!cur) return 1
    const place = deps.worldManager.loader.getPlace(cur.placeId)
    if (!place) return 1
    return deps.worldManager.loader.placeScale(place, cur.view)
  }

  function scalePos(p: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
    const s = placeScale()
    if (s === 1) return { ...p }
    return { x: p.x * s, y: p.y * s, z: p.z * s }
  }

  function resolveSpotName(placeId: string, spotName: string): { x: number; y: number; z: number; name: string } | null {
    const basePlace = placeId.endsWith('_interior') ? placeId.slice(0, -'_interior'.length) : placeId
    const spots = deps.worldManager.spotsForArea(placeId)
    if (!spots.length) {
      console.warn(`[RecipePlayer] no spots for place "${placeId}"`)
      return null
    }

    const mapped = mapSpotName(spotName)
    const wanted = mapped.toLowerCase()
    const exact = spots.find(
      (s) =>
        s.label.toLowerCase() === wanted ||
        s.id.toLowerCase() === wanted ||
        s.id.toLowerCase().endsWith(`_${wanted}`) ||
        s.label.toLowerCase() === spotName.toLowerCase(),
    )
    if (exact) return { ...scalePos(exact.position), name: exact.label }

    const aliases = [
      ...(PLACE_SPOT_ALIASES[wanted] ?? []),
      ...(PLACE_SPOT_ALIASES[spotName.toLowerCase()] ?? []),
      wanted,
    ]
    for (const alias of aliases) {
      const hit = spots.find(
        (s) =>
          s.label.toLowerCase() === alias ||
          s.id.toLowerCase().includes(alias) ||
          s.label.toLowerCase().includes(alias),
      )
      if (hit) {
        console.warn(
          `[RecipePlayer] spot "${spotName}" missing in ${basePlace} — using nearest "${hit.label}"`,
        )
        return { ...scalePos(hit.position), name: hit.label }
      }
    }

    const fallback = spots[0]
    console.warn(`[RecipePlayer] spot "${spotName}" missing in ${basePlace} — using "${fallback.label}"`)
    return { ...scalePos(fallback.position), name: fallback.label }
  }

  function clearMarker(): void {
    if (marker) {
      marker.parent?.remove(marker)
      marker.geometry.dispose()
      ;(marker.material as THREE.Material).dispose()
      marker = null
    }
  }

  function showMarkerAt(pos: { x: number; y: number; z: number }): void {
    clearMarker()
    const geo = new THREE.CylinderGeometry(0.55, 0.55, 0.08, 32)
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffe082,
      transparent: true,
      opacity: 0.85,
    })
    marker = new THREE.Mesh(geo, mat)
    marker.name = 'recipe-glow-marker'
    marker.position.set(pos.x, pos.y + 0.05, pos.z)
    deps.scene.add(marker)
  }

  function clearNpcs(): void {
    for (const obj of npcs.values()) {
      obj.parent?.remove(obj)
    }
    npcs.clear()
    npcRoot.clear()
  }

  function spawnCharacters(list: RecipeScene['characters'] | SceneRecipe['characters']): void {
    clearNpcs()
    if (!recipe || !list?.length) return
    const placeId = deps.worldManager.current?.placeId ?? recipe.place
    npcRoot = new THREE.Group()
    npcRoot.name = 'recipe-npcs'
    deps.scene.add(npcRoot)

    for (const ch of list) {
      if (ch.id === 'hero') continue
      const spot = resolveSpotName(placeId, ch.spot)
      if (!spot) continue
      const mesh = makeNpcPlaceholder(ch.id)
      mesh.position.set(spot.x, spot.y, spot.z)
      const anim = (ch.animation ?? ch.mood ?? 'idle').toLowerCase()
      if (anim.includes('wave')) mesh.rotation.y = Math.PI
      npcRoot.add(mesh)
      npcs.set(ch.id, mesh)
    }
  }

  function makeNpcPlaceholder(id: string): THREE.Group {
    const g = new THREE.Group()
    g.name = `npc-${id}`
    const color =
      /mother|father|teacher|grand/i.test(id)
        ? '#8D6E63'
        : /girl|sister|mariyam/i.test(id)
          ? '#F48FB1'
          : '#4FC3F7'
    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.28, 0.45, 4, 8),
      new THREE.MeshStandardMaterial({ color, roughness: 0.5 }),
    )
    body.position.y = 0.7
    body.castShadow = false
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 12, 12),
      new THREE.MeshStandardMaterial({ color: '#FFCC80', roughness: 0.55 }),
    )
    head.position.y = 1.25
    head.castShadow = false
    g.add(body, head)
    return g
  }

  async function beginScene(index: number): Promise<void> {
    if (!recipe) return
    sceneIndex = index
    stepIndex = 0
    awaitingChoice = false
    talkReady = false
    clickTarget = null
    const scene = recipe.scenes[index]
    if (!scene) {
      await finishAdventure()
      return
    }

    spawnCharacters(scene.characters?.length ? scene.characters : recipe.characters)

    if (scene.narration) {
      deps.ui.setTask(scene.narration)
      deps.ui.showDialogue({
        speaker: 'Najmi',
        portrait: 'najmi',
        text: scene.narration,
      })
      gameState.setPhase('dialogue')
      // Advance via existing Next button — hook once
      waitForDialogueDismiss().then(() => {
        gameState.setPhase('playing')
        deps.ui.hideDialogue()
        void runCurrentStep()
      })
      return
    }

    if (scene.dialogue?.length) {
      let i = 0
      const showNext = () => {
        if (!scene.dialogue || i >= scene.dialogue.length) {
          gameState.setPhase('playing')
          deps.ui.hideDialogue()
          void runCurrentStep()
          return
        }
        const line = scene.dialogue[i++]
        deps.ui.showDialogue({
          speaker: line.speaker ?? 'Friend',
          portrait: line.portrait ?? 'najmi',
          text: line.text,
        })
        gameState.setPhase('dialogue')
        waitForDialogueDismiss().then(showNext)
      }
      showNext()
      return
    }

    await runCurrentStep()
  }

  function waitForDialogueDismiss(): Promise<void> {
    return new Promise((resolve) => {
      const btn = document.querySelector('#btn-dialogue-next')
      if (!btn) {
        window.setTimeout(resolve, 800)
        return
      }
      const handler = () => {
        btn.removeEventListener('click', handler)
        resolve()
      }
      btn.addEventListener('click', handler)
    })
  }

  async function runCurrentStep(): Promise<void> {
    if (!recipe) return
    const scene = recipe.scenes[sceneIndex]
    if (!scene) {
      await finishAdventure()
      return
    }
    const steps = scene.steps ?? []
    if (stepIndex >= steps.length) {
      const nextId = scene.next
      if (nextId && nextId !== 'end') {
        const idx = recipe.scenes.findIndex((s) => s.id === nextId)
        await beginScene(idx >= 0 ? idx : sceneIndex + 1)
      } else if (sceneIndex + 1 < recipe.scenes.length) {
        await beginScene(sceneIndex + 1)
      } else {
        await finishAdventure()
      }
      return
    }

    const step = steps[stepIndex]
    await activateStep(step)
  }

  async function activateStep(step: RecipeStep): Promise<void> {
    if (!recipe) return
    const placeId = deps.worldManager.current?.placeId ?? recipe.place
    clearMarker()
    talkReady = false
    clickTarget = null
    awaitingChoice = false

    switch (step.type) {
      case 'narrate': {
        deps.ui.showDialogue({
          speaker: step.speaker ?? 'Najmi',
          portrait: 'najmi',
          text: step.text ?? '',
        })
        gameState.setPhase('dialogue')
        await waitForDialogueDismiss()
        deps.ui.hideDialogue()
        gameState.setPhase('playing')
        completeStep(step)
        break
      }
      case 'go_to': {
        const spot = resolveSpotName(placeId, step.spot ?? 'table')
        if (spot) {
          showMarkerAt(spot)
          deps.ui.setTask(`Go to the ${spot.name}`)
        } else {
          unfinishedFields.push(`go_to.spot:${step.spot}`)
          completeStep(step)
        }
        break
      }
      case 'talk': {
        if (!step.character && step.target) step.character = step.target
        deps.ui.setTask('Walk near them and press Talk / E')
        talkReady = true
        break
      }
      case 'spot_the_problem': {
        clickTarget = step.target ?? ''
        deps.ui.setTask(step.hint ?? 'Find what is wrong and tap it.')
        enableClickPick(step)
        break
      }
      case 'choice': {
        awaitingChoice = true
        gameState.setPhase('choice')
        const options = (step.options ?? []).map((o) => ({
          id: o.id,
          label: o.label,
          correct: (o.points ?? 0) > 0,
          stars: Math.max(0, Math.round((o.points ?? 0) / 3)),
          response: o.response ?? '',
          sound: (o.points ?? 0) > 0 ? 'reward' : 'wrong_soft',
        }))
        deps.ui.showChoices(
          step.text ?? recipe.situation_text ?? recipe.intro_text ?? 'What will you do?',
          options,
        )
        // Intercept via one-shot listeners on choice buttons
        bindChoiceOnce(step)
        break
      }
      case 'pick_up':
      case 'give_item':
      case 'clean': {
        const spot = resolveSpotName(placeId, step.spot ?? step.target ?? 'table')
        if (spot) {
          showMarkerAt(spot)
          deps.ui.setTask(
            step.type === 'pick_up'
              ? 'Pick it up'
              : step.type === 'give_item'
                ? 'Give the item'
                : 'Clean it up',
          )
        } else {
          completeStep(step)
        }
        break
      }
      default: {
        unfinishedFields.push(`step.type:${String((step as RecipeStep).type)}`)
        completeStep(step)
      }
    }
  }

  function bindChoiceOnce(step: RecipeStep): void {
    const list = document.querySelector('#choice-list')
    if (!list) return
    const buttons = list.querySelectorAll('button')
    buttons.forEach((btn, i) => {
      const opt = step.options?.[i]
      if (!opt) return
      const handler = () => {
        buttons.forEach((b) => b.removeEventListener('click', handler as EventListener))
        deps.ui.hideChoices()
        const pts = opt.points ?? 0
        points += pts
        if (pts > 0) {
          gameState.addStars(Math.max(1, Math.round(pts / 3)))
          deps.ui.setStars(gameState.stars, true)
          sound.play('reward')
        } else {
          sound.play('wrong_soft')
        }
        log('choice_made', { choice_id: opt.id, step: step.type })
        gameState.setPhase('dialogue')
        deps.ui.showDialogue({
          speaker: 'Najmi',
          portrait: 'najmi',
          text: opt.response ?? (pts > 0 ? 'Well done!' : 'Let us think kindly.'),
        })
        waitForDialogueDismiss().then(async () => {
          deps.ui.hideDialogue()
          gameState.setPhase('playing')
          if (!opt.next || opt.next === 'end' || /^end/i.test(opt.next)) {
            await finishAdventure()
            return
          }
          if (opt.next) {
            const idx = recipe!.scenes.findIndex((s) => s.id === opt.next)
            if (idx >= 0) {
              await beginScene(idx)
              return
            }
            console.warn(`[RecipePlayer] choice next "${opt.next}" not found — ending`)
            await finishAdventure()
            return
          }
          completeStep(step)
        })
      }
      btn.addEventListener('click', handler)
    })
  }

  function enableClickPick(step: RecipeStep): void {
    const onClick = (_e: MouseEvent) => {
      if (!clickTarget) return
      // Click near the glowing marker counts as correct when the player is close
      const player = deps.getPlayer()
      if (!player || !marker) return
      const p = player.getPosition()
      const d = p.distanceTo(marker.position)
      if (d < 2.5) {
        window.removeEventListener('click', onClick)
        log('spot_correct', { target: step.target, step: step.type })
        sound.play('reward')
        points += step.points ?? 5
        gameState.addStars(1)
        deps.ui.setStars(gameState.stars, true)
        completeStep(step)
      } else {
        hintsUsed++
        log('spot_wrong', { target: step.target, step: step.type })
        deps.ui.showHint(step.hint ?? 'Look a little closer…')
        sound.play('wrong_soft', 0.35)
      }
    }
    // Also show a marker at the problem spot when possible
    const placeId = deps.worldManager.current?.placeId ?? recipe?.place ?? 'home'
    const spot = resolveSpotName(placeId, step.target ?? step.spot ?? 'table')
    if (spot) showMarkerAt(spot)
    window.addEventListener('click', onClick)
  }

  function completeStep(step: RecipeStep): void {
    log('step_done', { step: step.type, target: step.target ?? step.spot })
    clearMarker()
    talkReady = false
    clickTarget = null
    stepIndex += 1
    void runCurrentStep()
  }

  async function finishAdventure(): Promise<void> {
    if (!recipe) return
    active = false
    clearMarker()
    clearNpcs()
    log('adventure_end')

    await deps.agent.sendEvents(recipe.recipe_id, events)
    const end = await deps.agent.endSession(recipe.recipe_id)

    const stars = Math.max(1, Math.min(5, Math.round((end.points || points) / 2) || gameState.stars || 1))
    gameState.setPhase('reward')
    deps.ui.hideHud()
    deps.ui.hideDialogue()
    deps.ui.hideChoices()
    const q =
      end.question ||
      recipe.reflection_question ||
      ''
    const body = q ? `${end.reflection_text}\n\n${q}` : end.reflection_text
    deps.ui.showReward(
      stars,
      recipe.value ?? 'Kindness',
      'Play again tomorrow',
      body,
    )
    sound.play('level_complete')

    if (unfinishedFields.length) {
      console.warn('[RecipePlayer] unsupported / missing fields:', unfinishedFields)
    }
  }

  function update(_dt: number): void {
    if (!active || !recipe || awaitingChoice) return
    const player = deps.getPlayer()
    if (!player) return

    // Pulse marker
    if (marker) {
      marker.rotation.y += _dt * 1.5
      const s = 1 + Math.sin(performance.now() * 0.005) * 0.08
      marker.scale.set(s, 1, s)
    }

    const scene = recipe.scenes[sceneIndex]
    const step = scene?.steps?.[stepIndex]
    if (!step) return

    const pos = player.getPosition()

    if (step.type === 'go_to' && marker) {
      if (pos.distanceTo(marker.position) < 1.1) {
        sound.play('chime', 0.4)
        completeStep(step)
      }
    }

    if ((step.type === 'pick_up' || step.type === 'give_item' || step.type === 'clean') && marker) {
      if (pos.distanceTo(marker.position) < 1.2) {
        sound.play('pop', 0.45)
        points += step.points ?? 3
        completeStep(step)
      }
    }

    if (step.type === 'talk' && talkReady) {
      const charId = step.character ?? ''
      const npc = npcs.get(charId)
      const near = npc ? pos.distanceTo(npc.position) < 1.8 : marker ? pos.distanceTo(marker.position) < 1.8 : false
      const talkBtn = document.querySelector('#btn-talk-prompt') as HTMLElement | null
      if (talkBtn) talkBtn.classList.toggle('hidden', !near)
      if (near && (deps.input.consumeInteract() || talkBtnClicked())) {
        talkBtn?.classList.add('hidden')
        const text = step.text ?? 'Hello, friend!'
        deps.ui.showDialogue({
          speaker: step.character ?? 'Friend',
          portrait: 'najmi',
          text,
        })
        gameState.setPhase('dialogue')
        talkReady = false
        waitForDialogueDismiss().then(() => {
          deps.ui.hideDialogue()
          gameState.setPhase('playing')
          completeStep(step)
        })
      }
    }
  }

  let talkClick = false
  function talkBtnClicked(): boolean {
    if (talkClick) {
      talkClick = false
      return true
    }
    return false
  }

  function ensureTalkButton(): void {
    let btn = document.querySelector('#btn-talk-prompt') as HTMLButtonElement | null
    if (btn) return
    btn = document.createElement('button')
    btn.id = 'btn-talk-prompt'
    btn.className = 'btn talk-prompt hidden'
    btn.textContent = 'Talk'
    btn.addEventListener('click', () => {
      talkClick = true
      sound.play('click')
    })
    document.querySelector('#ui-root')?.appendChild(btn)
  }

  return {
    async start(next: SceneRecipe): Promise<void> {
      recipe = next
      events = []
      hintsUsed = 0
      points = 0
      unfinishedFields = []
      startedAt = performance.now()
      active = true
      ensureTalkButton()

      const place = mapPlaceId(next.scenes[0]?.place || next.place || 'home')
      deps.ui.showLoading("Preparing today's adventure…")
      deps.ui.setLoadingProgress(0.4)
      try {
        await deps.goToArea(place)
      } catch (err) {
        console.warn(`[RecipePlayer] place "${place}" failed — using home`, err)
        await deps.goToArea('home')
      }
      deps.ui.setLoadingProgress(1)
      deps.ui.hideLoading()
      deps.ui.setTask(
        next.situation_text ?? next.intro_text ?? next.summary ?? 'Explore and be kind!',
      )
      deps.ui.setStars(gameState.stars)
      log('adventure_start', { detail: next.recipe_id })
      await beginScene(0)
    },

    update,
    isActive: () => active,
    getEvents: () => [...events],
    dispose(): void {
      active = false
      clearMarker()
      clearNpcs()
      document.querySelector('#btn-talk-prompt')?.remove()
    },
  }
}

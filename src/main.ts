import './style.css'
import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { createGameScene } from './engine/scene'
import { createFollowCamera, endCinematic } from './engine/camera'
import { createInput } from './engine/input'
import { Character } from './engine/character'
import { createPlayer, type PlayerController } from './engine/player'
import { createUI, type UIController } from './ui/ui'
import { sound } from './audio/sound'
import { gameState } from './state/gameState'
import { loadAllData, WorldManager } from './world/WorldManager'
import { createIntro, type IntroController } from './game/intro'
import { createDebugOverlay } from './game/debugOverlay'
import { configureGltfLoader } from './world/gltfLoader'
import { createAgentClient } from './agent/AgentClient'
import { createRecipePlayer, type RecipePlayer } from './agent/RecipePlayer'
import { gameSettings } from './game/gameSettings'
import type { ChoiceDef, HeroId } from './types/data'

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas')
  const uiRoot = document.querySelector<HTMLElement>('#ui-root')
  if (!canvas || !uiRoot) throw new Error('Missing #game-canvas or #ui-root')

  const gameScene = createGameScene(canvas)
  configureGltfLoader(gameScene.renderer)
  const camera = createFollowCamera()
  const debug = createDebugOverlay(gameScene.scene)

  let worldManager: WorldManager | null = null
  let player: PlayerController | null = null
  let character: Character | null = null
  let intro: IntroController | null = null
  let physics: RAPIER.World | null = null
  let ui!: UIController
  let playing = false
  let sceneStarted = false
  let awaitingResponse = false
  let pendingReward = false
  let settingsFrom: 'menu' | 'pause' = 'menu'
  /** Ignore load_area zone triggers briefly after entering a place (spawn-in-door). */
  let zoneLoadCooldownUntil = 0
  let recipePlayer: RecipePlayer | null = null
  const agent = createAgentClient()

  const input = createInput()
  input.bindLookCanvas(canvas, (el) => {
    if (!(el instanceof Element)) return false
    return !!el.closest('#joy-base, .mobile-pad, .btn, .overlay-panel, .screen, .dialogue, .choice-popup, #btn-talk-prompt')
  })

  ui = createUI(uiRoot, {
    onPlay: () => {
      gameState.setPhase('hero')
      ui.showHeroSelect()
    },
    onOpenSettings: () => {
      settingsFrom =
        gameState.phase === 'paused' || gameState.phase === 'playing' ? 'pause' : 'menu'
      if (gameState.phase === 'playing') {
        gameState.setPhase('paused')
        sound.stopAmbient()
      }
      gameState.setPhase('settings')
      ui.showSettings(settingsFrom)
    },
    onCloseSettings: () => {
      if (settingsFrom === 'pause') {
        gameState.setPhase('paused')
        ui.showPause()
      } else {
        gameState.setPhase('menu')
        ui.showMenu()
      }
    },
    onSettingsChanged: () => {
      /* applied live via gameSettings store */
    },
    onSkipIntro: () => {
      intro?.skip()
      finishIntroToHero()
    },
    onIntroPlay: () => {
      finishIntroToHero()
    },
    onSelectHero: async (hero) => {
      gameSettings.saveHero(hero)
      await beginAdventure(hero)
    },
    onEnterArea: async (areaId) => {
      await goToArea(areaId)
    },
    onPause: () => {
      if (gameState.phase !== 'playing') return
      gameState.setPhase('paused')
      sound.stopAmbient()
      ui.showPause()
    },
    onResume: () => {
      gameState.setPhase('playing')
      sound.startAmbient()
      ui.hideAllScreens()
      ui.showHud()
    },
    onBackToMap: () => {
      returnToMap()
    },
    onBackToMenu: () => {
      returnToMenu()
    },
    onHint: () => {
      if (recipePlayer?.isActive()) {
        ui.showHint(gameState.currentTask || 'Follow the glowing marker.')
        return
      }
      const recipe = worldManager?.data.recipe
      if (!recipe) return
      if (gameState.currentAreaId !== recipe.areaId) {
        ui.showHint('Walk through the glowing door to the Cosy Room.')
      } else if (!sceneStarted) {
        ui.showHint('Stand by the table to start the kindness scene.')
      } else {
        ui.showHint(recipe.task)
      }
    },
    onDialogueNext: () => {
      if (recipePlayer?.isActive()) return
      advanceDialogue()
    },
    onChoice: (choice) => {
      if (recipePlayer?.isActive()) return
      handleChoice(choice)
    },
    onRewardContinue: () => {
      recipePlayer?.dispose()
      recipePlayer = null
      returnToMenu()
    },
    onToggleSound: (enabled) => {
      sound.setEnabled(enabled)
    },
  })

  ui.bindMobilePad({
    setAxis: (x, z) => {
      input.setAxis(x, z)
    },
  })

  // —— Boot ——
  ui.showLoading()
  ui.setLoadingProgress(0.1)

  await RAPIER.init()
  ui.setLoadingProgress(0.35)
  await sound.preload()
  ui.setLoadingProgress(0.55)

  const data = await loadAllData()
  ui.setLoadingProgress(0.7)

  physics = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
  worldManager = new WorldManager(gameScene.scene, physics, data)
  worldManager.attachGameScene(gameScene)
  await worldManager.initPlaces()
  ui.setLoadingProgress(0.85)

  gameScene.setSky(data.world.skyColor)
  gameScene.sun.color.set(data.world.sun.color)
  gameScene.sun.intensity = data.world.sun.intensity
  gameScene.sun.position.set(
    data.world.sun.position.x,
    data.world.sun.position.y,
    data.world.sun.position.z,
  )

  // Debug: F2 cycles worlds; C colliders; F FPS; H height marker
  window.addEventListener('keydown', (e) => {
    if (e.code === 'F2' && worldManager && player && gameState.phase === 'playing') {
      e.preventDefault()
      void worldManager.cycleWorld(player, camera).then((id) => {
        ui.showHint(`World: ${id}`)
      })
    }
    if (e.code === 'KeyC' && worldManager && gameState.phase === 'playing') {
      const on = worldManager.toggleColliderDebug()
      ui.showHint(on ? 'Colliders: ON' : 'Colliders: OFF')
    }
    if (e.code === 'KeyF' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const on = debug.toggleFps()
      ui.showHint(on ? 'Perf HUD: ON' : 'Perf HUD: OFF')
    }
    if (e.code === 'KeyH' && player && gameState.phase === 'playing') {
      debug.attachMarker(player.character.root)
      const on = debug.toggleHeightMarker()
      ui.showHint(on ? 'Height marker: ON (1.4 m)' : 'Height marker: OFF')
    }
  })

  // Debug helper for agents / QA: window.__debugEnterPlace('mosque' | 'mosque_interior')
  const debugApi = window as unknown as {
    __debugEnterPlace?: (id: string) => Promise<void>
    __debugState?: () => Record<string, unknown>
    __debugForceChoice?: (index?: number) => void
    __debugSnapNearNpc?: () => void
  }
  debugApi.__debugEnterPlace = async (id: string) => {
    if (!worldManager || !physics) return
    intro?.dispose()
    intro = null
    sound.stopIntroTheme()
    // Spawn a hero without starting an agent recipe (QA / screenshots)
    if (!player || !character) {
      gameState.resetForNewPlay()
      gameState.setHero('yusuf')
      character = new Character('yusuf')
      gameScene.scene.add(character.root)
      await character.loadModel()
      player = createPlayer(character, physics, worldManager.data.world.spawn)
    }
    recipePlayer?.dispose()
    recipePlayer = null
    await goToArea(id)
  }
  debugApi.__debugForceChoice = (index = 0) => {
    const buttons = document.querySelectorAll('#choice-list button')
    const btn = buttons[index] as HTMLButtonElement | undefined
    btn?.click()
  }
  debugApi.__debugSnapNearNpc = () => {
    if (!player) return
    const marker = gameScene.scene.getObjectByName('glow-marker')
    // Recipe markers are unnamed meshes — find yellow cylinder near origin of recipe
    let target: THREE.Object3D | null =
      gameScene.scene.getObjectByName('recipe-glow-marker') ?? marker ?? null
    if (!target) {
      gameScene.scene.traverse((o) => {
        if (target) return
        if (o instanceof THREE.Mesh && o.geometry?.type === 'CylinderGeometry') {
          target = o
        }
      })
    }
    if (!target) {
      // Snap slightly forward from current facing
      const p = player.getPosition()
      const yaw = player.character.root.rotation.y
      player.setPosition(p.x + Math.sin(yaw) * 1.2, p.y, p.z + Math.cos(yaw) * 1.2)
      return
    }
    player.setPosition(target.position.x, player.getGroundY(), target.position.z)
  }
  debugApi.__debugState = () => ({
    phase: gameState.phase,
    areaId: gameState.currentAreaId,
    placeId: worldManager?.current?.placeId ?? null,
    view: worldManager?.current?.view ?? null,
    worldId: worldManager?.current?.id ?? null,
    floorY: worldManager?.floorY ?? null,
    playerY: player?.getPosition().y ?? null,
    playerPos: player
      ? {
          x: +player.getPosition().x.toFixed(2),
          y: +player.getPosition().y.toFixed(2),
          z: +player.getPosition().z.toFixed(2),
        }
      : null,
    camPos: {
      x: +camera.camera.position.x.toFixed(2),
      y: +camera.camera.position.y.toFixed(2),
      z: +camera.camera.position.z.toFixed(2),
    },
    resolved: worldManager?.loader.resolveView(gameState.currentAreaId ?? 'home'),
    places: worldManager?.loader.getPlaces().map((p) => p.place) ?? [],
    meshCount: (() => {
      let n = 0
      worldManager?.current?.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) n++
      })
      return n
    })(),
  })

  ui.setLoadingProgress(0.9)

  // Dev-only agent badge + quick health probe (never blocks boot)
  if (import.meta.env.DEV) {
    ui.setAgentStatus('unknown')
    void agent.health().then((ok) => {
      ui.setAgentStatus(ok ? 'live' : 'offline')
    })
  }

  // Full-screen video intro (no 3D city on this screen)
  intro = await createIntro(ui)
  ui.setLoadingProgress(1)
  await wait(200)

  // Unlock audio on first gesture (browsers block autoplay)
  window.addEventListener(
    'pointerdown',
    () => {
      intro?.ensureAudio()
    },
    { once: true },
  )

  gameState.setPhase('intro')
  intro.start()

  function finishIntroToHero(): void {
    intro?.dispose()
    intro = null
    sound.stopIntroTheme()
    // Title → Play lands on hero select (remembered hero highlighted by flow)
    gameState.setPhase('menu')
    ui.showMenu()
  }

  async function beginAdventure(hero: HeroId): Promise<void> {
    if (!worldManager || !physics) return
    gameState.resetForNewPlay()
    gameState.setHero(hero)
    sceneStarted = false
    awaitingResponse = false

    recipePlayer?.dispose()
    recipePlayer = null

    if (player) {
      player.dispose(physics)
      player = null
    }
    if (character) {
      gameScene.scene.remove(character.root)
    }

    character = new Character(hero)
    gameScene.scene.add(character.root)
    await character.loadModel()
    player = createPlayer(character, physics, worldManager.data.world.spawn)

    // Agent-driven start: Preparing today's adventure → load recipe place
    ui.showLoading("Preparing today's adventure…")
    ui.setLoadingProgress(0.25)
    if (import.meta.env.DEV) ui.setAgentStatus('unknown')
    const { recipe, fromFallback } = await agent.startSession(hero)
    ui.setLoadingProgress(0.6)
    if (import.meta.env.DEV) {
      ui.setAgentStatus(fromFallback ? 'offline' : 'live')
    }
    if (fromFallback) {
      console.info('[kanz] Using fallback recipe (Gamist API offline or failed).')
    }

    recipePlayer = createRecipePlayer({
      worldManager,
      getPlayer: () => player,
      camera,
      ui,
      input,
      agent,
      scene: gameScene.scene,
      goToArea,
    })
    ui.setLoadingProgress(0.8)
    await recipePlayer.start(recipe)
  }

  async function goToArea(areaId: string, entrySpot?: string): Promise<void> {
    if (!worldManager || !player) return
    endCinematic(camera)
    playing = false
    const resolved = worldManager.loader.resolveView(areaId)
    const placeName = resolved?.place.name ?? areaId

    await ui.fadeOut(380)
    ui.showLoading(`Loading ${placeName}…`)
    ui.setLoadingProgress(0.2)

    const area = await worldManager.enterArea(areaId, player, camera, entrySpot)
    ui.setLoadingProgress(1)
    if (player) debug.attachMarker(player.character.root)

    // Use the requested id (mosque vs mosque_interior) for zones
    gameState.currentAreaId = areaId
    gameState.setPhase('playing')
    playing = true
    zoneLoadCooldownUntil = performance.now() + 1200
    worldManager.zones.clearInside()
    gameState.currentTask =
      areaId === worldManager.data.recipe.areaId ||
      area.id === worldManager.data.recipe.areaId
        ? worldManager.data.recipe.task
        : areaId === 'mosque_interior' || areaId.endsWith('_interior')
          ? 'You are inside. Walk to the exit doorway to go back outside.'
          : areaId === 'mosque'
            ? 'Walk to the arched door to go inside.'
            : 'Explore the yard. Find the door to the Cosy Room!'
    ui.hideAllScreens()
    ui.hideLoading()
    ui.showHud()
    ui.setTask(gameState.currentTask)
    ui.setStars(gameState.stars)
    sound.startAmbient()
    await ui.fadeIn(420)
  }

  function returnToMap(): void {
    playing = false
    sceneStarted = false
    gameState.sceneCompleted = false
    gameState.activeRecipe = null
    gameState.dialogueIndex = 0
    gameState.currentAreaId = null
    pendingReward = false
    awaitingResponse = false
    sound.stopAmbient()
    endCinematic(camera)
    gameState.setPhase('map')
    ui.hideHud()
    ui.hideDialogue()
    ui.hideChoices()
    if (worldManager) ui.showMap(worldManager.data.areas)
  }

  function returnToMenu(): void {
    playing = false
    sceneStarted = false
    recipePlayer?.dispose()
    recipePlayer = null
    sound.stopAmbient()
    gameState.setPhase('menu')
    ui.hideHud()
    ui.hideDialogue()
    ui.hideChoices()
    ui.showMenu()
  }

  function startRecipeScene(): void {
    if (!worldManager || sceneStarted || gameState.sceneCompleted) return
    sceneStarted = true
    const recipe = worldManager.data.recipe
    gameState.activeRecipe = recipe
    gameState.dialogueIndex = 0
    gameState.setPhase('dialogue')
    ui.setTask(recipe.task)
    ui.showDialogue(recipe.dialogue[0])
  }

  function advanceDialogue(): void {
    const recipe = gameState.activeRecipe
    if (!recipe) return

    if (pendingReward) {
      pendingReward = false
      showRewardScreen()
      return
    }

    if (awaitingResponse) {
      awaitingResponse = false
      gameState.pendingChoiceResponse = null
      ui.hideDialogue()
      gameState.setPhase('choice')
      ui.showChoices(recipe.task, recipe.choices)
      return
    }

    gameState.dialogueIndex += 1
    if (gameState.dialogueIndex < recipe.dialogue.length) {
      sound.play('chime', 0.35)
      ui.showDialogue(recipe.dialogue[gameState.dialogueIndex])
      return
    }

    ui.hideDialogue()
    gameState.setPhase('choice')
    ui.showChoices(recipe.task, recipe.choices)
  }

  function handleChoice(choice: ChoiceDef): void {
    const recipe = gameState.activeRecipe
    if (!recipe) return
    ui.hideChoices()
    sound.play(choice.sound || (choice.correct ? 'reward' : 'wrong_soft'))

    if (choice.correct) {
      gameState.sceneCompleted = true
      if (choice.stars > 0) {
        gameState.addStars(choice.stars)
        ui.setStars(gameState.stars, true)
        window.setTimeout(() => sound.play('star', 0.5), 180)
      }
      gameState.lastLearnedValue = recipe.valueArabic || recipe.value
      pendingReward = true
      awaitingResponse = false
      gameState.setPhase('dialogue')
      ui.showDialogue({
        speaker: 'Najmi',
        portrait: 'najmi',
        text: choice.response,
      })
    } else {
      awaitingResponse = true
      pendingReward = false
      gameState.pendingChoiceResponse = choice.response
      gameState.setPhase('dialogue')
      ui.showDialogue({
        speaker: 'Najmi',
        portrait: 'najmi',
        text: choice.response,
      })
    }
  }

  function showRewardScreen(): void {
    const recipe = gameState.activeRecipe
    if (!recipe) return
    playing = false
    sound.stopAmbient()
    sound.play('level_complete')
    gameState.setPhase('reward')
    ui.hideHud()
    ui.hideDialogue()
    ui.showReward(
      gameState.lastEarnedStars || recipe.starsOnComplete,
      recipe.valueArabic,
      recipe.reward.headline,
      recipe.reward.message,
    )
  }

  // —— Zone handling ——
  function processZones(): void {
    if (!worldManager || !player || !playing) return
    if (gameState.phase !== 'playing') return

    const areaId = gameState.currentAreaId
    if (!areaId) return

    const pos = player.getPosition()
    const hits = worldManager.zones.update(pos, areaId)

    let cameraViewActive = false

    let nearDoor = false
    for (const hit of hits) {
      const { zone, justEntered } = hit
      const action = zone.action

      if (action.type === 'camera_view') {
        cameraViewActive = true
        const view = worldManager.zones.getView(action.viewId)
        if (view) camera.setView(view)
      }

      if (action.type === 'load_area') {
        nearDoor = true
        if (justEntered && performance.now() >= zoneLoadCooldownUntil) {
          void goToArea(action.areaId, action.entrySpot)
          return
        }
      }

      if (action.type === 'start_scene' && justEntered) {
        startRecipeScene()
        return
      }
    }

    if (nearDoor) {
      worldManager.maybePreloadNearDoor(areaId, true)
    }

    if (!cameraViewActive) {
      camera.setView(null)
    }
  }

  // —— Loop ——
  function frame(): void {
    requestAnimationFrame(frame)
    const dt = Math.min(gameScene.clock.getDelta(), 0.05)

    if (intro && gameState.phase === 'intro') {
      intro.update(dt)
      // Video covers the screen — skip WebGL work during intro
      return
    }

    // Camera look / zoom whenever the player can see the world
    if (
      player &&
      (gameState.phase === 'playing' ||
        gameState.phase === 'paused' ||
        gameState.phase === 'dialogue' ||
        gameState.phase === 'choice')
    ) {
      const look = input.consumeLook()
      if (look.deltaYaw || look.deltaPitch) camera.applyLook(look.deltaYaw, look.deltaPitch)
      if (look.zoomDelta) camera.applyZoom(look.zoomDelta)
    }

    if (physics && playing && (gameState.phase === 'playing' || gameState.phase === 'dialogue' || gameState.phase === 'choice')) {
      if (gameState.phase === 'playing' && player) {
        player.update(dt, input.state, physics, {
          moveYaw: camera.getMoveYaw(),
          onFell: () => {
            void ui.fadeOut(120).then(() => ui.fadeIn(220))
          },
        })
        if (recipePlayer?.isActive()) recipePlayer.update(dt)
        else processZones()
      }
      physics.step()
      if (player) camera.follow(player.character.root, dt)
    } else if (player && gameState.phase === 'paused') {
      camera.follow(player.character.root, dt)
    }

    gameScene.updateSkyFollow(camera.camera)
    gameScene.renderer.render(gameScene.scene, camera.camera)
    debug.update(gameScene.renderer, dt)
  }

  requestAnimationFrame(frame)
}

function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

main().catch((err) => {
  console.error(err)
  const uiRoot = document.querySelector('#ui-root')
  if (uiRoot) {
    uiRoot.innerHTML = `<div class="screen"><h2>Something went wrong</h2><p>${String(err)}</p></div>`
  }
})

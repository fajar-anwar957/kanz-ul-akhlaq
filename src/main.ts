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
import { runWalkTest, type WalkTestReport } from './game/walkTest'
import { createLivingWorld } from './game/livingWorld'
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
  /** When true, door/zone transitions are paused (walk-test harness). */
  let zonesPaused = false
  let awaitingResponse = false
  let pendingReward = false
  let settingsFrom: 'menu' | 'pause' = 'menu'
  /** Ignore load_area zone triggers briefly after entering a place (spawn-in-door). */
  let zoneLoadCooldownUntil = 0
  let recipePlayer: RecipePlayer | null = null
  const livingWorld = createLivingWorld(gameScene.scene)
  const agent = createAgentClient()

  const input = createInput()
  const groundRay = new THREE.Raycaster()
  const groundNdc = new THREE.Vector2()
  input.bindLookCanvas(
    canvas,
    (el) => {
      if (!(el instanceof Element)) return false
      return !!el.closest(
        '#joy-base, .mobile-pad, .btn, .overlay-panel, .screen, .dialogue, .choice-popup, #btn-talk-prompt',
      )
    },
    (clientX, clientY) => {
      // Click / tap ground → walk there (not during choice popup or pause)
      if (!player || !worldManager?.current) return
      if (gameState.phase === 'choice' || gameState.phase === 'paused') return
      if (!playing) return
      const rect = canvas.getBoundingClientRect()
      groundNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1
      groundNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1
      groundRay.setFromCamera(groundNdc, camera.camera)
      const targets = worldManager.current.floorTargets
      if (!targets.length) return
      const hits = groundRay.intersectObjects(targets, true)
      const hit = hits.find((h) => {
        if (!h.face) return h.point.y < player!.getPosition().y + 1.5
        const n = h.face.normal.clone().transformDirection(h.object.matrixWorld)
        return n.y > 0.4
      })
      if (!hit) return
      player.setNavigateTarget(hit.point.x, hit.point.y, hit.point.z)
    },
  )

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
  livingWorld.setPhysics(physics)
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
    if (
      e.code === 'KeyC' &&
      worldManager &&
      playing &&
      gameState.phase !== 'choice' &&
      gameState.phase !== 'paused'
    ) {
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

  ;(window as unknown as { __debugSetColliders?: (on: boolean) => void }).__debugSetColliders = (
    on,
  ) => {
    worldManager?.setColliderDebug(on)
  }

  // Debug helper for agents / QA: window.__debugEnterPlace('mosque' | 'mosque_interior')
  const debugApi = window as unknown as {
    __debugEnterPlace?: (id: string) => Promise<void>
    __debugState?: () => Record<string, unknown>
    __debugForceMove?: (seconds?: number) => Promise<Record<string, unknown>>
    __debugForceChoice?: (index?: number) => void
    __debugSnapNearNpc?: () => void
    __debugSetPos?: (x: number, y: number, z: number) => unknown
    __debugOverlaps?: () => unknown
    __debugSolidAabbs?: () => Array<{
      name: string
      cx: number
      cy: number
      cz: number
      sx: number
      sy: number
      sz: number
    }>
    __walkTest?: (trials?: number) => Promise<WalkTestReport>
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
    playing,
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
    input: {
      axisX: input.state.axisX,
      axisZ: input.state.axisZ,
      forward: input.state.forward,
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
    colliderCount: worldManager?.current?.worldColliders?.colliders.length ?? null,
    living: worldManager?.livingPropsDebug?.() ?? null,
  })
  debugApi.__debugSetPos = (x: number, y: number, z: number) => {
    player?.setPosition(x, y, z)
    player?.markSafe()
    return player?.getPosition() ?? null
  }
  debugApi.__debugOverlaps = () => {
    if (!player || !physics) return { count: 0, hits: [] as unknown[] }
    const halfH = 0.45
    const radius = 0.25
    const centerOff = 0.7
    const p = player.getPosition()
    const cap = new RAPIER.Capsule(halfH, radius)
    const hits: Array<{
      x: number
      y: number
      z: number
      hx: number
      hy: number
      hz: number
      shape: string
    }> = []
    physics.intersectionsWithShape(
      { x: p.x, y: p.y + centerOff, z: p.z },
      { x: 0, y: 0, z: 0, w: 1 },
      cap,
      (col) => {
        const body = col.parent()
        if (
          body &&
          (body.bodyType() === RAPIER.RigidBodyType.KinematicPositionBased ||
            body.bodyType() === RAPIER.RigidBodyType.KinematicVelocityBased ||
            body.bodyType() === RAPIER.RigidBodyType.Dynamic)
        ) {
          return true
        }
        const t = col.translation()
        const sh = col.shape as unknown as {
          halfExtents?: { x: number; y: number; z: number }
        } | null
        const he = sh?.halfExtents ?? { x: 0, y: 0, z: 0 }
        // Rapier Collider.computeAabb() for trimesh (no halfExtents)
        const aabb =
          typeof (col as unknown as { computeAabb?: () => { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } } }).computeAabb ===
          'function'
            ? (col as unknown as { computeAabb: () => { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } } }).computeAabb()
            : null
        const hx = he.x || (aabb ? Math.max(0.05, (aabb.max.x - aabb.min.x) / 2) : 0.05)
        const hy = he.y || (aabb ? Math.max(0.05, (aabb.max.y - aabb.min.y) / 2) : 0.05)
        const hz = he.z || (aabb ? Math.max(0.05, (aabb.max.z - aabb.min.z) / 2) : 0.05)
        const cx = he.x ? t.x : aabb ? (aabb.min.x + aabb.max.x) / 2 : t.x
        const cy = he.y ? t.y : aabb ? (aabb.min.y + aabb.max.y) / 2 : t.y
        const cz = he.z ? t.z : aabb ? (aabb.min.z + aabb.max.z) / 2 : t.z
        hits.push({
          x: +cx.toFixed(2),
          y: +cy.toFixed(2),
          z: +cz.toFixed(2),
          hx: +hx.toFixed(2),
          hy: +hy.toFixed(2),
          hz: +hz.toFixed(2),
          shape: String(col.shapeType()),
        })
        return true
      },
    )
    return { count: hits.length, hits, pos: { x: p.x, y: p.y, z: p.z } }
  }
  debugApi.__debugSolidAabbs = () => {
    const root = worldManager?.current?.root
    if (!root) return []
    const out: Array<{
      name: string
      cx: number
      cy: number
      cz: number
      sx: number
      sy: number
      sz: number
    }> = []
    const box = new THREE.Box3()
    const size = new THREE.Vector3()
    const center = new THREE.Vector3()
    root.updateMatrixWorld(true)
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.geometry) return
      const name = `${obj.name} ${obj.parent?.name ?? ''}`
      if (/rug|carpet|mat\b|leaf|decal|poster|painting|glass|pane|sky/i.test(name)) return
      box.setFromObject(obj)
      if (box.isEmpty()) return
      box.getSize(size)
      box.getCenter(center)
      if (Math.max(size.x, size.y, size.z) < 0.45) return
      // Skip flat floor slabs
      if (size.y < 0.25 && Math.max(size.x, size.z) > 2) return
      out.push({
        name: name.trim().slice(0, 40),
        cx: +center.x.toFixed(2),
        cy: +center.y.toFixed(2),
        cz: +center.z.toFixed(2),
        sx: +size.x.toFixed(2),
        sy: +size.y.toFixed(2),
        sz: +size.z.toFixed(2),
      })
    })
    // Prefer larger solids first
    out.sort((a, b) => b.sx * b.sy * b.sz - a.sx * a.sy * a.sz)
    return out.slice(0, 40)
  }
  debugApi.__walkTest = async (trials = 30) => {
    ui.showHint('Walk test running…')
    zonesPaused = true
    let report: WalkTestReport
    try {
      report = await runWalkTest({
        enterPlace: async (id) => {
          await debugApi.__debugEnterPlace?.(id)
        },
        getPlayer: () => player,
        getWorld: () => worldManager,
        getPhysics: () => physics,
        setRun: (on) => {
          input.state.run = on
        },
        stepMovement: (dt) => {
          if (!player || !physics || !playing) return
          player.update(dt, input.state, physics, {
            moveYaw: camera.getMoveYaw(),
          })
          physics.step()
        },
        trials,
        threshold: 28,
      })
    } finally {
      zonesPaused = false
    }
    ui.showHint(
      report.passed
        ? `Walk test PASS (≥${report.threshold}/30)`
        : `Walk test needs fixes (<${report.threshold}/30)`,
    )
    return report
  }
  debugApi.__debugForceMove = async (seconds = 0.6) => {
    const before = player?.getPosition().clone() ?? null
    // Self-drive fixed steps so headless/rAF throttling cannot starve movement
    input.setAxis(0, -1)
    const steps = Math.max(1, Math.round(seconds * 60))
    const prevPaused = zonesPaused
    zonesPaused = true
    try {
      if (player && physics) {
        for (let i = 0; i < steps; i++) {
          player.fixedUpdate(1 / 60, input.state, physics, {
            moveYaw: camera.getMoveYaw(),
          })
          physics.step()
        }
        player.syncVisual(1, 1 / 60)
      }
    } finally {
      zonesPaused = prevPaused
      input.setAxis(0, 0)
    }
    const after = player?.getPosition().clone() ?? null
    return {
      before: before ? { x: +before.x.toFixed(3), y: +before.y.toFixed(3), z: +before.z.toFixed(3) } : null,
      after: after ? { x: +after.x.toFixed(3), y: +after.y.toFixed(3), z: +after.z.toFixed(3) } : null,
      moved:
        before && after
          ? +Math.hypot(after.x - before.x, after.z - before.z).toFixed(3)
          : null,
      moveDebug: player?.getMoveDebug() ?? null,
      phase: gameState.phase,
      playing,
    }
  }
  ;(window as unknown as {
    __debugNavigate?: (x: number, y: number, z: number, seconds?: number) => Promise<unknown>
  }).__debugNavigate = async (x, y, z, seconds = 1.5) => {
    if (!player || !physics) return null
    player.setNavigateTarget(x, y, z)
    const before = player.getPosition().clone()
    const steps = Math.max(1, Math.round(seconds * 60))
    const prevPaused = zonesPaused
    zonesPaused = true
    try {
      for (let i = 0; i < steps; i++) {
        player.fixedUpdate(1 / 60, input.state, physics, {
          moveYaw: camera.getMoveYaw(),
        })
        physics.step()
      }
      player.syncVisual(1, 1 / 60)
    } finally {
      zonesPaused = prevPaused
    }
    const after = player.getPosition().clone()
    return {
      before: { x: before.x, y: before.y, z: before.z },
      after: { x: after.x, y: after.y, z: after.z },
      moved: Math.hypot(after.x - before.x, after.z - before.z),
      distToTarget: Math.hypot(after.x - x, after.z - z),
    }
  }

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
    // Optional: ?recipe=<id> plays an exact reviewed adventure from the desk.
    ui.showLoading("Preparing today's adventure…")
    ui.setLoadingProgress(0.25)
    if (import.meta.env.DEV) ui.setAgentStatus('unknown')
    const forcedId = new URLSearchParams(window.location.search).get('recipe')
    let recipe: Awaited<ReturnType<typeof agent.startSession>>['recipe'] | null = null
    let fromFallback = false
    if (forcedId) {
      const forced = await agent.fetchReviewedRecipe(forcedId)
      if (forced) {
        recipe = forced
        fromFallback = Boolean(forced.recipe_id?.startsWith('fallback'))
        console.info(`[kanz] Playing reviewed recipe ${forcedId}`)
      } else {
        console.warn(`[kanz] ?recipe=${forcedId} not found — falling back to session/start`)
      }
    }
    if (!recipe) {
      const started = await agent.startSession(hero)
      recipe = started.recipe
      fromFallback = started.fromFallback
    }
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
    recipePlayer.setStoryNpcHook((n) => livingWorld.setStoryNpcCount(n))
    ui.setLoadingProgress(0.8)
    await recipePlayer.start(recipe)
  }

  async function goToArea(areaId: string, entrySpot?: string): Promise<void> {
    if (!worldManager || !player) return
    endCinematic(camera)
    playing = false
    const resolved = worldManager.loader.resolveView(areaId)
    const placeName = resolved?.place.name ?? areaId
    const quick = zonesPaused // walk-test: skip long fades

    if (!quick) await ui.fadeOut(380)
    ui.showLoading(`Loading ${placeName}…`)
    ui.setLoadingProgress(0.2)

    const area = await worldManager.enterArea(areaId, player, camera, entrySpot)
    ui.setLoadingProgress(1)
    if (player) debug.attachMarker(player.character.root)

    // Use the requested id (mosque vs mosque_interior) for zones
    gameState.currentAreaId = areaId
    gameState.setPhase('playing')
    playing = true
    zoneLoadCooldownUntil = performance.now() + (quick ? 0 : 1200)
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
    try {
      ui.hideAllScreens()
      ui.hideLoading()
      ui.showHud()
      ui.setTask(gameState.currentTask)
      ui.setStars(gameState.stars)
    } catch (err) {
      console.warn('[goToArea] UI update skipped', err)
    }
    if (!quick)     sound.startAmbient()
    // Fill the place with a few background people + soft ambient bed
    if (!quick && player) {
      const stand = player.getPosition()
      void livingWorld.setPlace(areaId, worldManager.floorY, {
        x: stand.x,
        y: worldManager.floorY,
        z: stand.z,
      })
    }
    await ui.fadeIn(quick ? 80 : 800)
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
    livingWorld.clear()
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
        text: choice.response,
        narrator: true,
      })
    } else {
      awaitingResponse = true
      pendingReward = false
      gameState.pendingChoiceResponse = choice.response
      gameState.setPhase('dialogue')
      ui.showDialogue({
        text: choice.response,
        narrator: true,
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
    if (!worldManager || !player || !playing || zonesPaused) return
    // Doors / zones while walking — blocked only by choice popup or pause
    if (gameState.phase === 'choice' || gameState.phase === 'paused') return

    const areaId = gameState.currentAreaId
    if (!areaId) return

    const pos = player.getPosition()
    const hits = worldManager.zones.update(pos, areaId)

    let cameraViewActive = false

    let nearDoor = false
    for (const hit of hits) {
      const { zone, justEntered } = hit
      const action = zone.action

      if (action.type === 'camera_view' && gameState.phase === 'playing') {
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

      if (action.type === 'start_scene' && justEntered && gameState.phase === 'playing') {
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

  // Fixed 60 Hz physics; render interpolates between steps
  const FIXED_DT = 1 / 60
  let physicsAccum = 0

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
        gameState.phase === 'choice' ||
        gameState.phase === 'reward')
    ) {
      const look = input.consumeLook()
      if (look.deltaYaw || look.deltaPitch) camera.applyLook(look.deltaYaw, look.deltaPitch)
      if (look.zoomDelta) camera.applyZoom(look.zoomDelta)
    }

    // Only choice popup and pause menu lock walking
    const movementLocked =
      gameState.phase === 'choice' || gameState.phase === 'paused'

    if (physics && playing && player) {
      if (!zonesPaused && !movementLocked) {
        physicsAccum += dt
        // Cap spiral (long frames)
        if (physicsAccum > 0.25) physicsAccum = 0.25
        const moveOpts = {
          moveYaw: camera.getMoveYaw(),
          onFell: () => {
            void ui.fadeOut(120).then(() => ui.fadeIn(220))
          },
        }
        while (physicsAccum >= FIXED_DT) {
          player.fixedUpdate(FIXED_DT, input.state, physics, moveOpts)
          physics.step()
          physicsAccum -= FIXED_DT
        }
        player.syncVisual(physicsAccum / FIXED_DT, dt)
        if (recipePlayer?.isActive()) {
          recipePlayer.update(dt)
        }
        livingWorld.update(dt, player.getPosition(), camera.camera.position)
        worldManager?.updateLivingProps(
          dt,
          player.getPosition(),
          player.getMoveDebug().speed,
        )
        processZones()
      } else if (!zonesPaused && movementLocked) {
        // Still step physics so static world stays consistent; no hero input
        physicsAccum = 0
        physics.step()
        player.syncVisual(1, dt)
      }
      camera.follow(player.character.root, dt)
      if (worldManager?.current) {
        fadeCameraOccluders(
          gameScene.scene,
          camera.camera.position,
          player.character.root.position,
          worldManager.current.root,
        )
      }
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

const OCCLUDE_NAME =
  /tree|palm|pine|oak|bush|shrub|plant|hedge|foliage|leaf|leaves|ivy|fern/i
const occludePrev = new WeakMap<THREE.Material, { transparent: boolean; opacity: number; depthWrite: boolean }>()
const occludeActive = new Set<THREE.Material>()
const occludeRay = new THREE.Raycaster()
const occludeDir = new THREE.Vector3()
const occludeLook = new THREE.Vector3()
let occludeTick = 0

/** Fade vegetation that blocks the view of the hero (camera still ignores it for collision). */
function fadeCameraOccluders(
  _scene: THREE.Scene,
  camPos: THREE.Vector3,
  heroPos: THREE.Vector3,
  worldRoot: THREE.Object3D,
): void {
  // Every other frame is enough — keeps interiors near 60fps
  occludeTick++
  if (occludeTick % 2 === 1) return

  occludeLook.copy(heroPos)
  occludeLook.y += 1.05
  occludeDir.subVectors(occludeLook, camPos)
  const dist = occludeDir.length()
  if (dist < 0.2) return
  occludeDir.multiplyScalar(1 / dist)
  occludeRay.set(camPos, occludeDir)
  occludeRay.near = 0.15
  occludeRay.far = Math.max(0.2, dist - 0.35)
  const hits = occludeRay.intersectObject(worldRoot, true)

  const keep = new Set<THREE.Material>()
  for (const hit of hits) {
    const obj = hit.object
    if (!(obj instanceof THREE.Mesh)) continue
    const name = `${obj.name} ${obj.parent?.name ?? ''}`
    if (!OCCLUDE_NAME.test(name)) continue
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
    for (const m of mats) {
      if (!m) continue
      keep.add(m)
      if (!occludePrev.has(m)) {
        occludePrev.set(m, {
          transparent: m.transparent,
          opacity: m.opacity,
          depthWrite: m.depthWrite,
        })
        m.transparent = true
        m.opacity = 0.3
        m.depthWrite = false
        m.needsUpdate = true
        occludeActive.add(m)
      } else if (m.opacity !== 0.3) {
        m.opacity = 0.3
      }
    }
  }

  for (const m of [...occludeActive]) {
    if (keep.has(m)) continue
    const prev = occludePrev.get(m)
    if (prev) {
      m.transparent = prev.transparent
      m.opacity = prev.opacity
      m.depthWrite = prev.depthWrite
      m.needsUpdate = true
      occludePrev.delete(m)
    }
    occludeActive.delete(m)
  }
}

main().catch((err) => {
  console.error(err)
  const uiRoot = document.querySelector('#ui-root')
  if (uiRoot) {
    uiRoot.innerHTML = `<div class="screen"><h2>Something went wrong</h2><p>${String(err)}</p></div>`
  }
})

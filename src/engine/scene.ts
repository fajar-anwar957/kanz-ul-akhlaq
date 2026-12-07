import * as THREE from 'three'
import { createSoftSky, type SoftSky } from '../world/sky'
import {
  createPostFx,
  detectQualityLevel,
  fitCanvasCss,
  getQualityProfile,
  installBloomTargetHook,
  onViewportChange,
  readViewportBox,
  watchFpsAndAdapt,
  type PostFx,
  type QualityProfile,
} from '../look'

export interface GameScene {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  clock: THREE.Clock
  hemi: THREE.HemisphereLight
  sun: THREE.DirectionalLight
  softSky: SoftSky
  postFx: PostFx
  quality: QualityProfile
  setSky(color: string): void
  updateSkyFollow(camera: THREE.Camera): void
  resize(): void
  setQuality(level: 'low' | 'medium' | 'high' | 'auto'): void
}

export function createGameScene(canvas: HTMLCanvasElement): GameScene {
  let quality = getQualityProfile('auto')

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: quality.antialias,
    alpha: false,
    powerPreference: 'high-performance',
  })
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = quality.exposure
  renderer.shadowMap.enabled = false
  // Soft cartoon look — slightly brighter midtones
  renderer.setClearColor('#87CEEB', 1)

  fitCanvasCss(canvas)

  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#87CEEB')
  scene.fog = new THREE.Fog('#C9E4F5', 38, 120)

  const softSky = createSoftSky(quality.skyClouds)
  scene.add(softSky.root)

  // Warm sun + gentle sky fill — bright kids-game lighting baseline
  const hemi = new THREE.HemisphereLight('#FFF6E8', '#8BC34A', 1.05)
  scene.add(hemi)

  const sun = new THREE.DirectionalLight('#FFE4B5', 1.25)
  sun.position.set(24, 48, 14)
  sun.castShadow = false
  scene.add(sun)

  const clock = new THREE.Clock()
  const postFx = createPostFx()
  installBloomTargetHook(scene)
  postFx.install(renderer, scene)
  postFx.setQuality(quality)

  function applySize(): void {
    const box = readViewportBox(quality.pixelRatioCap)
    renderer.setPixelRatio(box.dpr)
    renderer.setSize(box.width, box.height, false)
    // Keep CSS at 100% so we never stretch a mismatched buffer
    fitCanvasCss(canvas)
    postFx.setSize(box.width, box.height, box.dpr)
  }

  function setQuality(level: 'low' | 'medium' | 'high' | 'auto'): void {
    quality = getQualityProfile(level)
    renderer.toneMappingExposure = quality.exposure
    softSky.setCloudsVisible?.(quality.skyClouds)
    postFx.setQuality(quality)
    applySize()
  }

  function setSky(color: string): void {
    scene.background = new THREE.Color(color)
    softSky.setHorizonColor('#FFE8C8')
  }

  function updateSkyFollow(camera: THREE.Camera): void {
    softSky.root.position.copy(camera.position)
  }

  function resize(): void {
    applySize()
  }

  applySize()
  onViewportChange(resize)

  // Auto quality: start from detect, drop if FPS tanks
  let currentLevel = detectQualityLevel()
  watchFpsAndAdapt(
    () => currentLevel,
    (next) => {
      currentLevel = next
      setQuality(next)
    },
  )

  // Bridge for UI settings without touching gameplay/main wiring
  ;(window as unknown as { __lookQuality?: { set: typeof setQuality; get: () => QualityProfile } }).__lookQuality =
    {
      set: (level) => {
        if (level !== 'auto') currentLevel = level
        else currentLevel = detectQualityLevel()
        setQuality(level)
      },
      get: () => quality,
    }

  return {
    renderer,
    scene,
    clock,
    hemi,
    sun,
    softSky,
    postFx,
    get quality() {
      return quality
    },
    setSky,
    updateSkyFollow,
    resize,
    setQuality,
  }
}

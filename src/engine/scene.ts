import * as THREE from 'three'
import { createSoftSky, type SoftSky } from '../world/sky'

export interface GameScene {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  clock: THREE.Clock
  hemi: THREE.HemisphereLight
  sun: THREE.DirectionalLight
  softSky: SoftSky
  setSky(color: string): void
  updateSkyFollow(camera: THREE.Camera): void
  resize(): void
}

export function createGameScene(canvas: HTMLCanvasElement): GameScene {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
  renderer.setSize(window.innerWidth, window.innerHeight)
  // Soft lighting only — no shadow maps (avoids blocky / stuck shadows)
  renderer.shadowMap.enabled = false
  renderer.outputColorSpace = THREE.SRGBColorSpace

  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#87CEEB')
  scene.fog = new THREE.Fog('#C9E4F5', 28, 90)

  const softSky = createSoftSky()
  scene.add(softSky.root)

  const hemi = new THREE.HemisphereLight('#FFF8E1', '#81C784', 0.85)
  scene.add(hemi)

  const sun = new THREE.DirectionalLight('#FFF8E1', 1.0)
  sun.position.set(20, 40, 10)
  sun.castShadow = false
  scene.add(sun)

  const clock = new THREE.Clock()

  function setSky(color: string): void {
    scene.background = new THREE.Color(color)
    softSky.setHorizonColor('#F5E6D3')
  }

  function updateSkyFollow(camera: THREE.Camera): void {
    softSky.root.position.copy(camera.position)
  }

  function resize(): void {
    renderer.setSize(window.innerWidth, window.innerHeight)
  }

  window.addEventListener('resize', resize)

  return { renderer, scene, clock, hemi, sun, softSky, setSky, updateSkyFollow, resize }
}

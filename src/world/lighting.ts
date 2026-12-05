import type { GameScene } from '../engine/scene'
import * as THREE from 'three'

export type LightingPreset = 'warm_day' | 'indoor_soft' | 'day' | 'warm_indoor' | string

const fillLights: THREE.Light[] = []

/**
 * Soft lighting only — no real-time shadow maps (avoids blocky / stuck shadows).
 * Hemisphere + gentle sun (+ optional fills indoors).
 */
export function applyLightingPreset(game: GameScene, preset: LightingPreset): void {
  clearFillLights(game.scene)

  game.renderer.shadowMap.enabled = false
  game.sun.castShadow = false

  switch (preset) {
    case 'warm_day': {
      game.setSky('#87CEEB')
      game.scene.fog = new THREE.Fog('#C9E4F5', 35, 110)
      game.hemi.color.set('#FFF3E0')
      game.hemi.groundColor.set('#A5D6A7')
      game.hemi.intensity = 0.85
      game.sun.color.set('#FFE0B2')
      game.sun.intensity = 0.95
      game.sun.position.set(28, 45, 18)
      break
    }
    case 'indoor_soft': {
      game.setSky('#2A2F55')
      game.scene.fog = new THREE.Fog('#2A2F55', 18, 40)
      game.hemi.color.set('#FFF8E1')
      game.hemi.groundColor.set('#FFE0B2')
      game.hemi.intensity = 1.1
      game.sun.color.set('#FFE0B2')
      game.sun.intensity = 0.55
      game.sun.position.set(4, 12, 6)

      const key = new THREE.DirectionalLight('#FFF3E0', 0.75)
      key.position.set(-6, 8, 4)
      key.castShadow = false
      game.scene.add(key)
      fillLights.push(key)

      const rim = new THREE.PointLight('#FFECB3', 1.4, 32, 2)
      rim.position.set(5.3, 4.5, 6)
      rim.castShadow = false
      game.scene.add(rim)
      fillLights.push(rim)

      const carpet = new THREE.PointLight('#FFF8E1', 1.0, 22, 2)
      carpet.position.set(5.3, 3.5, 6)
      carpet.castShadow = false
      game.scene.add(carpet)
      fillLights.push(carpet)

      const mihrab = new THREE.PointLight('#E1F5FE', 0.55, 18, 2)
      mihrab.position.set(5.3, 3.2, -2)
      mihrab.castShadow = false
      game.scene.add(mihrab)
      fillLights.push(mihrab)
      break
    }
    case 'warm_indoor': {
      game.setSky('#EFE6D8')
      game.scene.fog = new THREE.Fog('#EFE6D8', 14, 32)
      game.hemi.color.set('#FFF8E1')
      game.hemi.groundColor.set('#D7CCC8')
      game.hemi.intensity = 0.95
      game.sun.color.set('#FFE0B2')
      game.sun.intensity = 0.6
      game.sun.position.set(8, 14, 6)

      const fill = new THREE.PointLight('#FFF3E0', 1.1, 28, 2)
      fill.position.set(0, 3.2, 0)
      fill.castShadow = false
      game.scene.add(fill)
      fillLights.push(fill)
      break
    }
    case 'day':
    default: {
      game.setSky('#87CEEB')
      game.scene.fog = new THREE.Fog('#C9E4F5', 28, 90)
      game.hemi.color.set('#FFF8E1')
      game.hemi.groundColor.set('#81C784')
      game.hemi.intensity = 0.85
      game.sun.color.set('#FFF8E1')
      game.sun.intensity = 1.0
      game.sun.position.set(20, 40, 10)
      break
    }
  }
}

function clearFillLights(scene: THREE.Scene): void {
  for (const light of fillLights) {
    scene.remove(light)
  }
  fillLights.length = 0
}

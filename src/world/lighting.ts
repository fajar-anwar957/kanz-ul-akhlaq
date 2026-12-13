import type { GameScene } from '../engine/scene'
import * as THREE from 'three'
import { enhanceBloomTargets } from '../look/bloomTargets'

export type LightingPreset = 'warm_day' | 'indoor_soft' | 'day' | 'warm_indoor' | string

const fillLights: THREE.Light[] = []

/**
 * Bright, warm cartoon lighting — soft hemisphere + gentle sun.
 * No real-time shadow maps (avoids blocky / stuck shadows, keeps 60 fps).
 * Indoors: cosy warm fills. Outdoors: sunny playground feel.
 */
export function applyLightingPreset(game: GameScene, preset: LightingPreset): void {
  clearFillLights(game.scene)

  game.renderer.shadowMap.enabled = false
  game.sun.castShadow = false

  const exposure = game.quality?.exposure ?? 1.12
  game.renderer.toneMapping = THREE.ACESFilmicToneMapping
  game.renderer.toneMappingExposure = exposure

  switch (preset) {
    case 'warm_day': {
      game.setSky('#7EC8FF')
      game.scene.fog = new THREE.Fog('#D4EEFC', 120, 280)
      game.hemi.color.set('#FFF8EC')
      game.hemi.groundColor.set('#7CB342')
      game.hemi.intensity = 1.45
      game.sun.color.set('#FFE0A3')
      game.sun.intensity = 1.85
      game.sun.position.set(30, 50, 18)

      // Soft bounce fill — cheap “AO-ish” contrast without SSAO
      const bounce = new THREE.DirectionalLight('#A8E6CF', 0.28)
      bounce.position.set(-18, 12, -10)
      bounce.castShadow = false
      game.scene.add(bounce)
      fillLights.push(bounce)
      break
    }
    case 'indoor_soft': {
      game.setSky('#3D3558')
      game.scene.fog = new THREE.Fog('#3D3558', 20, 44)
      game.hemi.color.set('#FFF3E0')
      game.hemi.groundColor.set('#FFCC80')
      game.hemi.intensity = 1.25
      game.sun.color.set('#FFD9A0')
      game.sun.intensity = 0.7
      game.sun.position.set(4, 12, 6)
      game.renderer.toneMappingExposure = Math.min(exposure + 0.08, 1.28)

      const key = new THREE.DirectionalLight('#FFF6E8', 0.9)
      key.position.set(-6, 8, 4)
      key.castShadow = false
      game.scene.add(key)
      fillLights.push(key)

      const rim = new THREE.PointLight('#FFE082', 1.65, 34, 2)
      rim.position.set(5.3, 4.5, 6)
      rim.castShadow = false
      game.scene.add(rim)
      fillLights.push(rim)

      const carpet = new THREE.PointLight('#FFF8E1', 1.15, 24, 2)
      carpet.position.set(5.3, 3.5, 6)
      carpet.castShadow = false
      game.scene.add(carpet)
      fillLights.push(carpet)

      const mihrab = new THREE.PointLight('#B3E5FC', 0.6, 18, 2)
      mihrab.position.set(5.3, 3.2, -2)
      mihrab.castShadow = false
      game.scene.add(mihrab)
      fillLights.push(mihrab)
      break
    }
    case 'warm_indoor': {
      game.setSky('#F3E6D4')
      game.scene.fog = new THREE.Fog('#F3E6D4', 16, 36)
      game.hemi.color.set('#FFF8E7')
      game.hemi.groundColor.set('#E0C3A8')
      game.hemi.intensity = 1.15
      game.sun.color.set('#FFCC80')
      game.sun.intensity = 0.78
      game.sun.position.set(8, 14, 6)
      game.renderer.toneMappingExposure = Math.min(exposure + 0.06, 1.25)

      const fill = new THREE.PointLight('#FFE8C8', 1.35, 30, 2)
      fill.position.set(0, 3.2, 0)
      fill.castShadow = false
      game.scene.add(fill)
      fillLights.push(fill)

      const lamp = new THREE.PointLight('#FFD54F', 0.85, 16, 2)
      lamp.position.set(2.2, 2.6, -1.2)
      lamp.castShadow = false
      game.scene.add(lamp)
      fillLights.push(lamp)
      break
    }
    case 'day':
    default: {
      game.setSky('#7EC8FF')
      game.scene.fog = new THREE.Fog('#D4EEFC', 120, 280)
      game.hemi.color.set('#FFF8EC')
      game.hemi.groundColor.set('#7CB342')
      game.hemi.intensity = 1.4
      game.sun.color.set('#FFE0A3')
      game.sun.intensity = 1.75
      game.sun.position.set(22, 44, 12)

      const bounce = new THREE.HemisphereLight('#E1F5FE', '#C8E6C9', 0.22)
      game.scene.add(bounce)
      fillLights.push(bounce)
      break
    }
  }

  // High quality: tiny extra warm fill for cosier contact without real AO cost
  if (game.quality?.softAo) {
    const aoFill = new THREE.AmbientLight('#FFECB3', 0.12)
    game.scene.add(aoFill)
    fillLights.push(aoFill)
  }

  enhanceBloomTargets(game.scene)
}

function clearFillLights(scene: THREE.Scene): void {
  for (const light of fillLights) {
    scene.remove(light)
  }
  fillLights.length = 0
}

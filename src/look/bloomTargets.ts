import * as THREE from 'three'

/** Make star / goal markers emissive so gentle bloom can catch them. */
export function enhanceBloomTargets(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const name = obj.name || ''
    const isMarker =
      name === 'recipe-glow-marker' ||
      name === 'goal-star' ||
      name.includes('glow') ||
      name.includes('sparkle') ||
      name.includes('star')
    if (!isMarker) return
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const m of mats) {
      if (!m || !('emissive' in m)) continue
      const mat = m as THREE.MeshStandardMaterial
      if (!mat.emissive.getHex()) mat.emissive.set('#FFE082')
      mat.emissiveIntensity = Math.max(mat.emissiveIntensity ?? 1, 1.8)
      mat.needsUpdate = true
    }
  })
}

/** Patch scene.add so late-spawned markers also get bloom-friendly materials. */
export function installBloomTargetHook(scene: THREE.Scene): void {
  const original = scene.add.bind(scene)
  scene.add = (...objects: THREE.Object3D[]) => {
    for (const o of objects) enhanceBloomTargets(o)
    return original(...objects)
  }
}

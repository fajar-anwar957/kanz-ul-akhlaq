import * as THREE from 'three'

const INSTANCE_NAME =
  /tree|palm|pine|oak|bush|shrub|lamp|light_pole|spotlight|chair|bench|car_|traffic_light/i

const SMALL_SHADOW_RADIUS = 0.9

/**
 * Runtime draw-call reductions that do not change what is visible:
 * - frustum culling on
 * - small props do not cast shadows
 * - repeated named props → InstancedMesh
 * - remaining static meshes that share one material → merged geometry
 */
export function optimizeWorldRoot(root: THREE.Object3D): void {
  root.updateMatrixWorld(true)

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return
    obj.frustumCulled = true
    if (!obj.geometry.boundingSphere) obj.geometry.computeBoundingSphere()
    const r =
      (obj.geometry.boundingSphere?.radius ?? 1) *
      Math.max(obj.scale.x, obj.scale.y, obj.scale.z)
    obj.castShadow = r >= SMALL_SHADOW_RADIUS
    obj.receiveShadow = true
  })

  // Instancing only — full material merges can create huge non-culled blobs
  // that hurt FPS more than they help. gltf-transform --join already merged
  // same-material meshes at compress time.
  instanceRepeatedProps(root)
}

function instanceRepeatedProps(root: THREE.Object3D): void {
  type Entry = { mesh: THREE.Mesh; matrix: THREE.Matrix4 }
  const groups = new Map<string, Entry[]>()

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return
    if (obj instanceof THREE.InstancedMesh) return
    const base = (obj.name || '').replace(/\.\d+$/, '').replace(/_\d+$/, '')
    if (!INSTANCE_NAME.test(base)) return
    const mat = Array.isArray(obj.material) ? null : obj.material
    if (!mat) return
    const key = `${base}::${obj.geometry.uuid}::${mat.uuid}`
    const list = groups.get(key) ?? []
    list.push({ mesh: obj, matrix: obj.matrixWorld.clone() })
    groups.set(key, list)
  })

  const inverseRoot = new THREE.Matrix4().copy(root.matrixWorld).invert()

  for (const [, list] of groups) {
    if (list.length < 3) continue
    const proto = list[0].mesh
    const geo = proto.geometry
    const mat = proto.material as THREE.Material
    const instanced = new THREE.InstancedMesh(geo, mat, list.length)
    instanced.name = `${proto.name}_instanced`
    instanced.castShadow = proto.castShadow
    instanced.receiveShadow = proto.receiveShadow
    instanced.frustumCulled = true

    const local = new THREE.Matrix4()
    for (let i = 0; i < list.length; i++) {
      local.multiplyMatrices(inverseRoot, list[i].matrix)
      instanced.setMatrixAt(i, local)
      list[i].mesh.parent?.remove(list[i].mesh)
    }
    instanced.instanceMatrix.needsUpdate = true
    root.add(instanced)
  }
}

/** Full GPU resource teardown including textures. */
export function disposeObjectDeep(root: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>()
  const mats = new Set<THREE.Material>()
  const texs = new Set<THREE.Texture>()

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (obj.geometry) geos.add(obj.geometry)
      const m = obj.material
      if (Array.isArray(m)) m.forEach((x) => mats.add(x))
      else if (m) mats.add(m)
    }
  })

  for (const m of mats) {
    const std = m as THREE.MeshStandardMaterial
    for (const key of [
      'map',
      'normalMap',
      'roughnessMap',
      'metalnessMap',
      'aoMap',
      'emissiveMap',
      'bumpMap',
      'displacementMap',
      'alphaMap',
      'envMap',
      'lightMap',
    ] as const) {
      const t = std[key] as THREE.Texture | null | undefined
      if (t) texs.add(t)
    }
    m.dispose()
  }
  for (const t of texs) t.dispose()
  for (const g of geos) g.dispose()
}

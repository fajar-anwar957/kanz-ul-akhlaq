import * as THREE from 'three'

export interface SoftSky {
  root: THREE.Group
  setHorizonColor(hex: string): void
  dispose(): void
}

/**
 * Soft gradient sky dome + a few soft clouds. Replaces flat blue background.
 */
export function createSoftSky(): SoftSky {
  const root = new THREE.Group()
  root.name = 'soft-sky'
  root.renderOrder = -10

  const skyGeo = new THREE.SphereGeometry(180, 32, 16)
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color('#7EC8F0') },
      horizonColor: { value: new THREE.Color('#F5E6D3') },
      bottomColor: { value: new THREE.Color('#E8D5B7') },
      offset: { value: 0.12 },
      exponent: { value: 0.65 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorldPos = world.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 bottomColor;
      uniform float offset;
      uniform float exponent;
      varying vec3 vWorldPos;
      void main() {
        float h = normalize(vWorldPos).y;
        float t = max(pow(max(h + offset, 0.0), exponent), 0.0);
        vec3 col = mix(horizonColor, topColor, clamp(t, 0.0, 1.0));
        if (h < 0.0) {
          col = mix(horizonColor, bottomColor, clamp(-h * 1.4, 0.0, 1.0));
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  })
  const sky = new THREE.Mesh(skyGeo, skyMat)
  sky.frustumCulled = false
  root.add(sky)

  const cloudMat = new THREE.MeshBasicMaterial({
    color: '#FFF8F0',
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  })
  const cloudGeo = new THREE.SphereGeometry(1, 10, 8)
  const cloudSpots: Array<[number, number, number, number]> = [
    [40, 28, -60, 12],
    [-55, 32, -40, 10],
    [20, 36, 70, 14],
    [-70, 30, 30, 9],
    [65, 34, 20, 11],
  ]
  for (const [x, y, z, s] of cloudSpots) {
    const c = new THREE.Mesh(cloudGeo, cloudMat)
    c.position.set(x, y, z)
    c.scale.set(s * 1.6, s * 0.55, s)
    c.frustumCulled = false
    root.add(c)
  }

  function setHorizonColor(hex: string): void {
    ;(skyMat.uniforms.horizonColor.value as THREE.Color).set(hex)
  }

  function dispose(): void {
    skyGeo.dispose()
    skyMat.dispose()
    cloudGeo.dispose()
    cloudMat.dispose()
    root.clear()
  }

  return { root, setHorizonColor, dispose }
}

/**
 * Large flat ground under the world so edges never show empty blue.
 * Placed slightly below the real floor; matching ground colour.
 */
export function createHorizonGround(color: string, y = -0.05): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 1,
    metalness: 0,
  })
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(160, 64), mat)
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = y
  mesh.receiveShadow = false
  mesh.castShadow = false
  mesh.name = 'horizon-ground'
  mesh.frustumCulled = false
  return mesh
}

/** Sample a representative ground colour from a loaded place root. */
export function sampleGroundColor(root: THREE.Object3D, fallback = '#A5D6A7'): string {
  let bestHex: string | null = null
  let bestArea = 0
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return
    const box = new THREE.Box3().setFromObject(obj)
    const size = box.getSize(new THREE.Vector3())
    if (size.y > 0.8) return
    const area = size.x * size.z
    if (area < 4 || area < bestArea) return
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
    const m = mats[0] as THREE.MeshStandardMaterial | undefined
    if (m && 'color' in m && m.color) {
      bestHex = `#${m.color.getHexString()}`
      bestArea = area
    }
  })
  return bestHex ?? fallback
}

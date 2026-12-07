import * as THREE from 'three'

export interface SoftSky {
  root: THREE.Group
  setHorizonColor(hex: string): void
  setCloudsVisible?(visible: boolean): void
  dispose(): void
}

/**
 * Soft gradient sky dome + fluffy cartoon clouds.
 * Bright, warm, friendly — kids mobile-game sky.
 */
export function createSoftSky(showClouds = true): SoftSky {
  const root = new THREE.Group()
  root.name = 'soft-sky'
  root.renderOrder = -10

  const skyGeo = new THREE.SphereGeometry(180, 32, 16)
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color('#5BB8F0') },
      horizonColor: { value: new THREE.Color('#FFE8C8') },
      bottomColor: { value: new THREE.Color('#F0D9A8') },
      offset: { value: 0.14 },
      exponent: { value: 0.55 },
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
        // Soft sun glow near horizon
        float sunGlow = exp(-pow(h - 0.08, 2.0) * 18.0) * 0.18;
        col += vec3(1.0, 0.92, 0.7) * sunGlow;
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

  const cloudGroup = new THREE.Group()
  cloudGroup.name = 'soft-clouds'
  cloudGroup.visible = showClouds
  root.add(cloudGroup)

  const cloudMat = new THREE.MeshBasicMaterial({
    color: '#FFFCF5',
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  })
  const cloudGeo = new THREE.SphereGeometry(1, 10, 8)
  const cloudSpots: Array<[number, number, number, number]> = [
    [40, 28, -60, 12],
    [-55, 32, -40, 10],
    [20, 36, 70, 14],
    [-70, 30, 30, 9],
    [65, 34, 20, 11],
    [-25, 40, -80, 8],
    [80, 26, -25, 7],
  ]
  for (const [x, y, z, s] of cloudSpots) {
    const puff = new THREE.Group()
    // Cluster of spheres = fluffier cartoon cloud
    for (let i = 0; i < 3; i++) {
      const c = new THREE.Mesh(cloudGeo, cloudMat)
      c.position.set((i - 1) * 0.55, (i % 2) * 0.2, (i - 1) * 0.15)
      c.scale.set(1.1 - i * 0.1, 0.7, 1)
      puff.add(c)
    }
    puff.position.set(x, y, z)
    puff.scale.set(s * 1.5, s * 0.5, s)
    puff.frustumCulled = false
    cloudGroup.add(puff)
  }

  // Slow drift
  let t = 0
  const drift = () => {
    t += 0.0025
    cloudGroup.rotation.y = t * 0.08
    requestAnimationFrame(drift)
  }
  if (showClouds) requestAnimationFrame(drift)

  function setHorizonColor(hex: string): void {
    ;(skyMat.uniforms.horizonColor.value as THREE.Color).set(hex)
  }

  function setCloudsVisible(visible: boolean): void {
    cloudGroup.visible = visible
  }

  function dispose(): void {
    skyGeo.dispose()
    skyMat.dispose()
    cloudGeo.dispose()
    cloudMat.dispose()
    root.clear()
  }

  return { root, setHorizonColor, setCloudsVisible, dispose }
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

import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import type { QualityProfile } from './quality'

/** Gentle colour lift — richer, warmer cartoon look (kept mild to avoid washout). */
const ColourLiftShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    saturation: { value: 1.14 },
    warmth: { value: 0.035 },
    contrast: { value: 1.06 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float saturation;
    uniform float warmth;
    uniform float contrast;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 mid = (c.rgb - 0.5) * contrast + 0.5;
      float g = dot(mid, vec3(0.2126, 0.7152, 0.0722));
      vec3 sat = mix(vec3(g), mid, saturation);
      sat.r += warmth;
      sat.b -= warmth * 0.4;
      gl_FragColor = vec4(clamp(sat, 0.0, 1.0), c.a);
    }
  `,
}

export interface PostFx {
  enabled: boolean
  setSize(w: number, h: number, pixelRatio: number): void
  setQuality(profile: QualityProfile): void
  /** City-map overview: no bloom / colour wash (gameplay look unchanged). */
  setMapLook(active: boolean): void
  /** Hook renderer.render so bloom/colour run without changing callers. */
  install(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void
  dispose(): void
}

export function createPostFx(): PostFx {
  let composer: EffectComposer | null = null
  let bloom: UnrealBloomPass | null = null
  let colour: ShaderPass | null = null
  let renderPass: RenderPass | null = null
  let active = false
  let mapLook = false
  let profile: QualityProfile | null = null
  let boundRenderer: THREE.WebGLRenderer | null = null
  let originalRender: THREE.WebGLRenderer['render'] | null = null
  let savedExposure: number | null = null
  /** Prevent RenderPass → renderer.render → composer → RenderPass recursion. */
  let composing = false

  function ensure(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
    if (composer) return
    const size = new THREE.Vector2()
    renderer.getSize(size)
    composer = new EffectComposer(renderer)
    renderPass = new RenderPass(scene, new THREE.PerspectiveCamera())
    bloom = new UnrealBloomPass(size.clone(), 0.18, 0.35, 0.88)
    colour = new ShaderPass(ColourLiftShader)
    colour.renderToScreen = true
    composer.addPass(renderPass)
    composer.addPass(bloom)
    composer.addPass(colour)
  }

  function applyProfile(): void {
    if (!profile || !bloom || !colour || !composer) return
    if (mapLook) {
      bloom.strength = 0
      bloom.enabled = false
      colour.uniforms.saturation.value = 1.0
      colour.uniforms.warmth.value = 0
      colour.uniforms.contrast.value = 1.0
      active = false
      return
    }
    bloom.strength = profile.bloom ? profile.bloomStrength : 0
    bloom.threshold = profile.bloomThreshold
    bloom.radius = profile.bloomRadius
    bloom.enabled = profile.bloom
    colour.uniforms.saturation.value = profile.saturationBoost
    colour.uniforms.warmth.value = profile.level === 'low' ? 0.02 : 0.035
    colour.uniforms.contrast.value = profile.level === 'low' ? 1.03 : 1.07
    // Composer on medium/high when bloom allowed; low stays plain ACES for fps
    active = profile.bloom && profile.level !== 'low'
  }

  function setMapLook(next: boolean): void {
    mapLook = next
    applyProfile()
    if (boundRenderer) {
      if (next) {
        if (savedExposure === null) savedExposure = boundRenderer.toneMappingExposure
        boundRenderer.toneMapping = THREE.ACESFilmicToneMapping
        boundRenderer.toneMappingExposure = 1.05
      } else if (savedExposure !== null) {
        boundRenderer.toneMappingExposure = savedExposure
        savedExposure = null
      }
    }
  }

  function setSize(w: number, h: number, pixelRatio: number): void {
    if (!composer || !bloom) return
    composer.setPixelRatio(pixelRatio)
    composer.setSize(w, h)
    bloom.resolution.set(w * pixelRatio, h * pixelRatio)
  }

  function setQuality(next: QualityProfile): void {
    profile = next
    applyProfile()
  }

  function install(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
    boundRenderer = renderer
    ensure(renderer, scene)
    applyProfile()

    if (originalRender) return
    originalRender = renderer.render.bind(renderer)

    renderer.render = (sc: THREE.Scene, camera: THREE.Camera) => {
      if (composing || !active || mapLook || !composer || !renderPass || !profile) {
        renderer.toneMapping = THREE.ACESFilmicToneMapping
        return originalRender!(sc, camera)
      }
      renderPass.camera = camera as THREE.PerspectiveCamera
      renderPass.scene = sc
      // Tone map in the base pass via renderer, then light bloom/colour on top.
      // Keep ACES on so the RenderPass capture is already filmic.
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      composing = true
      try {
        composer.render()
      } finally {
        composing = false
      }
    }
  }

  function dispose(): void {
    if (boundRenderer && originalRender) {
      boundRenderer.render = originalRender
    }
    composer?.dispose()
    composer = null
    bloom = null
    colour = null
    renderPass = null
    originalRender = null
    boundRenderer = null
  }

  return {
    get enabled() {
      return active
    },
    set enabled(v: boolean) {
      active = v
    },
    setSize,
    setQuality,
    setMapLook,
    install,
    dispose,
  }
}

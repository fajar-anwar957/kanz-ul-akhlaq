import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

let shared: GLTFLoader | null = null
let ktx2: KTX2Loader | null = null
let meshoptReady: Promise<void> | null = null

async function ensureMeshopt(): Promise<void> {
  if (!meshoptReady) {
    const ready = (MeshoptDecoder as { ready?: Promise<void> }).ready
    meshoptReady = ready ? ready.then(() => undefined) : Promise.resolve()
  }
  await meshoptReady
}

/**
 * Shared GLTFLoader with Meshopt + KTX2/WebP decoders.
 * Call configureGltfLoader(renderer) once after the renderer exists.
 */
export function configureGltfLoader(renderer: THREE.WebGLRenderer): GLTFLoader {
  if (!shared) {
    shared = new GLTFLoader()
    shared.setMeshoptDecoder(MeshoptDecoder)
  }
  if (!ktx2) {
    ktx2 = new KTX2Loader()
    // Basis transcoder ships with three.js examples
    ktx2.setTranscoderPath('https://cdn.jsdelivr.net/npm/three@0.172.0/examples/jsm/libs/basis/')
    ktx2.detectSupport(renderer)
    shared.setKTX2Loader(ktx2)
  }
  void ensureMeshopt()
  return shared
}

export function getGltfLoader(): GLTFLoader {
  if (!shared) {
    shared = new GLTFLoader()
    shared.setMeshoptDecoder(MeshoptDecoder)
  }
  return shared
}

export async function loadGltf(
  url: string,
): Promise<Awaited<ReturnType<InstanceType<typeof GLTFLoader>['loadAsync']>>> {
  await ensureMeshopt()
  return getGltfLoader().loadAsync(url)
}

import { useState, useEffect } from 'react'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

type Slot = {
  status: 'pending' | 'ok' | 'err'
  gltf?: GLTF
  error?: Error
  promise: Promise<GLTF>
}

const pending = new Map<string, Promise<GLTF>>()
const ready = new Map<string, GLTF>()
const slots = new Map<string, Slot>()

let loader: GLTFLoader | null = null
let meshoptReady: Promise<void> | null = null

function ensureMeshopt(): Promise<void> {
  if (!meshoptReady) {
    const readyDecoder = (MeshoptDecoder as { ready?: Promise<void> }).ready
    meshoptReady = readyDecoder ? readyDecoder.then(() => undefined) : Promise.resolve()
  }
  return meshoptReady
}

function getLoader(): GLTFLoader {
  if (!loader) {
    loader = new GLTFLoader()
    loader.setMeshoptDecoder(MeshoptDecoder)
  }
  return loader
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}

export function modelUrl(fileName: string): string {
  return `/models/opt/${fileName}`
}

/** Preferred optimized path, then original `/models/...` */
export function resolveModelUrls(url: string): string[] {
  if (url.includes('/models/opt/')) {
    return [url, url.replace('/models/opt/', '/models/')]
  }
  const name = url.replace(/^\/models\//, '')
  return [modelUrl(name), url]
}

async function fetchGlb(url: string): Promise<GLTF> {
  await ensureMeshopt()
  return getLoader().loadAsync(url)
}

/** Load a GLB once. Later callers share the same Promise and the parsed GLTF. */
export function loadGlb(url: string): Promise<GLTF> {
  const hit = pending.get(url)
  if (hit) return hit
  const task = (async () => {
    const candidates = resolveModelUrls(url)
    let lastError: Error | undefined
    for (const candidate of candidates) {
      try {
        const gltf = await fetchGlb(candidate)
        ready.set(url, gltf)
        if (candidate !== url) ready.set(candidate, gltf)
        return gltf
      } catch (error: unknown) {
        lastError = asError(error)
      }
    }
    throw lastError ?? new Error(`Could not load ${url}`)
  })().catch((error: unknown) => {
    pending.delete(url)
    ready.delete(url)
    throw asError(error)
  })
  pending.set(url, task)
  return task
}

export function peekGlb(url: string): GLTF | undefined {
  return ready.get(url)
}

/** Drop a cached model so the next load hits the network again. */
export function forgetGlb(url: string): void {
  pending.delete(url)
  ready.delete(url)
  slots.delete(url)
}

export function preloadGlbs(urls: string[]): Promise<PromiseSettledResult<GLTF>[]> {
  return Promise.allSettled(urls.map((url) => loadGlb(url)))
}

/** Load URLs one after another and report each finish. Failures are counted, not thrown. */
export async function loadProgressive(
  urls: string[],
  onProgress?: (done: number, total: number, url: string, error?: Error) => void,
): Promise<void> {
  let done = 0
  for (const url of urls) {
    let error: Error | undefined
    try {
      await loadGlb(url)
    } catch (caught) {
      error = asError(caught)
    }
    done += 1
    onProgress?.(done, urls.length, url, error)
  }
}

/**
 * Suspense-friendly read. Throws the in-flight Promise, or the Error once loading fails.
 * Prefer this inside <Suspense> so two views cannot start two loaders.
 */
export function useCachedGltf(url: string): GLTF {
  const cached = ready.get(url)
  if (cached) return cached

  const existing = slots.get(url)
  if (existing?.status === 'ok' && existing.gltf) return existing.gltf
  if (existing?.status === 'err' && existing.error) throw existing.error
  if (existing?.status === 'pending') throw existing.promise

  const promise = loadGlb(url).then(
    (gltf) => {
      slots.set(url, { status: 'ok', gltf, promise })
      return gltf
    },
    (error: unknown) => {
      const err = asError(error)
      slots.set(url, { status: 'err', error: err, promise: Promise.reject(err) })
      throw err
    },
  )
  slots.set(url, { status: 'pending', promise })
  throw promise
}

/** Non-suspense helper for screens that already manage their own loading UI. */
export function useGlbResource(url: string): { gltf: GLTF | null; error: Error | null } {
  const [gltf, setGltf] = useState<GLTF | null>(() => ready.get(url) ?? null)
  const [error, setError] = useState<Error | null>(null)

  useEffect(() => {
    const cached = ready.get(url)
    if (cached) {
      setGltf(cached)
      setError(null)
      return
    }
    let cancel = false
    setGltf(null)
    setError(null)
    loadGlb(url).then(
      (next) => {
        if (!cancel) setGltf(next)
      },
      (caught: unknown) => {
        if (!cancel) setError(asError(caught))
      },
    )
    return () => {
      cancel = true
    }
  }, [url])

  return { gltf, error }
}

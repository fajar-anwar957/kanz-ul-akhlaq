import type { FeatureContext } from './types'

async function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      p,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export async function goPlace(
  ctx: FeatureContext,
  placeId: string,
  x: number,
  z: number,
  y = 0.1,
): Promise<void> {
  ctx.hero.setPlaceId(placeId)
  await withTimeout(
    ctx.enterPlace(placeId).then(() => true),
    8000,
    false,
  )
  ctx.hero.setPlaceId(placeId)
  try {
    ctx.hero.ensurePlaceProps(placeId.replace(/_interior$/, ''))
  } catch {
    /* scene may not be ready */
  }
  ctx.step(3)
  ctx.setPlayerNear(x, y, z)
  ctx.step(3)
  ctx.hero.setPlaceId(placeId)
}

export function waitFrames(ctx: FeatureContext, n = 8): void {
  ctx.step(n)
}

/** Fast path for tests: set place + position without waiting on heavy loads. */
export function softPlace(ctx: FeatureContext, placeId: string, x: number, z: number): void {
  ctx.hero.setPlaceId(placeId)
  ctx.setPlayerNear(x, 0.1, z)
  ctx.step(2)
}

export type StoryFeatureHandler = (ctx: {
  featureId: string
  step: Record<string, unknown>
}) => Promise<void> | void

const features = new Map<string, StoryFeatureHandler>()

export function registerStoryFeature(id: string, handler: StoryFeatureHandler): void {
  features.set(id, handler)
}

export function unregisterStoryFeature(id: string): void {
  features.delete(id)
}

export async function runStoryFeature(
  id: string,
  step: Record<string, unknown>,
): Promise<boolean> {
  const key = String(id || '').trim()
  const handler = features.get(key)
  if (!handler) {
    console.warn(`[story] activity feature "${key}" not registered — skipping`)
    return false
  }
  await handler({ featureId: key, step })
  return true
}

export function listStoryFeatures(): string[] {
  return [...features.keys()]
}

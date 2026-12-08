import type { ZoneDef } from '../types/data'

export interface DoorOffer {
  zoneId: string
  areaId: string
  entrySpot?: string
  /** Short place name for the prompt. */
  placeName: string
  prompt: string
  center: { x: number; y: number; z: number }
}

/** Build "Go to <place>? (E)" from a door / link zone. */
export function doorOfferFromZone(zone: ZoneDef): DoorOffer | null {
  if (zone.action.type !== 'load_area') return null
  const placeName = placeNameFromZone(zone)
  return {
    zoneId: zone.id,
    areaId: zone.action.areaId,
    entrySpot: zone.action.entrySpot,
    placeName,
    prompt: `Go to ${placeName}? (E)`,
    center: { ...zone.center },
  }
}

function placeNameFromZone(zone: ZoneDef): string {
  const label = (zone.label || '').trim()
  if (label) {
    const cleaned = label
      .replace(/^(enter|exit|to)\s+/i, '')
      .replace(/\s*door$/i, '')
      .trim()
    if (cleaned) return cleaned
  }
  if (zone.action.type === 'load_area') {
    const id = zone.action.areaId.replace(/_interior$/, '')
    return id.replace(/_/g, ' ')
  }
  return 'place'
}

/** Facing into the destination from a door zone (away from the doorway). */
export function facingAwayFromDoor(
  zone: ZoneDef,
  heroPos: { x: number; z: number },
): { x: number; z: number } {
  // Prefer axis of the thinner door size as the passage direction
  const alongX = zone.size.x <= zone.size.z
  let fx = alongX ? Math.sign(heroPos.x - zone.center.x) || 1 : 0
  let fz = alongX ? 0 : Math.sign(heroPos.z - zone.center.z) || -1
  // Entering: face the opposite of approach (into the new place). Stored on travel
  // from the *source* zone; destination uses spawnFacing instead.
  const len = Math.hypot(fx, fz) || 1
  return { x: fx / len, z: fz / len }
}

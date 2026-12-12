import type { MapPlaceId } from '../../data/mapPlaces'

export type Anchor = {
  x: number
  z: number
  rotY: number
  markerY: number
}

/**
 * Dollhouse positions. Front of each building is local +Z, toward the camera.
 * Spread into a near-square village so one elevated view can hold every lot.
 */
export const ANCHORS: Record<MapPlaceId, Anchor> = {
  mosque: { x: -8.4, z: -8.2, rotY: 0.12, markerY: 3.15 },
  home: { x: 0.05, z: -8.5, rotY: 0.02, markerY: 2.15 },
  school: { x: 8.5, z: -8.0, rotY: -0.16, markerY: 2.65 },
  park: { x: -9.0, z: 0.15, rotY: 0.5, markerY: 2.05 },
  kitchen: { x: 8.6, z: 0.2, rotY: -0.38, markerY: 1.95 },
  city: { x: -7.2, z: 7.4, rotY: 0.4, markerY: 3.35 },
  yard: { x: 7.4, z: 7.2, rotY: -0.28, markerY: 1.85 },
  // Far west lot (left of cast / south of Park) — never sits on the character circle.
  stories: { x: -9.4, z: 5.5, rotY: 0.35, markerY: 1.85 },
}

/** World box the hub camera must keep on screen, including roofs. */
export const HUB_FRAME = {
  minX: -12.8,
  maxX: 12.6,
  minZ: -11.4,
  maxZ: 10.8,
  roof: 6.6,
}

/** Family photo: kids in front, taller adults behind so both rows of faces stay in frame. */
export const HUB_CAST_FRAME = {
  minX: -1.75,
  maxX: 1.75,
  minZ: -1.2,
  maxZ: 0.95,
  headY: 1.78,
}

export const PLACE_ORDER: MapPlaceId[] = ['mosque', 'home', 'school', 'park', 'kitchen', 'city', 'yard', 'stories']

function ellipse(rx: number, rz: number, cx: number, cz: number, count: number): [number, number, number][] {
  const points: [number, number, number][] = []
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2
    points.push([cx + Math.cos(angle) * rx, 0, cz + Math.sin(angle) * rz])
  }
  return points
}

/** Loop road around the central green, inside the ring of lots. */
export const ROAD_ELLIPSE = { rx: 4.35, rz: 3.15, cx: 0, cz: 0.15 }

export const ROAD: [number, number, number][] = ellipse(
  ROAD_ELLIPSE.rx,
  ROAD_ELLIPSE.rz,
  ROAD_ELLIPSE.cx,
  ROAD_ELLIPSE.cz,
  16,
)

export const EXPLORE_CAM: Record<MapPlaceId, { pos: [number, number, number]; target: [number, number, number]; fov: number }> = {
  mosque: { pos: [6.4, 6.8, 12.4], target: [0.2, 0.6, 2.4], fov: 36 },
  home: { pos: [5.2, 5.4, 9.6], target: [0, 0.45, 1.8], fov: 36 },
  school: { pos: [6.6, 6.2, 11.2], target: [0.4, 0.5, 2.2], fov: 36 },
  park: { pos: [5.8, 5.6, 10.2], target: [0, 0.25, 1.8], fov: 38 },
  kitchen: { pos: [0.3, 4.6, 8.4], target: [0, 0.4, 1.1], fov: 38 },
  city: { pos: [6.8, 6.4, 11.4], target: [0, 0.45, 2.1], fov: 38 },
  yard: { pos: [5.6, 5.2, 9.4], target: [0, 0.25, 1.6], fov: 38 },
  stories: { pos: [-4.2, 5.4, 10.8], target: [-9.0, 0.45, 5.2], fov: 40 },
}

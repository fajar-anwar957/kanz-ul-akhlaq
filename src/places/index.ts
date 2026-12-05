import type * as THREE from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import { buildOutdoor } from './outdoor'
import { buildKitchen } from './kitchen'
import { buildSchool } from './school'
import { buildMosque } from './mosque'
import { buildBedroom } from './bedroom'

const BUILDERS: Record<string, (physics: RAPIER.World) => THREE.Group> = {
  outdoor: buildOutdoor,
  kitchen: buildKitchen,
  school: buildSchool,
  mosque: buildMosque,
  bedroom: buildBedroom,
}

export function buildPlaceModule(moduleId: string, physics: RAPIER.World): THREE.Group | null {
  const fn = BUILDERS[moduleId]
  return fn ? fn(physics) : null
}

export { buildOutdoor, buildKitchen, buildSchool, buildMosque, buildBedroom }

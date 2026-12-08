import * as THREE from 'three'
import type { CameraView, ZoneDef } from '../types/data'

export interface ZoneHit {
  zone: ZoneDef
  justEntered: boolean
}

export class ZoneSystem {
  private zones: ZoneDef[] = []
  private views = new Map<string, CameraView>()
  private inside = new Set<string>()
  private helpers = new THREE.Group()

  setData(zones: ZoneDef[], cameraViews: CameraView[], showHelpers = false): void {
    this.zones = zones
    this.views.clear()
    for (const v of cameraViews) this.views.set(v.id, v)
    this.clearHelpers()
    if (showHelpers) this.buildHelpers()
  }

  getHelpers(): THREE.Group {
    return this.helpers
  }

  getView(id: string): CameraView | undefined {
    return this.views.get(id)
  }

  zonesForArea(areaId: string): ZoneDef[] {
    return this.zones.filter((z) => z.areaId === areaId)
  }

  update(position: THREE.Vector3, areaId: string): ZoneHit[] {
    const hits: ZoneHit[] = []
    const relevant = this.zonesForArea(areaId)
    const currentlyInside = new Set<string>()

    for (const zone of relevant) {
      if (this.contains(zone, position)) {
        currentlyInside.add(zone.id)
        // Doors never auto-travel on touch — WorldManager shows "Go to …? (E)"
        // and only loads after E / tap. Keep justEntered false for load_area.
        const rawEntered = !this.inside.has(zone.id)
        const justEntered =
          zone.action.type === 'load_area' ? false : rawEntered
        hits.push({ zone, justEntered })
      }
    }

    this.inside = currentlyInside
    return hits
  }

  isInside(zoneId: string): boolean {
    return this.inside.has(zoneId)
  }

  clearInside(): void {
    this.inside.clear()
  }

  /** Zones that contain the point (does not change enter/exit tracking). */
  zonesContaining(position: THREE.Vector3, areaId: string): ZoneDef[] {
    return this.zonesForArea(areaId).filter((z) => this.contains(z, position))
  }

  private contains(zone: ZoneDef, p: THREE.Vector3): boolean {
    const hx = zone.size.x / 2
    const hz = zone.size.z / 2
    return (
      Math.abs(p.x - zone.center.x) <= hx &&
      Math.abs(p.z - zone.center.z) <= hz
    )
  }

  private buildHelpers(): void {
    for (const zone of this.zones) {
      const geo = new THREE.BoxGeometry(zone.size.x, zone.size.y, zone.size.z)
      const mat = new THREE.MeshBasicMaterial({
        color: '#FFEB3B',
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
      })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.set(zone.center.x, zone.center.y, zone.center.z)
      this.helpers.add(mesh)
    }
  }

  private clearHelpers(): void {
    while (this.helpers.children.length) {
      const c = this.helpers.children[0]
      this.helpers.remove(c)
    }
  }
}

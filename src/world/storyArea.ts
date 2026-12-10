import * as THREE from 'three'
import type { PlayerController } from '../engine/player'

export interface StoryAreaZone {
  id: string
  centre: { x: number; y: number; z: number }
  radius: number
}

type ActivityZoneJson = {
  id: string
  centre?: { x?: number; y?: number; z?: number }
  radius?: number
}

/** Load activity zones from world_index for a place id. */
export async function loadActivityZones(
  placeId: string,
): Promise<Map<string, StoryAreaZone>> {
  const bare = placeId.endsWith('_interior')
    ? placeId.slice(0, -'_interior'.length)
    : placeId
  const out = new Map<string, StoryAreaZone>()
  try {
    const res = await fetch('/worlds/world_index.json')
    const data = (await res.json()) as {
      places?: Array<{ id: string; activity_zones?: ActivityZoneJson[] }>
    }
    for (const p of data.places || []) {
      if (p.id !== bare && p.id !== placeId) continue
      for (const z of p.activity_zones || []) {
        const c = z.centre || {}
        out.set(z.id, {
          id: z.id,
          centre: { x: c.x || 0, y: c.y || 0, z: c.z || 0 },
          radius: Math.min(10, Math.max(3, Number(z.radius) || 5.5)),
        })
      }
    }
  } catch {
    /* story area stays inactive if index missing */
  }
  return out
}

export class StoryAreaController {
  zone: StoryAreaZone
  private guide: THREE.ArrowHelper | null = null
  private toastEl: HTMLDivElement | null = null
  private lastHintAt = 0
  private scene: THREE.Scene

  constructor(zone: StoryAreaZone, scene: THREE.Scene) {
    this.zone = zone
    this.scene = scene
  }

  /** Soft-pull Yusuf inside; show edge hint + arrow when near/outside. */
  enforce(player: PlayerController): void {
    // Cutscenes and talks place Yusuf themselves: no pull, no "The story is here!" hint.
    const cls = document.body.classList
    // During a story the story player keeps Yusuf inside the room itself.
    if (cls.contains('cutscene-active') || cls.contains('story-talking') || cls.contains('story-playing')) {
      this.clearGuide()
      this.hideToast()
      return
    }
    const pos = player.getPosition()
    const cx = this.zone.centre.x
    const cz = this.zone.centre.z
    const dx = pos.x - cx
    const dz = pos.z - cz
    const dist = Math.hypot(dx, dz)
    const radius = this.zone.radius
    const edge = radius - 0.45

    if (dist > radius) {
      const pull = radius / (dist || 1)
      player.setPosition(cx + dx * pull, pos.y, cz + dz * pull)
      player.markSafe()
    }

    if (dist > edge) {
      const now = performance.now()
      if (now - this.lastHintAt > 2200) {
        this.lastHintAt = now
        this.showToast('The story is here!')
      }
      const dir = new THREE.Vector3(cx - pos.x, 0, cz - pos.z)
      if (dir.lengthSq() < 0.01) dir.set(0, 0, -1)
      else dir.normalize()
      const origin = new THREE.Vector3(pos.x, pos.y + 1.25, pos.z)
      if (!this.guide) {
        this.guide = new THREE.ArrowHelper(dir, origin, 1.5, 0xffc107, 0.38, 0.28)
        this.scene.add(this.guide)
      } else {
        this.guide.position.copy(origin)
        this.guide.setDirection(dir)
      }
    } else {
      this.clearGuide()
      this.hideToast()
    }
  }

  private showToast(text: string): void {
    if (!this.toastEl) {
      this.toastEl = document.createElement('div')
      this.toastEl.id = 'story-area-toast'
      this.toastEl.style.cssText =
        'position:fixed;left:50%;bottom:18%;transform:translateX(-50%);' +
        'padding:10px 18px;border-radius:12px;background:rgba(20,28,24,0.82);' +
        'color:#FFF8E1;font:600 15px/1.3 Georgia,serif;z-index:45;' +
        'pointer-events:none;opacity:0;transition:opacity .25s;letter-spacing:.02em'
      document.body.appendChild(this.toastEl)
    }
    this.toastEl.textContent = text
    this.toastEl.style.opacity = '1'
  }

  private hideToast(): void {
    if (this.toastEl) this.toastEl.style.opacity = '0'
  }

  private clearGuide(): void {
    if (!this.guide) return
    this.scene.remove(this.guide)
    this.guide.dispose()
    this.guide = null
  }

  dispose(): void {
    this.clearGuide()
    this.toastEl?.remove()
    this.toastEl = null
  }
}

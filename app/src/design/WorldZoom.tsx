import { requestWorldZoom } from '../three/world/worldZoom'
import { play } from '../sound'
import { haptic } from '../haptics'

function zoom(scale: number) {
  play('tap')
  haptic(8)
  requestWorldZoom(scale)
}

/** Big + / − so a child can zoom without hunting for a bare patch of the world. */
export function WorldZoom() {
  return (
    <div className="world-zoom">
      <button type="button" aria-label="Zoom in" onClick={() => zoom(0.62)}>
        +
      </button>
      <button type="button" aria-label="Zoom out" onClick={() => zoom(1.55)}>
        −
      </button>
    </div>
  )
}

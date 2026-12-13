import { Html } from '@react-three/drei'
import type { MapPlaceId } from '../../data/mapPlaces'
import { ANCHORS } from './layout'

type Props = {
  id: MapPlaceId
  title: string
  color: string
  emoji: string
  locked: boolean
  selected: boolean
  onSelect: (id: MapPlaceId) => void
}

/** Building name stays on the map while you zoom or spin the camera. */
export function LocationMarker({ id, title, color, emoji, locked, selected, onSelect }: Props) {
  const anchor = ANCHORS[id]

  return (
    <Html
      position={[anchor.x, anchor.markerY, anchor.z]}
      center
      zIndexRange={[20, 0]}
      style={{ pointerEvents: 'none' }}
    >
      <div style={{ pointerEvents: 'none' }}>
        <button
          type="button"
          className={`world-pin${selected ? ' selected' : ''}${locked ? ' locked' : ''}`}
          style={{ ['--pin' as string]: color, pointerEvents: 'auto' }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            onSelect(id)
          }}
          aria-label={locked ? `${title}, locked` : title}
        >
          <span className="hub-pin-dot">{emoji}</span>
          <span className="hub-pin-label">{title}</span>
          {locked ? <span className="hub-pin-lock">🔒</span> : null}
        </button>
      </div>
    </Html>
  )
}

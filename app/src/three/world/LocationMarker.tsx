import { Html } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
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

export function LocationMarker({ id, title, color, emoji, locked, selected, onSelect }: Props) {
  const width = useThree((state) => state.size.width)
  const anchor = ANCHORS[id]
  const distanceFactor = width < 800 ? 13 : 17
  return (
    <Html
      position={[anchor.x, anchor.markerY, anchor.z]}
      center
      distanceFactor={distanceFactor}
      zIndexRange={[5, 0]}
      style={{ pointerEvents: 'none' }}
    >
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
    </Html>
  )
}

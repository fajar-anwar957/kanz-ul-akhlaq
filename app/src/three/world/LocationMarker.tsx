import { Html } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useRef } from 'react'
import type { MapPlaceId } from '../../data/mapPlaces'
import { hubCameraBusy } from './cameraBusy'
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

/** Hide pin chrome while the camera moves — DOM only, no React re-render on zoom. */
export function LocationMarker({ id, title, color, emoji, locked, selected, onSelect }: Props) {
  const width = useThree((state) => state.size.width)
  const anchor = ANCHORS[id]
  const distanceFactor = width < 800 ? 13 : 17
  const root = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const wasBusy = useRef(false)

  useFrame(() => {
    const hide = hubCameraBusy.current
    if (hide === wasBusy.current) return
    wasBusy.current = hide
    const el = root.current
    if (el) {
      el.style.opacity = hide ? '0' : '1'
      el.style.visibility = hide ? 'hidden' : 'visible'
      el.style.transition = hide ? 'none' : 'opacity 140ms ease-out'
    }
    if (btn.current) {
      btn.current.style.pointerEvents = hide ? 'none' : 'auto'
      btn.current.tabIndex = hide ? -1 : 0
      btn.current.setAttribute('aria-hidden', hide ? 'true' : 'false')
    }
  })

  return (
    <Html
      position={[anchor.x, anchor.markerY, anchor.z]}
      center
      distanceFactor={distanceFactor}
      zIndexRange={[5, 0]}
      style={{ pointerEvents: 'none' }}
    >
      <div ref={root} style={{ pointerEvents: 'none' }}>
        <button
          ref={btn}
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

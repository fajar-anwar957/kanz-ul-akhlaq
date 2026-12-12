import { ZuzuStage } from '../three/ZuzuStage'

type Props = {
  className?: string
  /** Official Zuzu GLB, face-cropped for profile chips. */
  live?: boolean
}

/** Zuzu face for player ID / profile chips. Does not change player identity data. */
export function ZuzuAvatar({ className = '', live = false }: Props) {
  if (live) {
    return (
      <span className={`zuzu-avatar-live ${className}`.trim()} aria-label="Zuzu">
        <ZuzuStage size="sm" mood="happy" gesture="none" className="zuzu-avatar-stage" />
      </span>
    )
  }
  return (
    <img
      className={`world-avatar world-avatar--zuzu ${className}`.trim()}
      src="/portraits/zuzu_face.svg"
      alt="Zuzu"
    />
  )
}

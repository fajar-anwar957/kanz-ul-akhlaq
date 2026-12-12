import '../game-motion.css'
import type { CSSProperties } from 'react'

/** Soft floating décor so play areas never look empty. */
export function AmbientFx({
  theme = 'stars',
}: {
  theme?: 'stars' | 'room' | 'water' | 'prayer' | 'farm' | 'kitchen' | 'cards' | 'letters'
}) {
  const style = (i: number) => ({ '--i': i } as CSSProperties)
  return (
    <div className={`game-ambient game-ambient--${theme}`} aria-hidden>
      <span className="game-ambient-orb game-float" style={style(0)} />
      <span className="game-ambient-orb game-float" style={style(1)} />
      <span className="game-ambient-orb game-float" style={style(2)} />
      <span className="game-ambient-orb game-float" style={style(3)} />
      <span className="game-ambient-spark game-sparkle" style={style(0)} />
      <span className="game-ambient-spark game-sparkle" style={style(1)} />
      <span className="game-ambient-spark game-sparkle" style={style(2)} />
      <span className="game-ambient-spark game-sparkle" style={style(3)} />
      <span className="game-ambient-spark game-sparkle" style={style(4)} />
    </div>
  )
}

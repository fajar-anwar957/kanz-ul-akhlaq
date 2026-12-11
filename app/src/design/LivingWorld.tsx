/** CSS-driven living overlays: clouds, birds, cars, sparkles */

export function LivingWorld({ variant = 'hub' }: { variant?: 'hub' | 'place' }) {
  return (
    <div className={`living-world living-${variant}`} aria-hidden>
      <span className="lw-cloud c1" />
      <span className="lw-cloud c2" />
      <span className="lw-cloud c3" />
      <span className="lw-bird b1">🕊️</span>
      <span className="lw-bird b2">🕊️</span>
      <span className="lw-bird b3">🐦</span>
      <span className="lw-plane">✈️</span>
      {variant === 'hub' ? (
        <>
          <span className="lw-car car1">🚗</span>
          <span className="lw-car car2">🚕</span>
          <span className="lw-car car3">🚌</span>
        </>
      ) : (
        <>
          <span className="lw-spark s1" />
          <span className="lw-spark s2" />
          <span className="lw-spark s3" />
          <span className="lw-leaf l1">🍃</span>
          <span className="lw-leaf l2">🍃</span>
        </>
      )}
    </div>
  )
}

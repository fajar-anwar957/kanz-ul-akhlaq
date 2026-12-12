import { useRef, useState, type PointerEvent, type CSSProperties } from 'react'
import { GameShell } from '../shell/GameShell'
import { AmbientFx } from '../shell/AmbientFx'
import { useT } from '../../i18n'
import type { Stars } from '../../types'

type Stroke = [number, number][]
const LETTERS: { name: string; strokes: Stroke[] }[] = [
  { name: 'ا', strokes: [[[150, 30], [150, 250]]] },
  { name: 'ب', strokes: [[[40, 200], [240, 200]], [[150, 230], [150, 250]]] },
  { name: 'ت', strokes: [[[40, 210], [240, 210]], [[120, 160], [120, 180]], [[180, 160], [180, 180]]] },
  { name: 'ث', strokes: [[[40, 220], [240, 220]], [[100, 160], [100, 175]], [[150, 145], [150, 160]], [[200, 160], [200, 175]]] },
  { name: 'ج', strokes: [[[60, 80], [60, 180], [180, 220], [220, 160]], [[140, 250], [140, 270]]] },
  { name: 'ح', strokes: [[[60, 80], [60, 180], [180, 220], [220, 160]]] },
  { name: 'خ', strokes: [[[60, 90], [60, 180], [180, 220], [220, 160]], [[140, 50], [140, 70]]] },
  { name: 'د', strokes: [[[80, 80], [180, 80], [180, 200], [90, 200]]] },
  { name: 'ذ', strokes: [[[80, 90], [180, 90], [180, 200], [90, 200]], [[150, 50], [150, 70]]] },
  { name: 'ر', strokes: [[[80, 140], [150, 180], [210, 140]]] },
  { name: 'ز', strokes: [[[80, 150], [150, 190], [210, 150]], [[150, 90], [150, 110]]] },
  { name: 'س', strokes: [[[40, 160], [80, 120], [120, 160], [160, 120], [200, 160], [250, 180]]] },
  { name: 'ش', strokes: [[[40, 180], [80, 140], [120, 180], [160, 140], [200, 180], [250, 200]], [[90, 90], [90, 105]], [[140, 70], [140, 85]], [[190, 90], [190, 105]]] },
  { name: 'ص', strokes: [[[70, 120], [70, 180], [140, 180], [140, 120], [220, 150], [260, 190]]] },
  { name: 'ض', strokes: [[[70, 130], [70, 190], [140, 190], [140, 130], [220, 160], [260, 200]], [[180, 80], [180, 100]]] },
  { name: 'ط', strokes: [[[70, 150], [70, 210], [150, 210], [150, 70], [150, 210], [240, 180]]] },
  { name: 'ظ', strokes: [[[70, 160], [70, 220], [150, 220], [150, 70], [240, 190]], [[200, 90], [200, 110]]] },
  { name: 'ع', strokes: [[[160, 60], [100, 90], [120, 140], [80, 200], [180, 230]]] },
  { name: 'غ', strokes: [[[160, 80], [100, 110], [120, 160], [80, 210], [180, 240]], [[150, 40], [150, 55]]] },
  { name: 'ف', strokes: [[[80, 150], [80, 90], [140, 90], [140, 160], [220, 200]], [[110, 60], [110, 75]]] },
  { name: 'ق', strokes: [[[80, 160], [80, 100], [140, 100], [140, 170], [220, 220]], [[100, 60], [100, 75]], [[140, 50], [140, 65]]] },
  { name: 'ك', strokes: [[[80, 40], [80, 220], [200, 160], [90, 160]]] },
  { name: 'ل', strokes: [[[90, 40], [90, 220], [200, 220]]] },
  { name: 'م', strokes: [[[70, 160], [110, 110], [160, 160], [160, 220], [230, 200]]] },
  { name: 'ن', strokes: [[[60, 180], [150, 140], [240, 190]], [[170, 100], [170, 120]]] },
  { name: 'ه', strokes: [[[150, 90], [100, 130], [150, 170], [200, 130], [150, 90]]] },
  { name: 'و', strokes: [[[130, 90], [100, 130], [140, 160], [180, 120], [150, 220]]] },
  { name: 'ي', strokes: [[[50, 150], [120, 190], [200, 150], [240, 190]], [[140, 220], [140, 235]], [[190, 220], [190, 235]]] },
]

function near(points: Stroke, x: number, y: number): boolean {
  return points.some(([px, py]) => Math.hypot(px - x, py - y) < 36)
}

export function LetterGame() {
  const { t } = useT()
  return (
    <GameShell gameId="letters" title={t('game_letters')} rules={t('rules_letters')} seconds={120}>
      {(api) => (
        <Trace
          count={api.difficulty === 1 ? 4 : api.difficulty === 2 ? 8 : 28}
          running={api.running}
          onDone={api.finish}
          onFeedback={api.feedback}
        />
      )}
    </GameShell>
  )
}

type Trail = { id: number; x: number; y: number }

function Trace({
  count,
  running,
  onDone,
  onFeedback,
}: {
  count: number
  running: boolean
  onDone: (stars: Stars) => void
  onFeedback: (ok: boolean) => void
}) {
  const { t } = useT()
  const [index, setIndex] = useState(0)
  const [stroke, setStroke] = useState(0)
  const [bad, setBad] = useState(false)
  const [success, setSuccess] = useState(false)
  const [trail, setTrail] = useState<Trail[]>([])
  const seen = useRefCount()
  const trailId = useRef(0)
  const letter = LETTERS[index]
  const path = letter.strokes[stroke] ?? []
  const guidePoints = path.map((pair) => pair.join(',')).join(' ')

  function point(event: PointerEvent<SVGSVGElement>) {
    if (!running) return
    const rect = event.currentTarget.getBoundingClientRect()
    const x = ((event.clientX - rect.left) / rect.width) * 300
    const y = ((event.clientY - rect.top) / rect.height) * 300

    const id = trailId.current++
    setTrail((list) => [...list.slice(-18), { id, x, y }])
    window.setTimeout(() => {
      setTrail((list) => list.filter((item) => item.id !== id))
    }, 450)

    if (!near(path, x, y)) {
      if (!bad) onFeedback(false)
      setBad(true)
      return
    }
    setBad(false)
    const hit = path.findIndex(([px, py]) => Math.hypot(px - x, py - y) < 28)
    if (hit >= 0) seen.current.add(hit)
    if (seen.current.size >= Math.ceil(path.length * 0.7)) {
      seen.current.clear()
      onFeedback(true)
      setSuccess(true)
      window.setTimeout(() => setSuccess(false), 500)
      if (stroke + 1 < letter.strokes.length) setStroke(stroke + 1)
      else if (index + 1 < count) {
        setIndex(index + 1)
        setStroke(0)
      } else onDone(3)
    }
  }

  return (
    <div className="stack letters-stage">
      <AmbientFx theme="letters" />
      <p>{t('trace_letter')} {letter.name} · {index + 1}/{count}</p>
      <div className="game-progress" aria-hidden>
        <span style={{ width: `${((index + stroke / Math.max(1, letter.strokes.length)) / count) * 100}%` }} />
      </div>
      {bad ? <p className={`error${bad ? ' game-card-shake' : ''}`}>{t('stay_on_path')}</p> : null}
      <svg
        viewBox="0 0 300 300"
        className={`play-area letter-trace${bad ? ' letter-trace--bad' : ''}${success ? ' letter-trace--success' : ''}`}
        onPointerMove={point}
        onPointerDown={point}
      >
        <defs>
          <linearGradient id="letterPad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#e8f6ff" />
            <stop offset="50%" stopColor="#fff8e8" />
            <stop offset="100%" stopColor="#e8f8ee" />
          </linearGradient>
          <filter id="letterGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <rect x="0" y="0" width="300" height="300" fill="url(#letterPad)" rx="18" />
        {/* Decorative corner sparkles */}
        <circle className="letter-pad-spark" cx="28" cy="28" r="3" fill="#f5c84c" />
        <circle className="letter-pad-spark" cx="272" cy="36" r="2.5" fill="#4ba3e3" style={{ animationDelay: '0.4s' } as CSSProperties} />
        <circle className="letter-pad-spark" cx="40" cy="270" r="2" fill="#2fae6c" style={{ animationDelay: '0.8s' } as CSSProperties} />

        {/* Soft glow under guide */}
        <polyline
          points={guidePoints}
          fill="none"
          stroke="rgba(75, 163, 227, 0.35)"
          strokeWidth="28"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="letter-guide-glow"
        />
        {/* Animated dashed guide */}
        <polyline
          points={guidePoints}
          fill="none"
          stroke="#4ba3e3"
          strokeWidth="16"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="12 10"
          className="letter-guide-dash"
          filter="url(#letterGlow)"
          opacity="0.85"
        />
        <polyline
          points={guidePoints}
          fill="none"
          stroke="#A5C4FF"
          strokeWidth="10"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {path.map(([x, y], i) => (
          <g key={i}>
            <circle cx={x} cy={y} r="10" fill="rgba(245, 200, 76, 0.35)" className="letter-node-pulse" style={{ animationDelay: `${i * 0.15}s`, transformOrigin: `${x}px ${y}px` } as CSSProperties} />
            <circle cx={x} cy={y} r="5" fill="#163a5f" />
            <circle cx={x} cy={y} r="2" fill="#f5c84c" className="letter-pad-spark" style={{ animationDelay: `${i * 0.2}s` } as CSSProperties} />
          </g>
        ))}
        {/* Finger trail */}
        {trail.map((dot, i) => (
          <circle
            key={dot.id}
            cx={dot.x}
            cy={dot.y}
            r={6 - i * 0.2}
            className="letter-trail-dot"
            fill={`rgba(245, 200, 76, ${0.55 - i * 0.02})`}
          />
        ))}
        {success ? (
          <g className="letter-success-burst" aria-hidden>
            <circle cx="150" cy="150" r="40" fill="rgba(47, 174, 108, 0.2)" />
            <text x="150" y="160" textAnchor="middle" fontSize="36" fill="#2fae6c">★</text>
          </g>
        ) : null}
      </svg>
    </div>
  )
}

function useRefCount(): { current: Set<number> } {
  const ref = useRef<Set<number>>(new Set())
  return ref
}

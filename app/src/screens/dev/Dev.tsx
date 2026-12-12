import { OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { PerspectiveCamera } from 'three'
import { ScreenShell } from '../../design/ScreenShell'
import { Button } from '../../design/Button'
import { MotionStoryPlayer } from '../../story/MotionStoryPlayer'
import { SHOT_NAMES, type ShotName } from '../../story/shots'
import { makeStory } from '../../data/stories'
import { forgetGlb, loadProgressive } from '../../three/AssetCache'
import {
  LOGICAL_ACTIONS,
  MOOD_NAMES,
  type ClipResolve,
  type LogicalAction,
  type MoodName,
} from '../../three/AnimationController'
import { CharacterRoot, type CharacterHandle, type GroundMetrics } from '../../three/CharacterRoot'
import { CHARACTER_REGISTRY, type CharacterEntry } from '../../three/characterRegistry'
import { AdaptiveQuality } from '../../three/AdaptiveQuality'
import { ApplyRendererQuality } from '../../three/CanvasQuality'
import { getQualityConfig, useActiveTier } from '../../three/quality'

type Mode =
  | { kind: 'action'; name: LogicalAction }
  | { kind: 'mood'; name: MoodName }

function FrameCamera({ height }: { height: number }) {
  const camera = useThree((state) => state.camera)
  useEffect(() => {
    const perspective = camera as PerspectiveCamera
    const dist = Math.max(2.3, height * 2.7)
    perspective.position.set(height * 0.45, Math.max(0.35, height * 0.72), dist)
    perspective.near = 0.05
    perspective.far = 50
    perspective.fov = 32
    perspective.lookAt(0, height * 0.42, 0)
    perspective.updateProjectionMatrix()
  }, [camera, height])
  return null
}

function FpsProbe({ onFps }: { onFps: (fps: number) => void }) {
  const smooth = useRef(60)
  const wait = useRef(0)
  const onFpsRef = useRef(onFps)
  onFpsRef.current = onFps
  useFrame((_, delta) => {
    const instant = 1 / Math.max(delta, 0.0001)
    smooth.current = smooth.current * 0.9 + instant * 0.1
    wait.current += delta
    if (wait.current < 0.3) return
    wait.current = 0
    onFpsRef.current(smooth.current)
  })
  return null
}

export function DevLab() {
  const tier = useActiveTier()
  const quality = getQualityConfig(tier)
  const [id, setId] = useState(CHARACTER_REGISTRY[0]?.id ?? 'bilal')
  const [retry, setRetry] = useState(0)
  const [mode, setMode] = useState<Mode>({ kind: 'action', name: 'Idle' })
  const [handle, setHandle] = useState<CharacterHandle | null>(null)
  const [metrics, setMetrics] = useState<GroundMetrics | null>(null)
  const [clip, setClip] = useState<ClipResolve | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fps, setFps] = useState(0)
  const [preload, setPreload] = useState('0')
  const entry = CHARACTER_REGISTRY.find((item) => item.id === id) ?? CHARACTER_REGISTRY[0]!
  const selection = `${entry.id}:${retry}`
  const [seen, setSeen] = useState(selection)
  if (seen !== selection) {
    setSeen(selection)
    setHandle(null)
    setMetrics(null)
    setClip(null)
    setError(null)
    setMode({ kind: 'action', name: 'Idle' })
  }

  useEffect(() => {
    let cancel = false
    void loadProgressive(
      CHARACTER_REGISTRY.map((item) => item.url),
      (done, total) => {
        if (!cancel) setPreload(`${done}/${total}`)
      },
    )
    return () => {
      cancel = true
    }
  }, [])

  const found = handle?.controller.clipNames ?? []

  return (
    <ScreenShell tabs={false} className="lab-screen">
      <style>{`
        .lab-screen .screen-body { display: flex; flex-direction: column; gap: 10px; }
        .lab-view { height: 46vh; min-height: 280px; border-radius: 22px; overflow: hidden; background: #b9e6ff; position: relative; }
        .lab-error { position: absolute; left: 12px; right: 12px; bottom: 12px; background: #fff4f4; color: #9b1c1c; border-radius: 14px; padding: 10px 12px; font-weight: 800; }
        .lab-readout { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 12px; background: #fff; border-radius: 16px; padding: 10px 12px; }
        .lab-readout b { display: block; font-size: 12px; opacity: 0.65; }
        .lab-chips { display: flex; flex-wrap: wrap; gap: 8px; }
        .lab-select { width: 100%; font: inherit; font-weight: 800; padding: 10px 12px; border-radius: 14px; border: 2px solid #e4d7ff; background: #fff; }
      `}</style>
      <h1>Character lab</h1>
      <p className="tiny">
        Same CharacterRoot as the portrait stages. Models preload {preload}.{' '}
        <Link to="/dev/shots">Shot lab</Link>
      </p>
      <div className="lab-view">
        <Canvas
          shadows={quality.shadows}
          dpr={[quality.dprMin, quality.dprMax]}
          camera={{ position: [0.6, 1.1, 3.6], fov: 32, near: 0.05, far: 50 }}
          gl={{ antialias: quality.antialias, alpha: false }}
        >
          <AdaptiveQuality />
          <ApplyRendererQuality />
          <color attach="background" args={['#c5ecff']} />
          <hemisphereLight args={['#fff6df', '#7dcea0', 0.85]} />
          <ambientLight intensity={0.35} />
          <directionalLight
            position={[4.2, 7.5, 3.2]}
            intensity={1.55}
            castShadow={quality.shadows}
            shadow-mapSize-width={quality.shadowMap}
            shadow-mapSize-height={quality.shadowMap}
            shadow-camera-near={0.5}
            shadow-camera-far={24}
            shadow-camera-left={-6}
            shadow-camera-right={6}
            shadow-camera-top={6}
            shadow-camera-bottom={-6}
          />
          <directionalLight position={[-3, 2.5, -2]} intensity={0.35} color="#ffe0a8" />
          <FrameCamera height={entry.targetHeight} />
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.002, 0]} receiveShadow>
            <circleGeometry args={[5.5, 48]} />
            <meshStandardMaterial color="#9ed98a" roughness={0.95} />
          </mesh>
          <gridHelper args={[8, 16, '#e0b13a', '#7eb6e0']} position={[0, 0.004, 0]} />
          <CharacterRoot
            key={`${entry.id}-${retry}`}
            url={entry.url}
            targetHeight={entry.targetHeight}
            aliases={entry.aliases as Partial<Record<string, string[]>> | undefined}
            logical={mode.kind === 'action' ? mode.name : null}
            mood={mode.kind === 'mood' ? mode.name : null}
            onReady={setHandle}
            onMetrics={setMetrics}
            onClip={setClip}
            onError={(err) => setError(err.message || `Could not load ${entry.url}`)}
          />
          <OrbitControls
            makeDefault
            target={[0, entry.targetHeight * 0.45, 0]}
            maxPolarAngle={Math.PI / 2.02}
            minDistance={0.35}
            maxDistance={14}
          />
          <FpsProbe onFps={setFps} />
        </Canvas>
        {error ? (
          <div className="lab-error">
            {entry.label} failed to load {entry.url}. {error}
            <div>
              <Button
                variant="ghost"
                onClick={() => {
                  forgetGlb(entry.url)
                  setRetry((value) => value + 1)
                }}
              >
                Try again
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      <label className="tiny" htmlFor="lab-character">Character</label>
      <select
        id="lab-character"
        className="lab-select"
        value={entry.id}
        onChange={(event) => setId(event.target.value)}
      >
        {(['kid', 'family', 'adult', 'animal', 'other'] as CharacterEntry['group'][]).map((group) => (
          <optgroup key={group} label={group}>
            {CHARACTER_REGISTRY.filter((item) => item.group === group).map((item) => (
              <option key={item.id} value={item.id}>{item.label}</option>
            ))}
          </optgroup>
        ))}
      </select>

      <div className="lab-chips">
        {LOGICAL_ACTIONS.map((name) => (
          <Button
            key={name}
            variant={mode.kind === 'action' && mode.name === name ? 'gold' : 'ghost'}
            onClick={() => setMode({ kind: 'action', name })}
          >
            {name}
          </Button>
        ))}
      </div>
      <div className="lab-chips">
        {MOOD_NAMES.map((name) => {
          const available = handle ? handle.controller.hasDedicated(name) : false
          return (
            <Button
              key={name}
              variant={mode.kind === 'mood' && mode.name === name ? 'gold' : 'ghost'}
              disabled={!available}
              onClick={() => setMode({ kind: 'mood', name })}
            >
              {name}
            </Button>
          )
        })}
      </div>

      <div className="lab-readout">
        <div><b>Scale</b>{metrics ? metrics.scale.toFixed(3) : '…'}</div>
        <div><b>Grounded Y</b>{metrics ? metrics.groundedY.toFixed(3) : '…'}</div>
        <div><b>Foot correction</b>{metrics ? `${metrics.footCorrection.toFixed(3)} m` : '…'}</div>
        <div><b>Raw height</b>{metrics ? `${metrics.rawHeight.toFixed(3)} m` : '…'}</div>
        <div><b>Target</b>{entry.targetHeight.toFixed(2)} m</div>
        <div><b>FPS</b>{fps ? Math.round(fps) : '…'}</div>
        <div><b>Playing</b>{clip?.played ?? 'none'}{clip && !clip.matched ? ' (fallback)' : ''}</div>
        <div><b>Asked</b>{clip?.requested ?? mode.name}</div>
      </div>
      <p className="tiny">Found clips: {found.length ? found.join(', ') : error ? 'load failed' : 'loading…'}</p>
      <p className="tiny">
        Expected: {entry.clipsConfirmed ? (entry.expectedClips.join(', ') || 'none (unrigged or no clips)') : 'not documented — trust the found list'}
      </p>
      <p className="tiny">{entry.notes}</p>
    </ScreenShell>
  )
}

/** /dev/mascot is the character lab. */
export const DevMascot = DevLab

export function DevShots() {
  const [shot, setShot] = useState<ShotName>('establish_zoom_in')
  const story = makeStory('kindness', 'Noor', 'en', shot)
  story.pages = [story.pages[0], { ...story.pages[1], shot, choice: shot === 'choice_freeze' ? story.pages[2].choice : null }].slice(0, shot === 'choice_freeze' ? 2 : 1)
  if (shot === 'choice_freeze' && story.pages[0]) {
    story.pages[0] = { ...story.pages[2] ?? story.pages[0], shot }
  }
  const single = {
    ...story,
    pages: [{
      shot,
      place: 'garden' as const,
      hero_mood: 'happy',
      pet_mood: 'happy',
      line: `This is the ${shot.split('_').join(' ')} shot.`,
      sfx: null,
      choice: shot === 'choice_freeze' ? { prompt: 'What would you do?', options: [{ text: 'Smile', next_page: 0 }, { text: 'Wave', next_page: 0 }] } : null,
    }],
  }
  return (
    <ScreenShell tabs={false}>
      <h1>Shot lab</h1>
      <div className="stack">
        {SHOT_NAMES.map((name) => (
          <Button key={name} variant={shot === name ? 'gold' : 'ghost'} onClick={() => setShot(name)}>{name.split('_').join(' ')}</Button>
        ))}
      </div>
      <MotionStoryPlayer key={shot} story={single} hero="yusuf" demo />
      <Link to="/dev/lab">Character lab</Link>
    </ScreenShell>
  )
}

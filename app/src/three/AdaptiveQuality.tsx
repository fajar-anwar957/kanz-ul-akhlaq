import { AdaptiveDpr, Html, PerformanceMonitor } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSettings } from '../state/settings'
import {
  getQualityConfig,
  graphicsToTier,
  type QualityTier,
  type QualityTierConfig,
  useActiveTier,
} from './quality'

type QualityRuntime = QualityTierConfig & { tier: QualityTier }

const QualityContext = createContext<QualityRuntime | null>(null)

export function useQualityRuntime(): QualityRuntime {
  const ctx = useContext(QualityContext)
  const tier = useActiveTier()
  return ctx ?? { ...getQualityConfig(tier), tier }
}

function AutoTierWatcher() {
  const graphics = useSettings((state) => state.graphics)
  const setQualityTier = useSettings((state) => state.setQualityTier)
  const lowFor = useRef(0)
  const highFor = useRef(0)

  useFrame((_, delta) => {
    if (graphics !== 'auto') {
      lowFor.current = 0
      highFor.current = 0
      return
    }
    const fps = 1 / Math.max(delta, 0.0001)
    if (fps < 50) {
      lowFor.current += delta
      highFor.current = 0
      if (lowFor.current >= 1.1) {
        const tier = useSettings.getState().qualityTier
        if (tier === 'high') setQualityTier('medium')
        else if (tier === 'medium') setQualityTier('low')
        lowFor.current = 0
      }
      return
    }
    // Stay on low unless FPS is rock-solid for a while (laptops prefer stable over pretty).
    if (fps > 58) {
      highFor.current += delta
      lowFor.current = 0
      if (highFor.current >= 8) {
        const tier = useSettings.getState().qualityTier
        if (tier === 'low') setQualityTier('medium')
        else if (tier === 'medium') setQualityTier('high')
        highFor.current = 0
      }
      return
    }
    lowFor.current = Math.max(0, lowFor.current - delta * 0.35)
    highFor.current = Math.max(0, highFor.current - delta * 0.35)
  })

  return null
}

function TierSyncOnMode() {
  const graphics = useSettings((state) => state.graphics)
  const setQualityTier = useSettings((state) => state.setQualityTier)
  useEffect(() => {
    if (graphics !== 'auto') setQualityTier(graphicsToTier(graphics))
  }, [graphics, setQualityTier])
  return null
}

export function FpsMeter() {
  const show = useMemo(() => {
    if (typeof window === 'undefined') return false
    return new URLSearchParams(window.location.search).get('fps') === '1'
  }, [])
  const smooth = useRef(60)
  const [label, setLabel] = useState('')

  useFrame((_, delta) => {
    if (!show) return
    const instant = 1 / Math.max(delta, 0.0001)
    smooth.current = smooth.current * 0.92 + instant * 0.08
    if (Math.round(smooth.current) !== Math.round(Number(label) || 0)) {
      setLabel(String(Math.round(smooth.current)))
    }
  })

  if (!show) return null

  return (
    <Html fullscreen style={{ pointerEvents: 'none' }}>
      <div
        style={{
          position: 'fixed',
          top: 8,
          left: 8,
          zIndex: 99999,
          font: '600 13px/1.2 system-ui, sans-serif',
          color: '#0f172a',
          background: 'rgba(255,255,248,0.88)',
          padding: '4px 8px',
          borderRadius: 8,
          border: '1px solid rgba(15,23,42,0.12)',
        }}
      >
        {label || '…'} FPS
      </div>
    </Html>
  )
}

type AdaptiveProps = {
  children?: ReactNode
  /** World canvases drive DPR themselves during zoom — skip AdaptiveDpr there. */
  adaptiveDpr?: boolean
}

export function AdaptiveQuality({ children, adaptiveDpr = true }: AdaptiveProps) {
  const tier = useActiveTier()
  const cfg = useMemo(() => ({ ...getQualityConfig(tier), tier }), [tier])
  const graphics = useSettings((state) => state.graphics)

  return (
    <QualityContext.Provider value={cfg}>
      <PerformanceMonitor flipflops={0}>
        {graphics === 'auto' ? <AutoTierWatcher /> : <TierSyncOnMode />}
        {adaptiveDpr ? <AdaptiveDpr pixelated={false} /> : null}
        <FpsMeter />
        {children}
      </PerformanceMonitor>
    </QualityContext.Provider>
  )
}
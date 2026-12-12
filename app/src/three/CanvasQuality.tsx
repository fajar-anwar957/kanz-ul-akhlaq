import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import { useActiveTier, getQualityConfig } from './quality'

/** Apply shadow map size and enable flag when the active tier changes. */
export function ApplyRendererQuality() {
  const tier = useActiveTier()
  const cfg = getQualityConfig(tier)
  const gl = useThree((state) => state.gl)

  useEffect(() => {
    gl.shadowMap.enabled = cfg.shadows
  }, [cfg.shadows, gl])

  return null
}
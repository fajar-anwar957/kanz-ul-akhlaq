import { useFrame, useThree } from '@react-three/fiber'
import { useEffect } from 'react'

/** Keeps demand frameloop rendering while `active` is true. */
export function DemandInvalidate({ active }: { active: boolean }) {
  const invalidate = useThree((state) => state.invalidate)
  useEffect(() => {
    if (active) invalidate()
  }, [active, invalidate])
  useFrame(() => {
    if (active) invalidate()
  })
  return null
}
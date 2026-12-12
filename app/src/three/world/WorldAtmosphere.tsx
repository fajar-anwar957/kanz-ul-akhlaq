import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import type { Group } from 'three'
import { useActiveTier, getQualityConfig } from '../quality'
import { hubCameraBusy } from './cameraBusy'
import { paint } from './materials'
import { SkyDome } from './props'

const cloudMat = paint('#fffdf8', { roughness: 1, opacity: 0.94 })

function Cloud({ position, scale = 1 }: { position: [number, number, number]; scale?: number }) {
  return (
    <group position={position} scale={scale}>
      <mesh material={cloudMat}>
        <sphereGeometry args={[0.7, 8, 6]} />
      </mesh>
      <mesh position={[0.62, -0.08, 0.05]} material={cloudMat}>
        <sphereGeometry args={[0.48, 8, 6]} />
      </mesh>
      <mesh position={[-0.55, -0.05, 0.02]} material={cloudMat}>
        <sphereGeometry args={[0.42, 8, 6]} />
      </mesh>
    </group>
  )
}

export function WorldAtmosphere() {
  const clouds = useRef<Group>(null)
  const birds = useRef<Group>(null)
  const plane = useRef<Group>(null)
  const accum = useRef(0)
  const tier = useActiveTier()
  const bgFps = getQualityConfig(tier).bgAnimFps

  useFrame((_, delta) => {
    if (hubCameraBusy.current) return
    accum.current += delta
    const step = 1 / Math.max(1, bgFps)
    if (accum.current < step) return
    const frameDelta = accum.current
    accum.current = 0

    const sky = clouds.current
    if (sky) {
      sky.children.forEach((cloud, index) => {
        cloud.position.x += frameDelta * (0.28 + index * 0.05)
        if (cloud.position.x > 40) cloud.position.x = -40
      })
    }
    const flock = birds.current
    if (flock) {
      flock.children.forEach((bird, index) => {
        bird.position.x += frameDelta * (1.1 + index * 0.25)
        if (bird.position.x > 20) bird.position.x = -18
        const wings = bird.children
        const flap = Math.sin(performance.now() / 140 + index) * 0.6
        const left = wings[1]
        const right = wings[2]
        if (left) left.rotation.z = flap
        if (right) right.rotation.z = -flap
      })
    }
    const flyer = plane.current
    if (flyer) {
      flyer.position.x += frameDelta * 0.55
      if (flyer.position.x > 26) flyer.position.x = -26
    }
  })

  const lite = tier !== 'high'

  return (
    <group>
      <SkyDome />
      <mesh position={[18, 14, -22]}>
        <sphereGeometry args={[1.5, lite ? 10 : 16, lite ? 8 : 12]} />
        <meshBasicMaterial color="#fff4c4" fog={false} />
      </mesh>
      <group ref={clouds}>
        <Cloud position={[-14, 7.3, -13]} scale={1.35} />
        <Cloud position={[9, 7.1, -12]} scale={1.2} />
        {!lite ? <Cloud position={[-4, 7.8, -15]} scale={1} /> : null}
        {!lite ? <Cloud position={[18, 7.6, -16]} scale={1.1} /> : null}
        {!lite ? <Cloud position={[1, 6.6, -10]} scale={0.8} /> : null}
      </group>
      {!lite ? (
        <group ref={birds}>
          {[
            [-8, 8.2, -2],
            [-3, 8.8, 1],
            [4, 7.8, -1],
          ].map((position, index) => (
            <group key={index} position={position as [number, number, number]}>
              <mesh material={paint('#5c6b86')}>
                <sphereGeometry args={[0.06, 6, 5]} />
              </mesh>
              <mesh position={[-0.12, 0, 0]} material={paint('#6d7c99')}>
                <boxGeometry args={[0.22, 0.03, 0.08]} />
              </mesh>
              <mesh position={[0.12, 0, 0]} material={paint('#6d7c99')}>
                <boxGeometry args={[0.22, 0.03, 0.08]} />
              </mesh>
            </group>
          ))}
        </group>
      ) : null}
      {!lite ? (
        <group ref={plane} position={[-16, 9.5, -3]}>
          <mesh material={paint('#f7f7f7')}>
            <boxGeometry args={[0.7, 0.12, 0.12]} />
          </mesh>
          <mesh material={paint('#d7e7f5')}>
            <boxGeometry args={[0.28, 0.03, 0.7]} />
          </mesh>
          <mesh position={[-0.28, 0.08, 0]} material={paint('#e23d3d')}>
            <boxGeometry args={[0.16, 0.1, 0.03]} />
          </mesh>
        </group>
      ) : null}
    </group>
  )
}

/**
 * Tunable movement / camera numbers — change these without editing player code.
 * Speeds are metres per second. 1 world unit = 1 metre.
 */
export const movementSettings = {
  /** Walking speed (m/s) */
  walkSpeed: 1.5,
  /** Running speed when run key is held (m/s) */
  runSpeed: 3.5,
  /** Time to reach full move speed / come to a stop (seconds) */
  accelTime: 0.2,
  /** Time to rotate toward movement direction (seconds) */
  turnSpeed: 0.15,

  /** Capsule radius (m) */
  capsuleRadius: 0.25,
  /** Capsule total height including rounded caps (m) — child default */
  capsuleHeight: 1.4,
  /** Max stair / curb height the controller can step (m) */
  maxStepHeight: 0.35,
  /** Max walkable slope (degrees) */
  maxSlopeDeg: 45,
  /** Gravity acceleration (m/s²) */
  gravity: 9.81,
  /** Snap-to-ground distance (m) */
  snapToGround: 0.3,
  /** Character controller contact offset (m) */
  controllerOffset: 0.02,
  /** Soft floor under world if mesh collision fails (m below spawn) */
  fallResetY: -20,

  /** Outdoor follow: further back so full body sits in lower-middle frame */
  cameraDistance: 5.0,
  cameraHeight: 2.9,
  cameraLookAtHeight: 0.95,
  /** Indoor follow: closer + higher (~45° look-down) so walls stay clear */
  cameraDistanceIndoor: 2.6,
  cameraHeightIndoor: 2.35,
  cameraLookAtHeightIndoor: 0.9,
  /** Preferred pitch (radians): outdoor ~28°, indoor ~45° */
  cameraPitchOutdoor: 0.48,
  cameraPitchIndoor: 0.78,
  /** How quickly orbit yaw settles behind Yusuf while he walks */
  cameraFollowYawSpeed: 3.2,
  /** Occluder fade opacity (walls/trees between lens and Yusuf) */
  cameraOccluderOpacity: 0.22,
  /** Seconds of blocked follow before switching to top-down rescue */
  cameraBlockedBeforeTopDown: 0.5,
  /** Top-down rescue height above feet (m) */
  cameraTopDownHeight: 7.5,
}

/** Character target heights by age class (metres). */
export const characterHeights = {
  little: 1.1,
  child: 1.4,
  adult: 1.75,
  kitten: 0.25,
  dog: 0.6,
} as const

export type CharacterHeightClass = keyof typeof characterHeights

/** Capsule half-height (cylinder portion only) for Rapier. */
export function capsuleHalfHeight(): number {
  const { capsuleHeight, capsuleRadius } = movementSettings
  return Math.max(0.05, (capsuleHeight - 2 * capsuleRadius) / 2)
}

/** Distance from feet to capsule centre. */
export function capsuleCenterOffset(): number {
  return movementSettings.capsuleHeight / 2
}

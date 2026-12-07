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

  /** Third-person camera — outdoors (full body + a little room, not in walls) */
  cameraDistance: 4.4,
  cameraHeight: 2.55,
  cameraLookAtHeight: 1.05,
  /** Third-person camera — indoors (closer, still full body) */
  cameraDistanceIndoor: 2.9,
  cameraHeightIndoor: 1.95,
  cameraLookAtHeightIndoor: 1.05,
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

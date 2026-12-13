import { gameSettings } from '../game/gameSettings'

export interface InputState {
  forward: boolean
  back: boolean
  left: boolean
  right: boolean
  interact: boolean
  jump: boolean
  wave: boolean
  /** Hold Shift (or gamepad sprint) to run */
  run: boolean
  /** Analog stick: -1..1 (x right, z back / screen-down) */
  axisX: number
  axisZ: number
}

export interface LookInput {
  /** Yaw delta this frame (radians, already sensitivity-scaled). */
  deltaYaw: number
  /** Pitch delta this frame. */
  deltaPitch: number
  /** Zoom delta this frame (positive = zoom out). */
  zoomDelta: number
}

export interface InputController {
  state: InputState
  setAxis(x: number, z: number): void
  consumeInteract(): boolean
  consumeJump(): boolean
  consumeWave(): boolean
  /** Drain look/zoom deltas accumulated since last call. */
  consumeLook(): LookInput
  /** Held look from the look pad or Z/C/R/F. yaw -1..1 left/right, pitch -1..1 up/down. */
  lookHold(): { yaw: number; pitch: number }
  /** Press and hold a look direction. Call the returned function to release. */
  addLookHold(yaw: number, pitch: number): () => void
  /** Ask the game loop to switch Behind / Shoulder / Ahead. */
  requestViewCycle(): void
  consumeViewCycle(): boolean
  /**
   * Bind look/zoom to the game canvas (drag outside joystick, scroll, pinch).
   * Optional onTap fires for short clicks/taps (click-to-walk).
   */
  bindLookCanvas(
    canvas: HTMLElement,
    isJoystickTarget: (el: EventTarget | null) => boolean,
    onTap?: (clientX: number, clientY: number) => void,
  ): void
  dispose(): void
}

export function createInput(): InputController {
  const state: InputState = {
    forward: false,
    back: false,
    left: false,
    right: false,
    interact: false,
    jump: false,
    wave: false,
    run: false,
    axisX: 0,
    axisZ: 0,
  }

  let interactPressed = false
  let jumpPressed = false
  let wavePressed = false
  let joystickActive = false

  let lookYaw = 0
  let lookPitch = 0
  let zoomDelta = 0
  let holdYaw = 0
  let holdPitch = 0
  let keyTurnLeft = false
  let keyTurnRight = false
  let keyLookUp = false
  let keyLookDown = false
  let viewCycle = false

  let dragging = false
  let dragPointerId: number | null = null
  let lastX = 0
  let lastY = 0

  // Pinch
  const pinches = new Map<number, { x: number; y: number }>()
  let lastPinchDist = 0

  const syncAxisFromKeys = (): void => {
    if (joystickActive) return
    let dx = 0
    let dz = 0
    if (state.forward) dz -= 1
    if (state.back) dz += 1
    if (state.left) dx -= 1
    if (state.right) dx += 1
    const len = Math.hypot(dx, dz)
    if (len > 0) {
      state.axisX = dx / len
      state.axisZ = dz / len
    } else {
      state.axisX = 0
      state.axisZ = 0
    }
  }

  const down = (e: KeyboardEvent): void => {
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        state.forward = true
        break
      case 'KeyS':
      case 'ArrowDown':
        state.back = true
        break
      case 'KeyA':
      case 'ArrowLeft':
        state.left = true
        break
      case 'KeyD':
      case 'ArrowRight':
        state.right = true
        break
      case 'KeyE':
        if (!e.repeat) {
          state.interact = true
          interactPressed = true
        }
        break
      case 'Space':
        if (!e.repeat) {
          state.jump = true
          jumpPressed = true
        }
        break
      case 'KeyQ':
        if (!e.repeat) {
          state.wave = true
          wavePressed = true
        }
        break
      case 'KeyV':
        if (!e.repeat) viewCycle = true
        break
      case 'KeyZ':
        keyTurnLeft = true
        break
      case 'KeyC':
        keyTurnRight = true
        break
      case 'KeyR':
        keyLookUp = true
        break
      case 'KeyF':
        keyLookDown = true
        break
      case 'ShiftLeft':
      case 'ShiftRight':
        state.run = true
        break
    }
    syncAxisFromKeys()
  }

  const up = (e: KeyboardEvent): void => {
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        state.forward = false
        break
      case 'KeyS':
      case 'ArrowDown':
        state.back = false
        break
      case 'KeyA':
      case 'ArrowLeft':
        state.left = false
        break
      case 'KeyD':
      case 'ArrowRight':
        state.right = false
        break
      case 'KeyE':
        state.interact = false
        break
      case 'Space':
        state.jump = false
        break
      case 'KeyQ':
        state.wave = false
        break
      case 'KeyZ':
        keyTurnLeft = false
        break
      case 'KeyC':
        keyTurnRight = false
        break
      case 'KeyR':
        keyLookUp = false
        break
      case 'KeyF':
        keyLookDown = false
        break
      case 'ShiftLeft':
      case 'ShiftRight':
        state.run = false
        break
    }
    syncAxisFromKeys()
  }

  window.addEventListener('keydown', down)
  window.addEventListener('keyup', up)

  let canvasEl: HTMLElement | null = null
  let joyCheck: ((el: EventTarget | null) => boolean) | null = null
  let tapHandler: ((clientX: number, clientY: number) => void) | null = null
  let dragDist = 0
  let downX = 0
  let downY = 0

  const sens = () => 0.0045 * gameSettings.get().lookSensitivity

  const onPointerDown = (e: PointerEvent): void => {
    if (!canvasEl) return
    if (joyCheck?.(e.target)) return
    // Left button or touch
    if (e.pointerType === 'mouse' && e.button !== 0) return

    pinches.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pinches.size === 2) {
      const pts = [...pinches.values()]
      lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
      dragging = false
      return
    }

    dragging = true
    dragPointerId = e.pointerId
    lastX = e.clientX
    lastY = e.clientY
    downX = e.clientX
    downY = e.clientY
    dragDist = 0
    try {
      canvasEl.setPointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
  }

  const onPointerMove = (e: PointerEvent): void => {
    if (pinches.has(e.pointerId)) {
      pinches.set(e.pointerId, { x: e.clientX, y: e.clientY })
    }

    if (pinches.size === 2) {
      const pts = [...pinches.values()]
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
      if (lastPinchDist > 0) {
        zoomDelta += (lastPinchDist - dist) * 0.045
      }
      lastPinchDist = dist
      return
    }

    if (!dragging || e.pointerId !== dragPointerId) return
    const dx = e.clientX - lastX
    const dy = e.clientY - lastY
    lastX = e.clientX
    lastY = e.clientY
    dragDist += Math.hypot(dx, dy)
    const s = sens()
    lookYaw += dx * s
    lookPitch += dy * s
  }

  const onPointerUp = (e: PointerEvent): void => {
    pinches.delete(e.pointerId)
    if (pinches.size < 2) lastPinchDist = 0
    if (e.pointerId === dragPointerId) {
      const wasTap = dragDist < 10
      dragging = false
      dragPointerId = null
      if (wasTap) tapHandler?.(downX, downY)
    }
  }

  const onWheel = (e: WheelEvent): void => {
    e.preventDefault()
    zoomDelta += e.deltaY * 0.014
  }

  return {
    state,
    setAxis(x: number, z: number): void {
      const len = Math.hypot(x, z)
      if (len < 0.08) {
        state.axisX = 0
        state.axisZ = 0
        joystickActive = false
        syncAxisFromKeys()
        return
      }
      joystickActive = true
      const clamped = Math.min(1, len)
      state.axisX = (x / len) * clamped
      state.axisZ = (z / len) * clamped
    },
    consumeInteract(): boolean {
      if (interactPressed) {
        interactPressed = false
        return true
      }
      return false
    },
    consumeJump(): boolean {
      if (jumpPressed) {
        jumpPressed = false
        return true
      }
      return false
    },
    consumeWave(): boolean {
      if (wavePressed) {
        wavePressed = false
        return true
      }
      return false
    },
    consumeLook(): LookInput {
      const out = { deltaYaw: lookYaw, deltaPitch: lookPitch, zoomDelta }
      lookYaw = 0
      lookPitch = 0
      zoomDelta = 0
      return out
    },
    lookHold(): { yaw: number; pitch: number } {
      let yaw = holdYaw
      let pitch = holdPitch
      if (keyTurnLeft) yaw -= 1
      if (keyTurnRight) yaw += 1
      if (keyLookUp) pitch -= 1
      if (keyLookDown) pitch += 1
      return {
        yaw: Math.max(-1, Math.min(1, yaw)),
        pitch: Math.max(-1, Math.min(1, pitch)),
      }
    },
    addLookHold(yaw: number, pitch: number): () => void {
      holdYaw += yaw
      holdPitch += pitch
      let released = false
      return () => {
        if (released) return
        released = true
        holdYaw -= yaw
        holdPitch -= pitch
      }
    },
    requestViewCycle(): void {
      viewCycle = true
    },
    consumeViewCycle(): boolean {
      if (!viewCycle) return false
      viewCycle = false
      return true
    },
    bindLookCanvas(canvas, isJoystickTarget, onTap): void {
      canvasEl = canvas
      joyCheck = isJoystickTarget
      tapHandler = onTap ?? null
      canvas.addEventListener('pointerdown', onPointerDown)
      canvas.addEventListener('pointermove', onPointerMove)
      canvas.addEventListener('pointerup', onPointerUp)
      canvas.addEventListener('pointercancel', onPointerUp)
      canvas.addEventListener('wheel', onWheel, { passive: false })
    },
    dispose(): void {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      if (canvasEl) {
        canvasEl.removeEventListener('pointerdown', onPointerDown)
        canvasEl.removeEventListener('pointermove', onPointerMove)
        canvasEl.removeEventListener('pointerup', onPointerUp)
        canvasEl.removeEventListener('pointercancel', onPointerUp)
        canvasEl.removeEventListener('wheel', onWheel)
      }
    },
  }
}

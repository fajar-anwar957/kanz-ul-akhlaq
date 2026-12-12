/** Tiny WebAudio reactions for Talking-Tom style taps. No asset files required. */

let ctx: AudioContext | null = null

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  } catch {
    return null
  }
}

function tone(
  frequency: number,
  duration: number,
  type: OscillatorType,
  gain = 0.12,
  slideTo?: number,
): void {
  const ac = audio()
  if (!ac) return
  const osc = ac.createOscillator()
  const g = ac.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(frequency, ac.currentTime)
  if (slideTo != null) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), ac.currentTime + duration)
  }
  g.gain.setValueAtTime(gain, ac.currentTime)
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + duration)
  osc.connect(g)
  g.connect(ac.destination)
  osc.start()
  osc.stop(ac.currentTime + duration + 0.02)
}

function noiseBurst(duration = 0.08, gain = 0.1): void {
  const ac = audio()
  if (!ac) return
  const len = Math.floor(ac.sampleRate * duration)
  const buffer = ac.createBuffer(1, len, ac.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len)
  const src = ac.createBufferSource()
  const g = ac.createGain()
  const filter = ac.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = 900
  src.buffer = buffer
  g.gain.value = gain
  src.connect(filter)
  filter.connect(g)
  g.connect(ac.destination)
  src.start()
}

export type CuteFx = 'slap' | 'giggle' | 'boing' | 'yay' | 'pop'

export function playCute(kind: CuteFx): void {
  if (kind === 'slap') {
    noiseBurst(0.06, 0.14)
    tone(220, 0.09, 'triangle', 0.08, 90)
    return
  }
  if (kind === 'giggle') {
    tone(660, 0.07, 'sine', 0.08, 880)
    window.setTimeout(() => tone(780, 0.07, 'sine', 0.07, 980), 70)
    window.setTimeout(() => tone(920, 0.08, 'sine', 0.06, 700), 140)
    return
  }
  if (kind === 'boing') {
    tone(180, 0.22, 'sine', 0.12, 520)
    return
  }
  if (kind === 'yay') {
    tone(523, 0.1, 'triangle', 0.09)
    window.setTimeout(() => tone(659, 0.1, 'triangle', 0.09), 90)
    window.setTimeout(() => tone(784, 0.14, 'triangle', 0.1), 180)
    return
  }
  tone(440, 0.05, 'square', 0.05, 660)
}

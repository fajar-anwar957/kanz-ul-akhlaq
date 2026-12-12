import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function crc32(buf) {
  let c = ~0
  for (const b of buf) {
    c ^= b
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return ~c >>> 0
}
function chunk(type, data) {
  const td = Buffer.concat([Buffer.from(type), data])
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function png(w, h, paint) {
  const rgba = Buffer.alloc(w * h * 4)
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const [r, g, b, a] = paint(x, y, w, h)
      const i = (y * w + x) * 4
      rgba[i] = r
      rgba[i + 1] = g
      rgba[i + 2] = b
      rgba[i + 3] = a
    }
  }
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y += 1) {
    raw[y * (w * 4 + 1)] = 0
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
function inside(x, y, cx, cy, rx, ry) {
  const dx = (x - cx) / rx
  const dy = (y - cy) / ry
  return dx * dx + dy * dy <= 1
}
function face(mood, kind) {
  return (x, y, w, h) => {
    const skin = kind === 'billu' ? [212, 166, 112, 255] : kind === 'mariyam' ? [244, 214, 184, 255] : [232, 196, 160, 255]
    const bg = [0, 0, 0, 0]
    const cx = w / 2
    const cy = h / 2
    if (kind === 'mariyam' && inside(x, y, cx, cy - 8, w * 0.46, h * 0.5)) return [124, 86, 168, 255]
    if (!inside(x, y, cx, cy, w * 0.42, h * 0.46)) return bg
    if (kind === 'billu' && y < h * 0.28 && (x < w * 0.32 || x > w * 0.68) && inside(x, y, x < w / 2 ? w * 0.28 : w * 0.72, h * 0.22, w * 0.16, h * 0.18)) {
      return [196, 146, 96, 255]
    }
    let eyeY = h * 0.46
    const smile = mood === 'sad' || mood === 'sleep' ? 1 : -1
    if (mood !== 'sleep' && (inside(x, y, w * 0.38, eyeY, 7, mood === 'think' ? 4 : 8) || inside(x, y, w * 0.62, eyeY, 7, 8))) {
      return [43, 32, 24, 255]
    }
    if (mood === 'sleep' && y > eyeY - 2 && y < eyeY + 3 && ((x > w * 0.32 && x < w * 0.44) || (x > w * 0.56 && x < w * 0.68))) {
      return [43, 32, 24, 255]
    }
    const mouthY = h * 0.66 + smile * ((x - cx) * (x - cx)) / 800
    if (Math.abs(y - mouthY) < 3 && x > w * 0.38 && x < w * 0.62) return [160, 64, 80, 255]
    if (mood === 'cheer' && inside(x, y, cx, h * 0.2, 10, 10)) return [246, 195, 67, 255]
    return skin
  }
}

const moods = ['idle', 'happy', 'cheer', 'talk', 'think', 'sad', 'sleep']
const portraitDir = path.join(root, 'public', 'portraits')
fs.mkdirSync(portraitDir, { recursive: true })
for (const kind of ['yusuf', 'mariyam', 'billu']) {
  for (const mood of moods) {
    fs.writeFileSync(path.join(portraitDir, `${kind}_${mood}.png`), png(128, 128, face(mood, kind)))
  }
}

function icon(size) {
  return png(size, size, (x, y, w, h) => {
    const dx = x - w / 2
    const dy = y - h / 2
    if (dx * dx + dy * dy > (w * 0.48) ** 2) return [239, 231, 255, 255]
    return face('happy', 'yusuf')(x, y, w, h).map((channel, index) => (index === 3 ? 255 : channel))
  })
}
const iconDir = path.join(root, 'public', 'icons')
fs.mkdirSync(iconDir, { recursive: true })
fs.writeFileSync(path.join(iconDir, 'icon-192.png'), icon(192))
fs.writeFileSync(path.join(iconDir, 'icon-512.png'), icon(512))

const scenes = {
  home_kitchen: ['#fff1d6', '#f6c343', '#e7a15a'],
  home_room: ['#efe7ff', '#c7b6ff', '#7c6bb5'],
  home_courtyard: ['#fff7e8', '#f3c98b', '#d98b5a'],
  garden: ['#e7ffe9', '#7dce82', '#3e8f4a'],
  farm: ['#f4ffe0', '#c6d86a', '#8aa33a'],
  classroom: ['#e7f3ff', '#8eb6e8', '#3b6ea5'],
  school_yard: ['#e9fff4', '#86d7a8', '#3f8f62'],
  masjid_courtyard: ['#f7f1e4', '#d8c7a1', '#8d7348'],
  street: ['#fff4ea', '#e7b89a', '#b pen'],
  park: ['#e8fff1', '#9ed67a', '#4d8a3c'],
  night_sky: ['#1b1440', '#3b2a6b', '#f6c343'],
}
scenes.street = ['#fff4ea', '#e7b89a', '#b56b45']
const sceneDir = path.join(root, 'public', 'scenes')
fs.mkdirSync(sceneDir, { recursive: true })
for (const [name, colors] of Object.entries(scenes)) {
  const [sky, mid, accent] = colors
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 480">
  <rect width="800" height="480" fill="${sky}"/>
  <circle cx="640" cy="90" r="46" fill="${accent}"/>
  <rect x="0" y="320" width="800" height="160" fill="${mid}"/>
  <rect x="80" y="180" width="180" height="150" rx="12" fill="#fff" stroke="#1F3A8A" stroke-width="6"/>
  <rect x="300" y="210" width="40" height="120" fill="${accent}"/>
  <circle cx="500" cy="250" r="70" fill="${accent}" opacity="0.85"/>
  <rect x="600" y="160" width="120" height="170" rx="8" fill="#fff" stroke="#1F3A8A" stroke-width="6"/>
  </svg>`
  fs.writeFileSync(path.join(sceneDir, `${name}_day.svg`), svg)
}

function wav(samples, rate = 22050) {
  const data = Buffer.alloc(samples.length * 2)
  samples.forEach((sample, index) => {
    const clamped = Math.max(-1, Math.min(1, sample))
    data.writeInt16LE(Math.round(clamped * 32767), index * 2)
  })
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(rate, 24)
  header.writeUInt32LE(rate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(data.length, 40)
  return Buffer.concat([header, data])
}
function tone(freq, ms, rate = 22050, slide = 0) {
  const n = Math.floor((rate * ms) / 1000)
  const out = []
  for (let i = 0; i < n; i += 1) {
    const t = i / rate
    const env = Math.min(1, i / 80) * Math.min(1, (n - i) / 200)
    const f = freq + slide * t
    out.push(Math.sin(2 * Math.PI * f * t) * 0.35 * env)
  }
  return out
}
const audioDir = path.join(root, 'public', 'audio')
fs.mkdirSync(audioDir, { recursive: true })
fs.writeFileSync(path.join(audioDir, 'tap.wav'), wav(tone(880, 70)))
fs.writeFileSync(path.join(audioDir, 'coin.wav'), wav([...tone(988, 90), ...tone(1318, 120)]))
fs.writeFileSync(path.join(audioDir, 'success.wav'), wav([...tone(523, 90), ...tone(659, 90), ...tone(784, 140)]))
fs.writeFileSync(path.join(audioDir, 'page.wav'), wav(tone(420, 80, 22050, -80)))
fs.writeFileSync(path.join(audioDir, 'meow.wav'), wav(tone(720, 280, 22050, -400)))
const notes = [262, 294, 330, 392, 330, 294, 262, 392]
const music = []
notes.forEach((note) => music.push(...tone(note, 450)))
fs.writeFileSync(path.join(audioDir, 'music.wav'), wav(music))

fs.writeFileSync(path.join(root, 'public', 'favicon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#EFE7FF"/><circle cx="32" cy="34" r="16" fill="#E8C4A0"/><circle cx="26" cy="32" r="2" fill="#2b2018"/><circle cx="38" cy="32" r="2" fill="#2b2018"/><path d="M26 40 Q32 46 38 40" stroke="#a04050" fill="none" stroke-width="2"/></svg>`)
fs.mkdirSync(path.join(root, 'public', 'models', 'anims'), { recursive: true })
console.log('assets ready')

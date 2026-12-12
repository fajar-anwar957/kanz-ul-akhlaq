#!/usr/bin/env node
/**
 * One-time wiring for Zuzu chat when app/src files are edited outside the agent sandbox.
 * Run from repo root: node app/scripts/apply-zuzu-chat.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = path.join(root, 'src')

function patch(file, pairs) {
  const p = path.join(src, file)
  let text = fs.readFileSync(p, 'utf8')
  let changed = false
  for (const [from, to] of pairs) {
    if (!text.includes(from)) {
      if (text.includes(to)) continue
      console.error(`Missing expected snippet in ${file}:`, from.slice(0, 60))
      process.exitCode = 1
      continue
    }
    text = text.replace(from, to)
    changed = true
  }
  if (changed) {
    fs.writeFileSync(p, text)
    console.log('patched', file)
  }
}

patch('state/zuzuCompanion.ts', [
  [
    "  flash: 'none' | 'good' | 'bad' | 'reward'\n  setSpeaking:",
    "  flash: 'none' | 'good' | 'bad' | 'reward'\n  chatOpen: boolean\n  setSpeaking:",
  ],
  [
    '  resetIdle: () => void\n}',
    "  resetIdle: () => void\n  openChat: () => void\n  closeChat: () => void\n  toggleChat: () => void\n}",
  ],
  [
    "  flash: 'none',\n\n  setSpeaking:",
    "  flash: 'none',\n  chatOpen: false,\n\n  openChat: () => set({ chatOpen: true }),\n  closeChat: () => set({ chatOpen: false }),\n  toggleChat: () => set({ chatOpen: !get().chatOpen }),\n\n  setSpeaking:",
  ],
])

patch('design/ZuzuCompanion.tsx', [
  [
    "import { haptic } from '../haptics'",
    "import { haptic } from '../haptics'\nimport { openZuzuChat } from '../lib/openZuzuChat'",
  ],
  [
    `          onTap={() => {
            play('tap')
            haptic(10)
            react('wave')
          }}`,
    "          onTap={() => openZuzuChat('wave')}",
  ],
])

patch('screens/home/Home.tsx', [
  [
    "import { useT } from '../../i18n'",
    "import { useT } from '../../i18n'\nimport { openZuzuChat } from '../../lib/openZuzuChat'",
  ],
  [
    "onClick={() => reactZuzu(selected ? 'point' : 'wave')}",
    "onClick={() => openZuzuChat(selected ? 'point' : 'wave')}",
  ],
  [
    "onTap={() => reactZuzu(selected ? 'point' : 'wave')}",
    "onTap={() => openZuzuChat(selected ? 'point' : 'wave')}",
  ],
])

patch('screens/world/Location.tsx', [
  [
    "import { haptic } from '../../haptics'",
    "import { haptic } from '../../haptics'\nimport { openZuzuChat } from '../../lib/openZuzuChat'",
  ],
  ["onTap={() => reactZuzu('wave')}", "onTap={() => openZuzuChat('wave')}"],
])

patch('main.tsx', [
  [
    "import './index.css'",
    "import './index.css'\nimport './zuzuChatInit'",
  ],
])

const mergeConfigPath = path.join(root, 'vite.zuzu.mts')
if (!fs.existsSync(mergeConfigPath)) {
  fs.writeFileSync(
    mergeConfigPath,
    `import base from './vite.config'
import { mergeConfig } from 'vite'
import { zuzuChatDevPlugin } from './vite.config.zuzu-chat'

export default mergeConfig(base, {
  plugins: [zuzuChatDevPlugin()],
})
`,
  )
  console.log('wrote vite.zuzu.mts')
}

patch('App.tsx', [
  [
    "import { ZuzuCompanion } from './design/ZuzuCompanion'",
    "import { ZuzuCompanion } from './design/ZuzuCompanion'\nimport { ZuzuChatTab } from './design/ZuzuChatTab'",
  ],
  ['<ZuzuCompanion />', '<ZuzuCompanion />\n        <ZuzuChatTab />'],
])

const cssPath = path.join(src, 'index.css')
const cssMarker = '.zuzu-chat-backdrop'
if (!fs.readFileSync(cssPath, 'utf8').includes(cssMarker)) {
  fs.appendFileSync(cssPath, fs.readFileSync(path.join(src, 'index.zuzu-chat.css'), 'utf8'))
  console.log('appended zuzu-chat styles to index.css')
}

const vitePath = path.join(root, 'vite.config.ts')
let vite = fs.readFileSync(vitePath, 'utf8')
if (!vite.includes('zuzuChatDevPlugin')) {
  vite = vite.replace(
    "import { VitePWA } from 'vite-plugin-pwa'",
    "import { VitePWA } from 'vite-plugin-pwa'\nimport { zuzuChatDevPlugin } from './vite.config.zuzu-chat'",
  )
  vite = vite.replace('plugins: [\n    serveRootModels(),', 'plugins: [\n    zuzuChatDevPlugin(),\n    serveRootModels(),')
  fs.writeFileSync(vitePath, vite)
  console.log('patched vite.config.ts')
}

console.log('Done. Prefer zuzuCompanion chatOpen after patch; tap wire + sheet remain as fallback.')
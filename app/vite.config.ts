import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { zuzuChatDevPlugin } from './vite.config.zuzu-chat'

const appRoot = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(appRoot, '..')

/** Explore scenes. Copied into dist on build; dev streams them from the repo. */
const WORLD_FILES = [
  'mosque/exterior.glb',
  'mosque/interior.glb',
  'home/exterior.glb',
  'home/living_room.glb',
  'school/exterior.glb',
  'kitchen/interior.glb',
  'city/exterior.glb',
]

function contentType(file: string): string {
  switch (path.extname(file).toLowerCase()) {
    case '.glb':
      return 'model/gltf-binary'
    case '.gltf':
      return 'model/gltf+json'
    case '.json':
      return 'application/json'
    case '.png':
      return 'image/png'
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg'
    case '.webp':
      return 'image/webp'
    default:
      return 'application/octet-stream'
  }
}

function resolveInside(root: string, rel: string): string | null {
  if (!rel || rel.includes('\0')) return null
  const parts = rel.split(/[\\/]/).filter(Boolean)
  if (parts.some((part) => part === '..')) return null
  const full = path.resolve(root, ...parts)
  const base = path.resolve(root)
  if (full !== base && !full.startsWith(base + path.sep)) return null
  return full
}

function sendFile(file: string, res: import('node:http').ServerResponse): boolean {
  if (!fs.existsSync(file)) return false
  const stat = fs.statSync(file)
  if (!stat.isFile()) return false
  res.statusCode = 200
  res.setHeader('Content-Type', contentType(file))
  res.setHeader('Content-Length', stat.size)
  fs.createReadStream(file).pipe(res)
  return true
}

function serveRootModels(): Plugin {
  const appModels = path.join(appRoot, 'public/models')
  const repoModels = path.join(repoRoot, 'public/models')
  return {
    name: 'serve-root-character-models',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0] ?? ''
        if (!url.startsWith('/models/') || !url.toLowerCase().endsWith('.glb')) {
          next()
          return
        }
        const name = path.basename(url)
        const local = path.join(appModels, name)
        const shared = path.join(repoModels, name)
        if (fs.existsSync(local) || !fs.existsSync(shared)) {
          next()
          return
        }
        if (!sendFile(shared, res)) next()
      })
    },
  }
}

function serveRootWorlds(): Plugin {
  const repoWorlds = path.join(repoRoot, 'public/worlds')
  const appWorlds = path.join(appRoot, 'public/worlds')
  let outDir = path.resolve(appRoot, 'dist')

  const copyWorlds = () => {
    for (const rel of WORLD_FILES) {
      const from = resolveInside(repoWorlds, rel)
      if (!from || !fs.existsSync(from)) continue
      const to = path.join(outDir, 'worlds', rel)
      fs.mkdirSync(path.dirname(to), { recursive: true })
      fs.copyFileSync(from, to)
    }
  }

  const handler = (req: { url?: string }, res: import('node:http').ServerResponse, next: () => void) => {
    const raw = (req.url ?? '').split('?')[0] ?? ''
    let url = raw
    try {
      url = decodeURIComponent(raw)
    } catch {
      next()
      return
    }
    if (!url.startsWith('/worlds/')) {
      next()
      return
    }
    const rel = url.slice('/worlds/'.length)
    const local = resolveInside(appWorlds, rel)
    if (local && fs.existsSync(local) && fs.statSync(local).isFile()) {
      next()
      return
    }
    const shared = resolveInside(repoWorlds, rel)
    if (!shared) {
      res.statusCode = 400
      res.end('Bad path')
      return
    }
    if (!sendFile(shared, res)) {
      res.statusCode = 404
      res.setHeader('Content-Type', 'text/plain')
      res.end('Not found')
    }
  }

  return {
    name: 'serve-root-worlds',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    configureServer(server) {
      server.middlewares.use(handler)
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler)
    },
    writeBundle() {
      copyWorlds()
    },
    closeBundle() {
      copyWorlds()
    },
  }
}

export default defineConfig({
  plugins: [
    zuzuChatDevPlugin(),
    serveRootModels(),
    serveRootWorlds(),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons/*.png', 'portraits/*.png', 'audio/*.wav', 'scenes/*.svg'],
      manifest: {
        name: 'Kanz AI',
        short_name: 'Kanz AI',
        description: 'A kind daily plan for children, with Yusuf, Mariyam and Billu.',
        theme_color: '#3B2A6B',
        background_color: '#EFE7FF',
        display: 'standalone',
        start_url: '/',
        lang: 'en',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        globPatterns: ['**/*.{js,css,html,svg,png,json,woff,woff2,wav,glb}'],
        maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
      },
      devOptions: { enabled: false },
    }),
  ],
  server: {
    port: 5180,
    strictPort: true,
    host: true,
    fs: {
      allow: [repoRoot, appRoot],
    },
    proxy: {
      '/agent-api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
        rewrite: (requestPath) => requestPath.replace(/^\/agent-api/, ''),
      },
    },
  },
  preview: { port: 5180, strictPort: true },
})

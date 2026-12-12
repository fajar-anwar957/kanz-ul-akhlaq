import { resolve } from 'path'
import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    port: 5173,
    open: false,
    proxy: {
      // Same-origin agent calls — avoids CORS and wrong-port confusion
      '/agent-api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/agent-api/, ''),
      },
    },
    watch: {
      // OneDrive can lock new media files and crash Vite's native watcher (EBUSY)
      usePolling: true,
      interval: 1000,
    },
  },
  publicDir: 'public',
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        review: resolve(__dirname, 'review.html'),
        parent: resolve(__dirname, 'parent.html'),
        progress: resolve(__dirname, 'progress.html'),
      },
    },
  },
})

import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    port: 5173,
    open: true,
    watch: {
      // OneDrive can lock new media files and crash Vite's native watcher (EBUSY)
      usePolling: true,
      interval: 1000,
    },
  },
  publicDir: 'public',
})

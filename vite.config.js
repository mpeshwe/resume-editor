import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    watch: {
      // Use polling to avoid inotify watcher limits (ENOSPC).
      usePolling: true,
      interval: 100,
    },
  },
})

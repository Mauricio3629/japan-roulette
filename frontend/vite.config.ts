import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@shared': fileURLToPath(new URL('../shared', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    fs: { allow: ['..'] },
    // Dev convenience: /api -> local FastAPI, so no CORS dance while developing.
    proxy: { '/api': 'http://localhost:8000' },
  },
  build: { sourcemap: false, target: 'es2022' },
  test: { include: ['src/**/*.test.ts'] },
})

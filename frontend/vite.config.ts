import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Host d'origine conservé (pas de changeOrigin) : le backend le compare à Origin
const backend = process.env.HARMONY_BACKEND_URL ?? 'http://localhost:5000'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    proxy: {
      // `^/api/` et non `/api` : sinon /api-docs et /api-keys partent au serveur
      '^/api/': {
        // Port 5000 pris par AirPlay sur macOS : HARMONY_BACKEND_URL=http://127.0.0.1:5050
        target: backend,
        ws: true,
      },
      '^/ws/': {
        target: backend,
        ws: true,
      },
      '/metrics': { target: backend },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom'],
          flow: ['@xyflow/react'],
          charts: ['recharts'],
        },
      },
    },
  },
})

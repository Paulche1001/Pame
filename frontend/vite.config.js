import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), {
    name: 'pame-local-invites',
    apply: 'serve',
    transformIndexHtml(_, { server }) {
      // An invitation scanned on a phone must point back to the dev machine.
      const local = server?.resolvedUrls?.network.find(url =>
        /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(new URL(url).hostname))
      if (local) return [{ tag: 'meta', attrs: { name: 'pame-lan-url', content: local } }]
    },
  }],
  server: {
    host: true,        // Hört auf allen Interfaces (0.0.0.0)
    port: 5173,        // optional: fester Port
    strictPort: true,  // verhindert, dass Vite automatisch einen anderen Port nimmt
  },
})

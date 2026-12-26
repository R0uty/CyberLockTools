import { defineConfig } from 'vite'

// Bundles the server with the vault rules it shares with the app: `npm run build:server`.
export default defineConfig({
  publicDir: false,
  ssr: { noExternal: true },
  build: { ssr: 'deploy/server.js', outDir: 'dist-server', target: 'node22', emptyOutDir: true },
})

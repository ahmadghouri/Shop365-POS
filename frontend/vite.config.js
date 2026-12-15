import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

// Same-origin proxy in development so the refresh cookie (SameSite=Strict)
// works without cross-site cookie configuration.
const apiProxyTarget = process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:5050';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Caches the app shell so the till opens offline (its data is in IndexedDB). Off in development.
    VitePWA({
      registerType: 'autoUpdate',
      // main.jsx registers the service worker.
      injectRegister: false,
      manifest: {
        name: 'Grocery POS',
        short_name: 'Grocery POS',
        description: 'Point of sale for a grocery shop.',
        theme_color: '#18181b',
        background_color: '#ffffff',
        display: 'standalone',
        icons: [{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' }],
      },
      workbox: {
        // autoUpdate: a new version takes over at once (set by hand because main.jsx registers).
        skipWaiting: true,
        clientsClaim: true,
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
  resolve: {
    alias: { '@': path.resolve(rootDir, 'src') },
  },
  server: {
    // If 5173 is busy, Vite uses the next free port. The API trusts any
    // localhost origin outside production, so auth keeps working.
    port: 5173,
    proxy: {
      '/api': { target: apiProxyTarget, changeOrigin: false },
    },
  },
  build: {
    sourcemap: false,
  },
});

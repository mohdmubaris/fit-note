/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './',
  plugins: [
    react(),
    // The website installs as an app and works offline. The service worker is only
    // registered on the web (see src/main.tsx) — not inside the phone or Windows apps.
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      includeAssets: ['icon.svg', 'apple-touch-icon.png', 'tones/*.wav'],
      manifest: {
        name: 'Fit Note',
        short_name: 'Fit Note',
        description: 'Fitness & gym tracker. Free, private, no ads.',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#000000',
        theme_color: '#000000',
        categories: ['health', 'fitness', 'sports'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Start workout', url: './?action=start', icons: [{ src: 'icon-192.png', sizes: '192x192' }] },
          { name: 'Add water', url: './?action=water:250', icons: [{ src: 'icon-192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,wav,woff2}'],
        // the owner's admin page is not part of the offline app
        globIgnores: ['admin.html', 'assets/admin-*'],
        navigateFallback: 'index.html',
        // exercise photos are fetched when first seen, then kept for offline use
        runtimeCaching: [{ urlPattern: /\/exercises\/.*\.webp$/, handler: 'CacheFirst', options: { cacheName: 'exercise-media', expiration: { maxEntries: 400 } } }],
        navigateFallbackDenylist: [/\/admin(\.html)?$/, /\/(privacy|terms|support)(\.html)?$/],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  // host: true = also reachable from a phone on the same Wi-Fi (http://<this PC's address>:5183)
  server: { port: 5183, strictPort: true, host: true },
  preview: { host: true },
  build: {
    chunkSizeWarningLimit: 900,
    // two pages: the app (index.html) and the owner's admin panel (admin.html)
    rollupOptions: { input: { main: 'index.html', admin: 'admin.html' } },
  },
  test: {
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
    include: ['tests/**/*.test.ts'],
  },
})

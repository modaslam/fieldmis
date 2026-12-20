/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { resolveProject } from '../config/project'

// The app name in the manifest comes from the project configuration file that
// FIELDMIS_CONFIG names (a name such as clinic, or a path; feeding when unset).
// Icons are app/public/icons/icon-192.png and icon-512.png: replace them per client.
const projectName: string = JSON.parse(readFileSync(resolveProject().configPath, 'utf8')).name
// FIELDMIS_NATIVE=1 builds the copy bundled into the store app (scripts/
// build-android.ts): no service worker there, the store updates the app.
const native = process.env.FIELDMIS_NATIVE === '1'
// The app's version, sent with each push for the server's version check.
const appVersion: string = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version

export default defineConfig({
  define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(appVersion) },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      disable: native,
      // The user decides when to update, so a form is never reloaded away.
      registerType: 'prompt',
      manifest: {
        name: projectName,
        short_name: projectName,
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#0f766e',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,ico,webmanifest}'],
        navigateFallback: '/index.html',
      },
    }),
  ],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
})

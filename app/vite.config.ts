/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs'
import { dirname, extname, resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { resolveProject } from '../config/project'
import { brandCss, DEFAULT_ACCENT } from '../config/brand'

// The app name in the manifest comes from the project configuration file that
// FIELDMIS_CONFIG names (a name such as clinic, or a path; feeding when unset).
// Icons are app/public/icons/icon-192.png and icon-512.png: replace them per client.
const projectConfig = JSON.parse(readFileSync(resolveProject().configPath, 'utf8'))
const projectName: string = projectConfig.brand?.name ?? projectConfig.name
// The accent becomes CSS variables in the page; a weak-contrast accent stops the build here.
// The programme name and the optional mark reach the sign-in screen and the shell.
const logoMime: Record<string, string> = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }
const logoPath: string | undefined = projectConfig.brand?.logo
  ? resolve(dirname(resolveProject().configPath), projectConfig.brand.logo) : undefined
const logoUrl = logoPath
  ? `data:${logoMime[extname(logoPath).toLowerCase()] ?? 'application/octet-stream'};base64,${readFileSync(logoPath).toString('base64')}`
  : ''
const accent: string = projectConfig.brand?.accent ?? DEFAULT_ACCENT
const brandStyle = brandCss(accent)
// FIELDMIS_NATIVE=1 builds the copy bundled into the store app (scripts/
// build-android.ts): no service worker there, the store updates the app.
const native = process.env.FIELDMIS_NATIVE === '1'
// The app's version, sent with each push for the server's version check.
const appVersion: string = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version

export default defineConfig({
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(appVersion),
    'import.meta.env.VITE_BRAND_NAME': JSON.stringify(projectName),
    'import.meta.env.VITE_BRAND_LOGO': JSON.stringify(logoUrl),
  },
  plugins: [
    {
      name: 'brand-accent',
      transformIndexHtml: () => [{ tag: 'style', children: brandStyle, injectTo: 'head-prepend' as const }],
    },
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
        background_color: '#fbfbfa',
        theme_color: accent,
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,ico,webmanifest,woff2}'],
        navigateFallback: '/index.html',
      },
    }),
  ],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
})

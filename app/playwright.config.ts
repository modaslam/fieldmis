import { execSync } from 'node:child_process'
import { resolve } from 'node:path'
import { defineConfig } from '@playwright/test'

// Demo logins are written to the repository's .env.local by the seed script.
try { process.loadEnvFile(resolve(import.meta.dirname, '../.env.local')) } catch { /* optional */ }

function anonKey(): string {
  if (process.env.VITE_SUPABASE_ANON_KEY) return process.env.VITE_SUPABASE_ANON_KEY
  const out = execSync('npx supabase status -o env', { cwd: resolve(import.meta.dirname, '..'), encoding: 'utf8' })
  return /^ANON_KEY="?([^"\r\n]+)"?/m.exec(out)?.[1] ?? ''
}

const PORT = 4173
// The test files read the same key to query the server as a demo user.
process.env.VITE_SUPABASE_ANON_KEY = anonKey()

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  reporter: process.env.CI ? 'line' : 'list',
  use: { baseURL: `http://127.0.0.1:${PORT}`, serviceWorkers: 'allow' },
  // The service worker only exists in a production build, so test the built app.
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}`,
    // Always build fresh: an old server would not have the test hook.
    reuseExistingServer: false,
    timeout: 120_000,
    env: { VITE_SUPABASE_URL: 'http://127.0.0.1:54321', VITE_SUPABASE_ANON_KEY: process.env.VITE_SUPABASE_ANON_KEY, VITE_E2E: '1' },
  },
})

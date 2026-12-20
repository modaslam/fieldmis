import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

// Only the whole-app run writes pictures (to docs/design/screens/final). Every other spec
// writes none unless E2E_SHOTS=1 is set, and then goes to docs/design/screens/<task id>.
export const SHOTS_ON = process.env.E2E_SHOTS === '1'

/** The folder a spec's pictures go to, or null when pictures are off. */
export function shotsDir(taskId: string): string | null {
  return SHOTS_ON ? resolve(import.meta.dirname, '../../docs/design/screens', taskId) : null
}

/** Make the folder (when pictures are on). */
export function prepareShots(dir: string | null) {
  if (dir) mkdirSync(dir, { recursive: true })
}

/** The `path` option for page.screenshot: the file in the folder, or nothing when pictures are off. */
export function shotTo(dir: string | null, file: string): { path?: string } {
  return dir ? { path: `${dir}/${file}` } : {}
}

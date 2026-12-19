// Which project configuration this run uses, and its demo data.
//
// FIELDMIS_CONFIG picks it, for the config loader, the demo seed, the app
// build (the manifest's name), the end-to-end tests and the function tests:
//   unset           feeding: config/feeding.example.json
//   a name          clinic:  config/clinic.example.json, or config/clinic.json
//   a path          path/to/acme.json
// The demo data sits next to the configuration file: <name>.demo.json
// (feeding.demo.json for feeding.example.json, acme.demo.json for acme.json).
//
// No imports beyond node, and no import.meta: the app (vite, Playwright), the
// seed scripts and the function tests each load this file with their own
// tools, some as an ES module and some as CommonJS.
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, resolve } from 'node:path'

/** The repository root: the nearest folder at or above the working directory holding config/config.schema.json. */
function findRoot(): string {
  for (let dir = process.cwd(); ; dir = dirname(dir)) {
    if (existsSync(resolve(dir, 'config', 'config.schema.json'))) return dir
    if (dirname(dir) === dir) throw new Error(`No config/config.schema.json at or above ${process.cwd()}: run from inside the repository`)
  }
}

export const ROOT = findRoot()
const CONFIG_DIR = resolve(ROOT, 'config')

export interface Project {
  /** Short name: feeding, clinic, or the file's own name. */
  name: string
  configPath: string
  demoPath: string
}

export function resolveProject(value: string | undefined = process.env.FIELDMIS_CONFIG): Project {
  const v = (value ?? '').trim() || 'feeding'
  let configPath: string
  if (v.endsWith('.json') || v.includes('/') || v.includes('\\')) {
    configPath = isAbsolute(v) ? v : resolve(process.cwd(), v)
  } else {
    const example = resolve(CONFIG_DIR, `${v}.example.json`)
    configPath = existsSync(example) ? example : resolve(CONFIG_DIR, `${v}.json`)
  }
  if (!existsSync(configPath)) throw new Error(`FIELDMIS_CONFIG=${v}: no configuration file at ${configPath}`)
  const name = basename(configPath).replace(/\.example\.json$|\.json$/, '')
  return { name, configPath, demoPath: resolve(dirname(configPath), `${name}.demo.json`) }
}

// ---------------------------------------------------------------- demo data

/** A place in the demo tree. `key` names it in this file and seeds its id. */
export interface DemoPlace {
  key: string
  type: string
  parent: string | null
  name: string
  code?: string | null
  timezone?: string
  currency_code?: string
  locale?: string
  working_weekdays?: number[]
}

/**
 * The demo users. `persona` is what the tests call them by, the same in every
 * project: field (enters the day), field2 (the same, in the second top-level
 * place with another language, currency and time zone), viewer (read only at a
 * counted place; optional), manager (watches part of the tree), admin.
 */
export type Persona = 'field' | 'field2' | 'viewer' | 'manager' | 'admin'
export const PERSONAS: Persona[] = ['field', 'field2', 'viewer', 'manager', 'admin']

export interface DemoUser { persona: Persona; login: string; name: string; role: string; places: string[] }

/** What the end-to-end tests pick from the demo data. Names, not ids. */
export interface DemoE2E {
  /** A daily-reporting place beside the field user's, which the field user does not reach. */
  other_reporting_place: string
  /** Category key with at least two items, priced in both top-level places. */
  category: string
  /** Item the field user records as used and received. */
  usage_item: string
  /** Item the manager adjusts. */
  adjust_item: string
  /** Category key and unit code for the item the admin adds. */
  new_item: { category: string; unit: string }
  /** The manager's place, a place they do not reach, and names under it that must not show. */
  dashboard: { mine: string; other: string; other_places: string[] }
  /** How the second top-level place's currency is written in its own language (a regular expression). */
  second_currency_shown: string
}

export interface Demo {
  valid_from: string
  places: DemoPlace[]
  links: { from: string; to: string }[]
  targets: { place: string; key: string; value: number }[]
  items: { name: string; category: string; unit: string; prices: Record<string, number> }[]
  users: DemoUser[]
  e2e: DemoE2E
}

export function readDemo(project: Project = resolveProject()): Demo {
  if (!existsSync(project.demoPath)) throw new Error(`${project.name}: no demo data at ${project.demoPath}`)
  const demo = JSON.parse(readFileSync(project.demoPath, 'utf8')) as Demo
  const keys = new Set(demo.places.map((p) => p.key))
  const problems: string[] = []
  if (keys.size !== demo.places.length) problems.push('places: duplicate key')
  for (const p of demo.places) if (p.parent !== null && !keys.has(p.parent)) problems.push(`place ${p.key}: unknown parent ${p.parent}`)
  for (const l of demo.links) for (const k of [l.from, l.to]) if (!keys.has(k)) problems.push(`link: unknown place ${k}`)
  for (const t of demo.targets) if (!keys.has(t.place)) problems.push(`target: unknown place ${t.place}`)
  for (const i of demo.items) for (const k of Object.keys(i.prices)) if (!keys.has(k)) problems.push(`item ${i.name}: price at unknown place ${k}`)
  for (const u of demo.users) {
    if (!PERSONAS.includes(u.persona)) problems.push(`user ${u.login}: unknown persona ${u.persona}`)
    for (const k of u.places) if (!keys.has(k)) problems.push(`user ${u.login}: unknown place ${k}`)
  }
  for (const p of ['field', 'field2', 'manager', 'admin'] as Persona[])
    if (!demo.users.some((u) => u.persona === p)) problems.push(`users: no ${p}`)
  if (problems.length) throw new Error(`${project.demoPath}:\n${problems.map((x) => `  ${x}`).join('\n')}`)
  return demo
}

/** The demo place a persona is assigned at first, by name. */
export function personaPlace(demo: Demo, persona: Persona): DemoPlace {
  const user = demo.users.find((u) => u.persona === persona)
  if (!user) throw new Error(`no ${persona} in the demo data`)
  return demo.places.find((p) => p.key === user.places[0])!
}

/** The top-level demo place above a place. */
export function topOf(demo: Demo, place: DemoPlace): DemoPlace {
  let cur = place
  while (cur.parent !== null) cur = demo.places.find((p) => p.key === cur.parent)!
  return cur
}

/** Environment variables the demo seed writes a persona's login to. */
export const loginVars = (persona: Persona) => ({
  email: `DEMO_${persona.toUpperCase()}_EMAIL`,
  password: `DEMO_${persona.toUpperCase()}_PASSWORD`,
})

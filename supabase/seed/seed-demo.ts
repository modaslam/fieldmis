// Demo data for the project FIELDMIS_CONFIG names (feeding when unset): the
// places, supply links, targets, items with prices and one user per persona,
// all read from the project's demo file (config/<name>.demo.json). Nothing
// here knows which programme it is loading. Safe to run again.
// Passwords are written only to .env.local at the repository root (git-ignored),
// under the persona's name (DEMO_FIELD_EMAIL, DEMO_FIELD_PASSWORD, ...), with
// DEMO_PROJECT naming the project they belong to.
//
//   npx tsx supabase/seed/seed-demo.ts
//   FIELDMIS_CONFIG=clinic npx tsx supabase/seed/seed-demo.ts
import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { SupabaseClient } from '@supabase/supabase-js'
import { PERSONAS, loginVars, readDemo, resolveProject, type Demo, type DemoPlace, type Persona } from '../../config/project.ts'
import { ROOT, adminClient, connection, isLocalUrl, readEnvFile, setEnvVars, stableId, upsertChanged } from './lib.ts'

type Row = Record<string, unknown>

const ENV_FILE = resolve(ROOT, '.env.local')

const id = (key: string) => stableId(key)

// ---- places ---------------------------------------------------------------

/** Depth of each place from the top, so parents are written before children. */
function depthOf(demo: Demo): Map<string, number> {
  const byKey = new Map(demo.places.map((p) => [p.key, p]))
  const depth = new Map<string, number>()
  const walk = (p: DemoPlace, seen: Set<string>): number => {
    if (depth.has(p.key)) return depth.get(p.key)!
    if (seen.has(p.key)) throw new Error(`place ${p.key}: cycle in parent`)
    seen.add(p.key)
    const d = p.parent === null ? 0 : walk(byKey.get(p.parent)!, seen) + 1
    depth.set(p.key, d)
    return d
  }
  for (const p of demo.places) walk(p, new Set())
  return depth
}

export function demoPlaces(demo: Demo): { levels: Row[][]; links: Row[]; targets: Row[] } {
  const depth = depthOf(demo)
  const levels: Row[][] = []
  for (const p of demo.places) {
    const row: Row = { id: id(p.key), type_key: p.type, parent_id: p.parent === null ? null : id(p.parent), name: p.name, code: p.code ?? null }
    for (const f of ['timezone', 'currency_code', 'locale', 'working_weekdays'] as const) if (p[f] !== undefined) row[f] = p[f]
    ;(levels[depth.get(p.key)!] ??= []).push(row)
  }
  const name = (key: string) => demo.places.find((p) => p.key === key)!.name
  const links = demo.links.map((l) => ({
    id: id(`link:${name(l.from)}:${name(l.to)}`), kind: 'supplies', from_place_id: id(l.from), to_place_id: id(l.to), valid_from: demo.valid_from, valid_to: null,
  }))
  const targets = demo.targets.map((t) => ({
    id: id(`target:${id(t.place)}`), place_id: id(t.place), target_key: t.key, value: t.value, valid_from: demo.valid_from, valid_to: null,
  }))
  return { levels: levels.filter(Boolean), links, targets }
}

/** The currency of a place: its own, or the nearest one set above it. */
function currencyAt(demo: Demo, key: string): string {
  for (let p = demo.places.find((x) => x.key === key); p; p = demo.places.find((x) => x.key === p!.parent)) {
    if (p.currency_code) return p.currency_code
    if (p.parent === null) break
  }
  throw new Error(`place ${key}: no currency at or above it`)
}

// ---- items ----------------------------------------------------------------

/**
 * Items and their prices, in the currency of the place each price is set at.
 * The first price of an item is `price:<item>`, the others `price:<item>:<place
 * key>`: the ids the feeding demo has always had.
 */
export function demoItems(demo: Demo, categoryIds: Map<string, string>): { items: Row[]; prices: Row[] } {
  const items: Row[] = []
  const prices: Row[] = []
  for (const it of demo.items) {
    const categoryId = categoryIds.get(it.category)
    if (!categoryId) throw new Error(`demo item ${it.name}: category ${it.category} is not loaded (run the config loader first)`)
    items.push({ id: id(`item:${it.name}`), category_id: categoryId, name: it.name, uom_code: it.unit, active: true })
    Object.entries(it.prices).forEach(([placeKey, price], i) => {
      prices.push({
        id: id(i === 0 ? `price:${it.name}` : `price:${it.name}:${placeKey}`), item_id: id(`item:${it.name}`), place_id: id(placeKey),
        price, currency_code: currencyAt(demo, placeKey), valid_from: demo.valid_from, valid_to: null,
      })
    })
  }
  return { items, prices }
}

// ---- users ----------------------------------------------------------------

export const demoEmail = (login: string) => `${login}@users.invalid`

async function ensureUsers(db: SupabaseClient, demo: Demo, project: string, log: (m: string) => void): Promise<Map<Persona, string>> {
  const { data, error } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 })
  if (error) throw new Error(`listUsers: ${error.message}`)
  const existing = new Map(data.users.map((u) => [u.email, u.id]))
  const env = readEnvFile(ENV_FILE)
  const ids = new Map<Persona, string>()
  const changed: Record<string, string> = { DEMO_PROJECT: project }
  for (const u of demo.users) {
    const email = demoEmail(u.login)
    const vars = loginVars(u.persona)
    const known = existing.get(email)
    if (known && env[vars.email] === email && env[vars.password]) { ids.set(u.persona, known); continue }
    const password = randomBytes(12).toString('base64url')
    if (known) {
      const { error: e } = await db.auth.admin.updateUserById(known, { password })
      if (e) throw new Error(`${email}: ${e.message}`)
      ids.set(u.persona, known)
      log(`user ${email}: password reset (no saved password for ${u.persona} in .env.local)`)
    } else {
      const { data: created, error: e } = await db.auth.admin.createUser({ email, password, email_confirm: true })
      if (e || !created.user) throw new Error(`${email}: ${e?.message}`)
      ids.set(u.persona, created.user.id)
      log(`user ${email}: created`)
    }
    changed[vars.password] = password
    changed[vars.email] = email
  }
  // A persona this project has no user for must not keep another project's login.
  for (const p of PERSONAS) if (!demo.users.some((u) => u.persona === p) && env[loginVars(p).email]) {
    changed[loginVars(p).email] = ''
    changed[loginVars(p).password] = ''
  }
  setEnvVars(ENV_FILE, changed)
  return ids
}

// ---- main -----------------------------------------------------------------

export async function seedDemo(db: SupabaseClient, log: (m: string) => void = console.log): Promise<void> {
  const project = resolveProject()
  const demo = readDemo(project)
  log(`demo data: ${project.demoPath}`)
  const { levels, links, targets } = demoPlaces(demo)
  let n = 0
  for (const level of levels) n += await upsertChanged(db, 'place', ['id'], level)
  log(`place: ${n} written`)
  log(`place_link: ${await upsertChanged(db, 'place_link', ['id'], links)} written`)
  log(`place_target: ${await upsertChanged(db, 'place_target', ['id'], targets)} written`)

  const { data: cats, error: cerr } = await db.from('item_category').select('id, key')
  if (cerr) log(`item: skipped (${cerr.message})`)
  else {
    const { items, prices } = demoItems(demo, new Map((cats ?? []).map((c) => [c.key as string, c.id as string])))
    log(`item: ${await upsertChanged(db, 'item', ['id'], items)} written`)
    log(`item_price: ${await upsertChanged(db, 'item_price', ['id'], prices)} written`)
  }

  const userIds = await ensureUsers(db, demo, project.name, log)
  const profiles = demo.users.map((u) => ({ id: userIds.get(u.persona)!, full_name: u.name, active: true }))
  log(`profile: ${await upsertChanged(db, 'profile', ['id'], profiles)} written`)
  // The first place of a user is `assignment:<login>`, others `assignment:<login>:<place key>`.
  // An admin of the whole programme is assigned at every top-level place: can_everywhere() wants that.
  const assignments = demo.users.flatMap((u) => u.places.map((place, i) => ({
    id: id(i === 0 ? `assignment:${u.login}` : `assignment:${u.login}:${place}`), user_id: userIds.get(u.persona)!, role_key: u.role, place_id: id(place),
  })))
  log(`assignment: ${await upsertChanged(db, 'assignment', ['id'], assignments)} written`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // Demo users include an admin with a password on this machine: never put
  // them in a real project by accident.
  const { url } = connection()
  if (!isLocalUrl(url) && !process.argv.includes('--allow-remote')) {
    console.error(`Refusing to write demo data to ${new URL(url).host}: not a local stack. ` +
      'Pass --allow-remote if this really is a throwaway project.')
    process.exit(1)
  }
  seedDemo(adminClient()).catch((e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  })
}

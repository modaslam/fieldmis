// Demo data: one country, 2 regions, 3 kitchens, 6 schools with 3 classes each,
// enrolment figures, supply links, and one user per role. A second country
// (another language, currency and time zone: French, CFP franc, Tahiti time)
// has one region, one kitchen, one school with 2 classes and its own head chef.
// Safe to run again.
// Passwords are written only to .env.local at the repository root (git-ignored).
//
//   npx tsx supabase/seed/seed-demo.ts
import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ROOT, adminClient, connection, isLocalUrl, readEnvFile, setEnvVars, stableId, upsertChanged } from './lib.ts'

type Row = Record<string, unknown>

const ENV_FILE = resolve(ROOT, '.env.local')
const FROM = '2026-01-01'

const id = (name: string) => stableId(name)

// ---- items ----------------------------------------------------------------

// About 20 items across the three categories, with a country-level price from FROM.
// [name, category key, unit code, price in the country's currency]
const DEMO_ITEMS: [string, string, string, number][] = [
  ['Tomatoes', 'veggies', 'kg', 90], ['Onions', 'veggies', 'kg', 80], ['Cabbage', 'veggies', 'kg', 45],
  ['Kale', 'veggies', 'kg', 60], ['Carrots', 'veggies', 'kg', 75], ['Potatoes', 'veggies', 'kg', 55],
  ['Spinach', 'veggies', 'kg', 70], ['Green peppers', 'veggies', 'kg', 120],
  ['Charcoal', 'charcoal', 'bag', 1500], ['Charcoal briquettes', 'charcoal', 'bag', 1800], ['Firewood', 'charcoal', 'bag', 600],
  ['Rice', 'dry_stock', 'kg', 140], ['Maize flour', 'dry_stock', 'kg', 110], ['Beans', 'dry_stock', 'kg', 160],
  ['Cooking oil', 'dry_stock', 'l', 320], ['Salt', 'dry_stock', 'kg', 50], ['Sugar', 'dry_stock', 'kg', 150],
  ['Tomato paste', 'dry_stock', 'tin', 85], ['Lentils', 'dry_stock', 'kg', 180], ['Eggs', 'dry_stock', 'tray', 450],
]

export function demoItems(categoryIds: Map<string, string>): { items: Row[]; prices: Row[] } {
  const items: Row[] = []
  const prices: Row[] = []
  for (const [name, cat, uom, price] of DEMO_ITEMS) {
    const categoryId = categoryIds.get(cat)
    if (!categoryId) throw new Error(`demo item ${name}: category ${cat} is not loaded (run the config loader first)`)
    items.push({ id: id(`item:${name}`), category_id: categoryId, name, uom_code: uom, active: true })
    prices.push({ id: id(`price:${name}`), item_id: id(`item:${name}`), place_id: id('country'), price, currency_code: 'KES', valid_from: FROM, valid_to: null })
    // The second country prices the same items in its own currency (about 1 KES = 1.2 XPF).
    prices.push({ id: id(`price:${name}:country2`), item_id: id(`item:${name}`), place_id: id('country2'), price: Math.round(price * 1.2), currency_code: 'XPF', valid_from: FROM, valid_to: null })
  }
  return { items, prices }
}

// ---- places ---------------------------------------------------------------

export function demoPlaces(): { levels: Row[][]; links: Row[]; targets: Row[] } {
  const country: Row = {
    id: id('country'), type_key: 'country', parent_id: null, name: 'Demoland', code: 'DL',
    timezone: 'Africa/Nairobi', currency_code: 'KES', locale: 'en', working_weekdays: [1, 2, 3, 4, 5],
  }
  const regions: Row[] = ['North', 'South'].map((n) => ({ id: id(`region:${n}`), type_key: 'region', parent_id: id('country'), name: n, code: n[0] }))
  const kitchenSpec = [
    { name: 'Kitchen 1', region: 'North', schools: ['School 1', 'School 2'] },
    { name: 'Kitchen 2', region: 'North', schools: ['School 3'] },
    { name: 'Kitchen 3', region: 'South', schools: ['School 4', 'School 5', 'School 6'] },
  ]
  const kitchens: Row[] = kitchenSpec.map((k, i) => ({ id: id(`kitchen:${k.name}`), type_key: 'kitchen', parent_id: id(`region:${k.region}`), name: k.name, code: `K${i + 1}` }))
  const schools: Row[] = []
  const classes: Row[] = []
  const links: Row[] = []
  const targets: Row[] = []
  let n = 0
  for (const k of kitchenSpec) {
    for (const s of k.schools) {
      schools.push({ id: id(`school:${s}`), type_key: 'school', parent_id: id(`region:${k.region}`), name: s, code: `S${s.slice(-1)}` })
      links.push({ id: id(`link:${k.name}:${s}`), kind: 'supplies', from_place_id: id(`kitchen:${k.name}`), to_place_id: id(`school:${s}`), valid_from: FROM, valid_to: null })
      for (let c = 1; c <= 3; c++) {
        const cid = id(`class:${s}:${c}`)
        classes.push({ id: cid, type_key: 'class', parent_id: id(`school:${s}`), name: `${s} class ${c}`, code: `${s.slice(-1)}-${c}` })
        targets.push({ id: id(`target:${cid}`), place_id: cid, target_key: 'enrolment', value: 25 + ((n++ * 7) % 16), valid_from: FROM, valid_to: null })
      }
    }
  }

  // Second country: French, CFP franc, Tahiti (UTC-10, a different calendar day from Nairobi for part of every day).
  const country2: Row = {
    id: id('country2'), type_key: 'country', parent_id: null, name: 'Demoterre', code: 'DT',
    timezone: 'Pacific/Tahiti', currency_code: 'XPF', locale: 'fr', working_weekdays: [1, 2, 3, 4, 5],
  }
  const region2: Row = { id: id('region:Ouest'), type_key: 'region', parent_id: id('country2'), name: 'Ouest', code: 'O' }
  const kitchen2: Row = { id: id('kitchen:Cuisine 1'), type_key: 'kitchen', parent_id: id('region:Ouest'), name: 'Cuisine 1', code: 'C1' }
  const school2: Row = { id: id('school:Ecole 1'), type_key: 'school', parent_id: id('region:Ouest'), name: 'Ecole 1', code: 'E1' }
  links.push({ id: id('link:Cuisine 1:Ecole 1'), kind: 'supplies', from_place_id: kitchen2.id, to_place_id: school2.id, valid_from: FROM, valid_to: null })
  const classes2: Row[] = [1, 2].map((c) => ({ id: id(`class:Ecole 1:${c}`), type_key: 'class', parent_id: school2.id, name: `Ecole 1 classe ${c}`, code: `E1-${c}` }))
  for (const c of classes2) targets.push({ id: id(`target:${c.id}`), place_id: c.id, target_key: 'enrolment', value: 30, valid_from: FROM, valid_to: null })

  return { levels: [[country, country2], [...regions, region2], [...kitchens, kitchen2, ...schools, school2], [...classes, ...classes2]], links, targets }
}

// ---- users ----------------------------------------------------------------

interface DemoUser { login: string; name: string; role: string; place: string }
export const DEMO_USERS: DemoUser[] = [
  { login: 'chef', name: 'Demo head chef', role: 'head_chef', place: id('kitchen:Kitchen 1') },
  { login: 'chef_fr', name: 'Demo chef (second country)', role: 'head_chef', place: id('kitchen:Cuisine 1') },
  { login: 'teacher', name: 'Demo teacher', role: 'teacher', place: id('school:School 1') },
  { login: 'manager', name: 'Demo programme manager', role: 'programme_manager', place: id('region:North') },
  { login: 'admin', name: 'Demo admin', role: 'admin', place: id('country') },
]
export const demoEmail = (login: string) => `${login}@users.invalid`
export const passwordVar = (login: string) => `DEMO_${login.toUpperCase()}_PASSWORD`

async function ensureUsers(db: SupabaseClient, log: (m: string) => void): Promise<Map<string, string>> {
  const { data, error } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 })
  if (error) throw new Error(`listUsers: ${error.message}`)
  const existing = new Map(data.users.map((u) => [u.email, u.id]))
  const env = readEnvFile(ENV_FILE)
  const ids = new Map<string, string>()
  const changed: Record<string, string> = {}
  for (const u of DEMO_USERS) {
    const email = demoEmail(u.login)
    const known = existing.get(email)
    if (known && env[passwordVar(u.login)]) { ids.set(u.login, known); continue }
    const password = randomBytes(12).toString('base64url')
    if (known) {
      const { error: e } = await db.auth.admin.updateUserById(known, { password })
      if (e) throw new Error(`${email}: ${e.message}`)
      ids.set(u.login, known)
      log(`user ${email}: password reset (no saved password in .env.local)`)
    } else {
      const { data: created, error: e } = await db.auth.admin.createUser({ email, password, email_confirm: true })
      if (e || !created.user) throw new Error(`${email}: ${e?.message}`)
      ids.set(u.login, created.user.id)
      log(`user ${email}: created`)
    }
    changed[passwordVar(u.login)] = password
    changed[`DEMO_${u.login.toUpperCase()}_EMAIL`] = email
  }
  if (Object.keys(changed).length > 0) setEnvVars(ENV_FILE, changed)
  return ids
}

// ---- main -----------------------------------------------------------------

export async function seedDemo(db: SupabaseClient, log: (m: string) => void = console.log): Promise<void> {
  const { levels, links, targets } = demoPlaces()
  let n = 0
  for (const level of levels) n += await upsertChanged(db, 'place', ['id'], level)
  log(`place: ${n} written`)
  log(`place_link: ${await upsertChanged(db, 'place_link', ['id'], links)} written`)
  log(`place_target: ${await upsertChanged(db, 'place_target', ['id'], targets)} written`)

  const { data: cats, error: cerr } = await db.from('item_category').select('id, key')
  if (cerr) log(`item: skipped (${cerr.message})`)
  else {
    const { items, prices } = demoItems(new Map((cats ?? []).map((c) => [c.key as string, c.id as string])))
    log(`item: ${await upsertChanged(db, 'item', ['id'], items)} written`)
    log(`item_price: ${await upsertChanged(db, 'item_price', ['id'], prices)} written`)
  }

  const userIds = await ensureUsers(db, log)
  const profiles = DEMO_USERS.map((u) => ({ id: userIds.get(u.login)!, full_name: u.name, active: true }))
  log(`profile: ${await upsertChanged(db, 'profile', ['id'], profiles)} written`)
  const assignments = DEMO_USERS.map((u) => ({ id: id(`assignment:${u.login}`), user_id: userIds.get(u.login)!, role_key: u.role, place_id: u.place }))
  // The admin runs the whole programme: can_everywhere() wants the permission at every top-level place.
  assignments.push({ id: id('assignment:admin:country2'), user_id: userIds.get('admin')!, role_key: 'admin', place_id: id('country2') })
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

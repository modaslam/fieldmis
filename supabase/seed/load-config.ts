// Validates a configuration file and writes it into the configuration tables.
// Safe to run again: unchanged rows are not written. Tables that do not exist
// yet are skipped with a warning; later tasks add their tables to SECTIONS.
// The file is the one FIELDMIS_CONFIG names (config/project.ts), unless a path
// is given.
//
//   npx tsx supabase/seed/load-config.ts [config/clinic.example.json]
//   FIELDMIS_CONFIG=clinic npx tsx supabase/seed/load-config.ts
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import Ajv from 'ajv'
import { checkAccent } from '../../config/brand'
import type { SupabaseClient } from '@supabase/supabase-js'
import { resolveProject } from '../../config/project.ts'
import { ROOT, adminClient, tableExists, upsertChanged } from './lib.ts'

type Row = Record<string, unknown>
export interface Config {
  name: string
  place_types: { key: string; label: string; parent_type_key: string | null; holds_stock?: boolean; reports_daily?: boolean; counted?: boolean; sort?: number }[]
  roles: { key: string; label: string; permissions: string[] }[]
  metrics?: { key: string; label: string; value_kind: string; counted_type_key: string; target_key?: string | null; sort?: number; active?: boolean }[]
  item_categories?: { key: string; label: string; sort?: number }[]
  units?: { code: string; label: string }[]
  settings: Record<string, unknown>
  brand?: { name: string; accent?: string; logo?: string }
}

/** The configuration FIELDMIS_CONFIG names; feeding when unset. */
export const DEFAULT_CONFIG = resolveProject().configPath
const SCHEMA = resolve(ROOT, 'config', 'config.schema.json')

/** Schema check plus the cross-references a schema cannot express. Throws with every problem listed. */
export function validateConfig(raw: unknown): Config {
  const ajv = new Ajv({ allErrors: true, useDefaults: true })
  const validate = ajv.compile(JSON.parse(readFileSync(SCHEMA, 'utf8')))
  if (!validate(raw)) {
    const lines = (validate.errors ?? []).map((e) => `  ${e.instancePath || '/'} ${e.message}`)
    throw new Error(`Configuration does not match the schema:\n${lines.join('\n')}`)
  }
  const cfg = raw as Config
  const problems: string[] = []
  if (cfg.brand?.accent) {
    try { checkAccent(cfg.brand.accent) } catch (e) { problems.push((e as Error).message) }
  }
  const types = new Set(cfg.place_types.map((t) => t.key))
  if (types.size !== cfg.place_types.length) problems.push('place_types: duplicate key')
  for (const t of cfg.place_types)
    if (t.parent_type_key && !types.has(t.parent_type_key)) problems.push(`place type ${t.key}: unknown parent_type_key ${t.parent_type_key}`)
  if (cfg.place_types.filter((t) => t.parent_type_key === null).length !== 1) problems.push('place_types: exactly one top level is needed')
  const metrics = cfg.metrics ?? []
  if (new Set(metrics.map((m) => m.key)).size !== metrics.length) problems.push('metrics: duplicate key')
  for (const m of metrics) {
    if (!types.has(m.counted_type_key)) problems.push(`metric ${m.key}: unknown counted_type_key ${m.counted_type_key}`)
    else if (!cfg.place_types.find((t) => t.key === m.counted_type_key)?.counted)
      problems.push(`metric ${m.key}: counted_type_key ${m.counted_type_key} is not a counted place type`)
  }
  if (new Set(cfg.roles.map((r) => r.key)).size !== cfg.roles.length) problems.push('roles: duplicate key')
  const units = cfg.units ?? []
  if (new Set(units.map((u) => u.code)).size !== units.length) problems.push('units: duplicate code')
  const cats = cfg.item_categories ?? []
  if (new Set(cats.map((k) => k.key)).size !== cats.length) problems.push('item_categories: duplicate key')
  if (problems.length) throw new Error(`Configuration is inconsistent:\n${problems.map((p) => `  ${p}`).join('\n')}`)
  return cfg
}

/** Parents before children, so foreign keys hold while rows go in. */
function parentsFirst(types: Config['place_types']): Config['place_types'] {
  const done = new Set<string | null>([null])
  const out: Config['place_types'] = []
  while (out.length < types.length) {
    const next = types.filter((t) => !done.has(t.key) && done.has(t.parent_type_key))
    if (next.length === 0) throw new Error('place_types: cycle in parent_type_key')
    for (const t of next) { out.push(t); done.add(t.key) }
  }
  return out
}

interface Section {
  table: string
  keys: string[]
  rows: (c: Config) => Row[]
  /** The table is filled in several passes when rows depend on each other. */
  batches?: (rows: Row[]) => Row[][]
}

// One entry per configuration table. Add a line here when a task adds a table.
const SECTIONS: Section[] = [
  {
    table: 'place_type',
    keys: ['key'],
    rows: (c) =>
      parentsFirst(c.place_types).map((t) => ({
        key: t.key, label: t.label, parent_type_key: t.parent_type_key,
        holds_stock: t.holds_stock ?? false, reports_daily: t.reports_daily ?? false,
        counted: t.counted ?? false, sort: t.sort ?? 0,
      })),
    batches: (rows) => rows.map((r) => [r]), // one at a time keeps parent order
  },
  { table: 'role', keys: ['key'], rows: (c) => c.roles.map((r) => ({ key: r.key, label: r.label })) },
  {
    table: 'role_permission',
    keys: ['role_key', 'permission'],
    rows: (c) => c.roles.flatMap((r) => r.permissions.map((p) => ({ role_key: r.key, permission: p }))),
  },
  {
    table: 'metric',
    keys: ['key'],
    rows: (c) =>
      (c.metrics ?? []).map((m) => ({
        key: m.key, label: m.label, value_kind: m.value_kind, counted_type_key: m.counted_type_key,
        target_key: m.target_key ?? null, sort: m.sort ?? 0, active: m.active ?? true,
      })),
  },
  { table: 'uom', keys: ['code'], rows: (c) => (c.units ?? []).map((u) => ({ code: u.code, label: u.label })) },
  {
    table: 'item_category',
    keys: ['key'],
    rows: (c) => (c.item_categories ?? []).map((k) => ({ key: k.key, label: k.label, sort: k.sort ?? 0 })),
  },
  {
    table: 'app_setting',
    keys: ['key'],
    rows: (c) => Object.entries(c.settings).map(([key, value]) => ({ key, value })),
  },
]

export async function loadConfig(db: SupabaseClient, cfg: Config, log: (m: string) => void = console.log): Promise<void> {
  for (const s of SECTIONS) {
    if (!(await tableExists(db, s.table))) {
      log(`warning: table ${s.table} does not exist yet, skipped`)
      continue
    }
    const rows = s.rows(cfg)
    let written = 0
    for (const batch of s.batches ? s.batches(rows) : [rows]) written += await upsertChanged(db, s.table, s.keys, batch)
    log(`${s.table}: ${written} written, ${rows.length - written > 0 ? rows.length - written : 0} unchanged`)
  }
  // Permissions removed from a role in the file are removed from the database.
  if (await tableExists(db, 'role_permission')) {
    const wanted = new Set(cfg.roles.flatMap((r) => r.permissions.map((p) => `${r.key}|${p}`)))
    const { data, error } = await db.from('role_permission').select('role_key, permission').in('role_key', cfg.roles.map((r) => r.key))
    if (error) throw new Error(`role_permission: ${error.message}`)
    for (const r of data ?? []) {
      if (wanted.has(`${r.role_key}|${r.permission}`)) continue
      const { error: derr } = await db.from('role_permission').delete().eq('role_key', r.role_key).eq('permission', r.permission)
      if (derr) throw new Error(`role_permission: ${derr.message}`)
      log(`role_permission: removed ${r.role_key} ${r.permission}`)
    }
  }
}

export function readConfig(path = DEFAULT_CONFIG): Config {
  return validateConfig(JSON.parse(readFileSync(path, 'utf8')))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const path = process.argv[2] ? resolve(process.argv[2]) : DEFAULT_CONFIG
  loadConfig(adminClient(), readConfig(path)).catch((e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  })
}

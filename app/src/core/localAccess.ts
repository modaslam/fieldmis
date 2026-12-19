import type { LocalStore } from '../sync/db'
import type { Access, PlaceTypeRow } from './access'

/**
 * The user's permissions, places and supply links as the last sync left them
 * in the local store, so the app knows the user's places with no connection.
 * Null when the store has no permissions yet (never synced).
 */
export async function readLocalAccess(db: LocalStore): Promise<{ access: Access; types: PlaceTypeRow[] } | null> {
  const [grants, places, links, types] = await Promise.all([
    db.table('my_permissions').toArray() as Promise<{ permission: string; place_id: string }[]>,
    db.table('place').toArray() as Promise<{ id: string; type_key: string; parent_id: string | null; name: string; timezone?: string | null; currency_code?: string | null; locale?: string | null; deleted_at?: string | null }[]>,
    db.table('place_link').toArray() as Promise<{ from_place_id: string; to_place_id: string; kind: string; deleted_at?: string | null }[]>,
    db.table('place_type').toArray() as Promise<PlaceTypeRow[]>,
  ])
  if (grants.length === 0) return null
  return {
    access: {
      grants: grants.map((g) => ({ permission: g.permission, place_id: g.place_id })),
      places: places.filter((p) => !p.deleted_at).map((p) => ({ id: p.id, type_key: p.type_key, parent_id: p.parent_id, name: p.name, timezone: p.timezone ?? null, currency_code: p.currency_code ?? null, locale: p.locale ?? null })),
      links: links.filter((l) => l.kind === 'supplies' && !l.deleted_at).map((l) => ({ from_place_id: l.from_place_id, to_place_id: l.to_place_id })),
    },
    types: types.map((t) => ({ key: t.key, label: t.label, reports_daily: t.reports_daily, sort: t.sort })).sort((a, b) => a.sort - b.sort),
  }
}

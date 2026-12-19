// Pure access logic. The server's can() is the authority; this mirrors it only
// to hide screens that would be refused anyway.

export interface Grant { permission: string; place_id: string }
export interface PlaceRow {
  id: string; type_key: string; parent_id: string | null; name: string
  timezone?: string | null; currency_code?: string | null; locale?: string | null
}
export interface PlaceTypeRow { key: string; label: string; reports_daily: boolean; sort: number }
export interface SupplyLink { from_place_id: string; to_place_id: string }

export interface Access {
  grants: Grant[]
  places: PlaceRow[]
  links: SupplyLink[]
}

export const emptyAccess: Access = { grants: [], places: [], links: [] }

function ancestorsOrSelf(placeId: string, byId: Map<string, PlaceRow>): Set<string> {
  const out = new Set<string>()
  let cur: string | null = placeId
  while (cur && !out.has(cur)) {
    out.add(cur)
    cur = byId.get(cur)?.parent_id ?? null
  }
  return out
}

/** Does an assignment at `grantPlace` reach `target`: beneath it, or supplied by it. */
export function reaches(grantPlace: string, target: string, access: Access): boolean {
  const byId = new Map(access.places.map((p) => [p.id, p]))
  const up = ancestorsOrSelf(target, byId)
  if (up.has(grantPlace)) return true
  return access.links.some((l) => l.from_place_id === grantPlace && up.has(l.to_place_id))
}

/** Same answer as can(permission, placeId); no placeId means "anywhere". */
export function canAt(access: Access, permission: string, placeId?: string | null): boolean {
  return access.grants.some(
    (g) => g.permission === permission && (!placeId || reaches(g.place_id, placeId, access)),
  )
}

export interface NavItem {
  key: string
  anyOf: string[]
  /** Shown only to a user whose every assignment is read-only daily.view (the place's own read-only page). */
  readOnlyOnly?: boolean
}

// Module pages and the permissions that show them.
export const NAV_ITEMS: NavItem[] = [
  { key: 'daily', anyOf: ['daily.view', 'daily.enter', 'daily.correct'] },
  { key: 'calendar', anyOf: ['daily.view'] },
  { key: 'myschool', anyOf: ['daily.view'], readOnlyOnly: true },
  { key: 'stock', anyOf: ['stock.view', 'stock.adjust'] },
  { key: 'procurement', anyOf: ['req.create', 'req.approve', 'invoice.manage'] },
  { key: 'watch', anyOf: ['watch.view'] },
  { key: 'alerts', anyOf: ['watch.view'] },
  { key: 'admin', anyOf: ['admin.users', 'admin.places', 'admin.items'] },
]

export function visibleNav(access: Access): NavItem[] {
  const onlyReads = access.grants.length > 0 && access.grants.every((g) => g.permission === 'daily.view')
  return NAV_ITEMS.filter((n) => n.anyOf.some((p) => canAt(access, p)) && (!n.readOnlyOnly || onlyReads))
}

/** Places that report daily and that the user reaches under any permission. */
export function reportingPlaces(access: Access, types: PlaceTypeRow[]): PlaceRow[] {
  const reporting = new Set(types.filter((t) => t.reports_daily).map((t) => t.key))
  return access.places.filter(
    (p) => reporting.has(p.type_key) && access.grants.some((g) => reaches(g.place_id, p.id, access)),
  )
}

/** Login name or email to the address Supabase Auth holds (architecture §6). */
export function toAuthEmail(login: string): string {
  const v = login.trim()
  return v.includes('@') ? v : `${v}@users.invalid`
}

import type { LocalStore } from '../sync/db'
import { write } from '../sync/outbox'
import { canAt, type Access } from './access'

// A notification holds no words: its title is a translation key (alert.<kind>)
// and its body a JSON object of the values the message needs (data model
// section 6, migration 22). This file turns one into where it opens.

export interface NotificationRow {
  id: string
  user_id: string
  alert_id: string | null
  title: string
  body: string
  created_at: string
  read_at: string | null
}

/** The screen a notification points at. Invoices have no screen yet (T31). */
export type Target =
  | { kind: 'day'; placeId: string; day: string }
  | { kind: 'item'; placeId: string; itemId: string }

/** Where the app goes when the notification is tapped. */
export type Route =
  | { page: 'daily'; placeId: string; day: string }
  | { page: 'stock'; placeId: string }
  | { page: 'alerts'; placeId?: string }

const TITLE = /^alert\.(missing_entry|low_stock|high_usage|invoice_flag|over_target)$/

export function kindOf(n: NotificationRow): string | null {
  return TITLE.exec(n.title)?.[1] ?? null
}

/** The body as its values; anything that is not a JSON object gives none. */
export function parseBody(n: NotificationRow): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(n.body)
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/**
 * Where a notification points. An over-target alert sits at the counted place
 * (where the count was entered), while the day is entered at the report's place:
 * pass that place as `reportPlaceId` (see reportPlaceOf); without it there is
 * no day to open.
 */
export function targetOf(n: NotificationRow, reportPlaceId?: string | null): Target | null {
  const kind = kindOf(n)
  const b = parseBody(n)
  const placeId = typeof b.place_id === 'string' ? b.place_id : null
  if (!placeId) return null
  if (kind === 'low_stock' && typeof b.item_id === 'string') return { kind: 'item', placeId, itemId: b.item_id }
  if (kind === 'over_target') {
    return reportPlaceId && typeof b.day === 'string' ? { kind: 'day', placeId: reportPlaceId, day: b.day } : null
  }
  if ((kind === 'missing_entry' || kind === 'high_usage') && typeof b.day === 'string') {
    return { kind: 'day', placeId, day: b.day }
  }
  return null
}

/** The place of the report an over-target notification names, from the local store. */
export async function reportPlaceOf(db: LocalStore, n: NotificationRow): Promise<string | null> {
  if (kindOf(n) !== 'over_target') return null
  const refId = parseBody(n).ref_id
  if (typeof refId !== 'string') return null
  const report = (await db.table('daily_report').get(refId)) as { place_id?: string } | undefined
  return report?.place_id ?? null
}

/** The screen to open for a target, given what the user may see. */
export function routeFor(access: Access, target: Target | null): Route {
  if (!target) return { page: 'alerts' }
  if (target.kind === 'day') {
    return canAt(access, 'daily.enter', target.placeId)
      ? { page: 'daily', placeId: target.placeId, day: target.day }
      : { page: 'alerts', placeId: target.placeId }
  }
  return canAt(access, 'stock.view', target.placeId) || canAt(access, 'stock.adjust', target.placeId)
    ? { page: 'stock', placeId: target.placeId }
    : { page: 'alerts', placeId: target.placeId }
}

/** Marks a notification read. read_at is the only field the user may change. */
export function markRead(db: LocalStore, id: string, now: Date = new Date()): Promise<Record<string, unknown>> {
  return write(db, 'notification', { id, read_at: now.toISOString() })
}

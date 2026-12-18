import { shiftDay } from './dailyForm'

// Rules and shaping for corrections and the History panel. No text here: the
// screen turns these kinds into words through i18next.

export const DEFAULT_CORRECTION_WINDOW_DAYS = 3

/** Why a submitted day cannot be edited, or null when it can. */
export type EditRefusal = 'window' | 'permission' | null

/**
 * Someone with daily.enter edits a day within the correction window; a
 * manager (daily.correct) edits any day. The server decides in the end; this
 * only tells the person early, and offline.
 */
export function editRefusal(o: {
  day: string
  today: string
  windowDays: number
  mayEnter: boolean
  mayCorrect: boolean
}): EditRefusal {
  if (o.mayCorrect) return null
  if (!o.mayEnter) return 'permission'
  return o.day < shiftDay(o.today, -o.windowDays) ? 'window' : null
}

export interface AuditRow {
  id: number
  table_name: string
  row_id: string
  action: 'insert' | 'update' | 'delete'
  old_row: Record<string, unknown> | null
  new_row: Record<string, unknown> | null
  reason: string | null
  actor_id: string | null
  at: string
}

export type Change =
  | { kind: 'status'; from: string | null; to: string | null }
  | { kind: 'note'; from: string | null; to: string | null }
  | { kind: 'menu'; from: string | null; to: string | null }
  | { kind: 'count'; place: string; from: string | null; to: string | null }

export interface HistoryEntry {
  key: string
  at: string
  actor: string | null
  reason: string | null
  changes: Change[]
}

export interface HistoryNames {
  actor(id: string | null): string | null
  place(id: string): string
  menuOption(id: string): string
}

const text = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v))

function menuText(v: unknown, names: HistoryNames): string | null {
  const ids = Array.isArray(v) ? (v as string[]) : []
  return ids.length === 0 ? null : ids.map((id) => names.menuOption(id)).join(', ')
}

function changesOf(row: AuditRow, names: HistoryNames): Change[] {
  const o = row.old_row
  const n = row.new_row
  const out: Change[] = []
  if (row.table_name === 'daily_report') {
    const pairs: [Change['kind'], string | null, string | null][] = [
      ['status', text(o?.status), text(n?.status)],
      ['note', text(o?.note), text(n?.note)],
      ['menu', menuText(o?.menu_option_ids, names), menuText(n?.menu_option_ids, names)],
    ]
    for (const [kind, from, to] of pairs) if (from !== to) out.push({ kind, from, to } as Change)
  } else if (row.table_name === 'count_line') {
    const gone = n?.deleted_at != null || row.action === 'delete'
    const from = row.action === 'insert' ? null : text(o?.value ?? n?.value)
    const to = gone ? null : text(n?.value)
    const placeId = String((n ?? o)?.place_id ?? '')
    // An undone-then-restored line would show no difference; skip it.
    if (from !== to || row.action === 'insert') out.push({ kind: 'count', place: names.place(placeId), from: from === null ? null : String(Number(from)), to: to === null ? null : String(Number(to)) })
  }
  return out
}

/** Audit rows of one day, newest first, one entry per save. Rows that changed nothing a person sees are left out. */
export function toHistory(rows: AuditRow[], names: HistoryNames): HistoryEntry[] {
  const byKey = new Map<string, HistoryEntry>()
  for (const row of [...rows].sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id)) {
    const changes = changesOf(row, names)
    if (changes.length === 0) continue
    const key = `${row.actor_id ?? ''}|${row.reason ?? ''}|${row.at.slice(0, 19)}`
    const entry = byKey.get(key)
    if (entry) entry.changes.push(...changes)
    else byKey.set(key, { key, at: row.at, actor: names.actor(row.actor_id), reason: row.reason, changes })
  }
  return [...byKey.values()].reverse()
}

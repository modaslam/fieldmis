import type { LocalStore } from '../../sync/db'
import { write } from '../../sync/outbox'
import { stockBalance, stockUsage, type StockMovementRow } from '../../core/stockSums'

// The requisition form's logic (data model section 5). Everything here reads
// and writes the local store only; writes go through write(), which queues
// them for sync_push. No balance is stored: each line's stock figure is a sum
// of the device's own stock movements at the moment the line is created.

/** Days the average daily use looks back over. */
export const USE_DAYS = 28

export type RequisitionStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'sent' | 'closed'

export interface RequisitionRow {
  id: string
  place_id: string
  category_id: string
  period_start: string
  period_end: string
  status: RequisitionStatus
  vendor_id?: string | null
  note?: string | null
  decision_note?: string | null
  requested_by?: string | null
  decided_at?: string | null
  created_at?: string
  deleted_at?: string | null
}

export interface RequisitionLineRow {
  id: string
  requisition_id: string
  item_id: string
  stock_on_hand?: number | string | null
  qty_requested: number | string
  qty_approved?: number | string | null
  deleted_at?: string | null
}

export interface FormItem {
  id: string
  category_id: string
  name: string
  uom_code: string
  active?: boolean
  deleted_at?: string | null
}

export interface FormLine {
  itemId: string
  name: string
  uom: string
  /** The device's balance now (a sum over local movements). */
  balance: number
  /** Consumption over the last 28 days, per day. */
  dailyUse: number
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Today at the device, YYYY-MM-DD. */
export function localToday(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000 + 0
}

/**
 * The lines of a new request: the category's live, active items with the
 * place's balance and its average daily use over the 28 days ending `today`.
 */
export function formLines(
  items: readonly FormItem[],
  movements: readonly StockMovementRow[],
  placeId: string,
  categoryId: string,
  today: string,
): FormLine[] {
  const mine = movements.filter((m) => m.place_id === placeId)
  const balances = new Map(stockBalance(mine).map((b) => [b.item_id, b.qty]))
  const from = addDays(today, -(USE_DAYS - 1))
  const used = new Map<string, number>()
  for (const u of stockUsage(mine, [placeId], from, today, 'year')) {
    used.set(u.item_id, (used.get(u.item_id) ?? 0) + u.qty)
  }
  return items
    .filter((i) => i.category_id === categoryId && !i.deleted_at && i.active !== false)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((i) => ({
      itemId: i.id,
      name: i.name,
      uom: i.uom_code,
      balance: balances.get(i.id) ?? 0,
      dailyUse: round3((used.get(i.id) ?? 0) / USE_DAYS),
    }))
}

/** A typed quantity as a number, or null when blank or not a non-negative number. */
export function parseQty(text: string): number | null {
  const s = text.trim()
  if (s === '') return null
  const n = Number(s)
  return Number.isFinite(n) && n >= 0 ? n : null
}

export interface RequisitionDraft {
  /** Set when an existing draft is being saved again. */
  id?: string
  placeId: string
  categoryId: string
  periodStart: string
  periodEnd: string
  note?: string
  /** What each line holds now: item id to the typed quantity text. */
  quantities: Record<string, string>
  /** The lines to show, with the balances to copy into new lines. */
  lines: readonly FormLine[]
}

export type DraftProblem = 'period' | 'quantity' | 'empty'

/** What stops a draft being saved or submitted, if anything. */
export function draftProblem(d: RequisitionDraft, forSubmit: boolean): DraftProblem | null {
  if (!d.periodStart || !d.periodEnd || d.periodEnd < d.periodStart) return 'period'
  const typed = d.lines.map((l) => d.quantities[l.itemId] ?? '').filter((q) => q.trim() !== '')
  if (typed.some((q) => parseQty(q) === null)) return 'quantity'
  if (forSubmit && !typed.some((q) => (parseQty(q) ?? 0) > 0)) return 'empty'
  return null
}

/**
 * Saves a draft: the request, then a line for each item with a quantity. A
 * line keeps the stock figure it was created with. An item whose quantity was
 * cleared loses its line. Returns the request id.
 */
export async function saveDraft(db: LocalStore, d: RequisitionDraft): Promise<string> {
  const problem = draftProblem(d, false)
  if (problem) throw new Error(`requisition: ${problem}`)
  const request = await write(db, 'requisition', {
    ...(d.id ? { id: d.id } : {}),
    place_id: d.placeId,
    category_id: d.categoryId,
    period_start: d.periodStart,
    period_end: d.periodEnd,
    status: 'draft',
    note: d.note ?? null,
  })
  const id = request.id as string

  const existing = (await db.table('requisition_line').where('requisition_id').equals(id).toArray() as RequisitionLineRow[])
    .filter((l) => !l.deleted_at)
  const byItem = new Map(existing.map((l) => [l.item_id, l]))
  for (const line of d.lines) {
    const qty = parseQty(d.quantities[line.itemId] ?? '')
    const had = byItem.get(line.itemId)
    if (qty === null) {
      if (had) await write(db, 'requisition_line', { id: had.id }, { op: 'delete' })
    } else if (had) {
      if (Number(had.qty_requested) !== qty) await write(db, 'requisition_line', { id: had.id, qty_requested: qty })
    } else {
      await write(db, 'requisition_line', {
        requisition_id: id, item_id: line.itemId, stock_on_hand: line.balance, qty_requested: qty,
      })
    }
  }
  return id
}

/** Saves the draft, then moves it to submitted. Queued like any write. */
export async function submitRequisition(db: LocalStore, d: RequisitionDraft): Promise<string> {
  const problem = draftProblem(d, true)
  if (problem) throw new Error(`requisition: ${problem}`)
  const id = await saveDraft(db, d)
  await write(db, 'requisition', { id, status: 'submitted' })
  return id
}

/** Moves a draft the requester no longer wants to a withdrawn (deleted) request. */
export async function withdrawRequisition(db: LocalStore, id: string): Promise<void> {
  await write(db, 'requisition', { id }, { op: 'delete' })
}

/** The draft behind an existing request: its quantities as typed text. */
export function quantitiesOf(lines: readonly RequisitionLineRow[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const l of lines) if (!l.deleted_at) out[l.item_id] = String(Number(l.qty_requested))
  return out
}

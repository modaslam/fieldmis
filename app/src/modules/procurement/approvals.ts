import type { LocalStore } from '../../sync/db'
import { write } from '../../sync/outbox'
import { parseQty, type RequisitionLineRow, type RequisitionRow } from './requisitions'

// The approver's side of a requisition (data model section 5). Local store
// only; each decision is queued for sync_push. The server holds the rules:
// qty_approved is accepted only while the request is submitted, so the lines
// are written before the status.

export interface VendorOption {
  id: string
  name: string
  active: boolean
  deleted_at?: string | null
}

export interface VendorLinkRow {
  vendor_id: string
  category_id: string
  deleted_at?: string | null
}

export interface ItemInfo {
  id: string
  name: string
  uom_code: string
}

export interface ApprovalLine {
  id: string
  itemId: string
  name: string
  uom: string
  requested: number
  /** Where the approved box starts: an earlier approval, else what was asked. */
  approved: number
}

/** Submitted requests waiting for a decision, oldest first. */
export function submittedQueue(rows: readonly RequisitionRow[]): RequisitionRow[] {
  return rows
    .filter((r) => r.status === 'submitted' && !r.deleted_at)
    .sort((a, b) => (a.created_at ?? '~').localeCompare(b.created_at ?? '~') || a.id.localeCompare(b.id))
}

/** Approved requests waiting to be sent to their vendor, oldest decision first. */
export function approvedQueue(rows: readonly RequisitionRow[]): RequisitionRow[] {
  return rows
    .filter((r) => r.status === 'approved' && !r.deleted_at)
    .sort((a, b) => (a.decided_at ?? '~').localeCompare(b.decided_at ?? '~') || a.id.localeCompare(b.id))
}

/** Requests sent to their vendor and not closed yet, longest wait first. */
export function sentQueue(rows: readonly RequisitionRow[]): RequisitionRow[] {
  return rows
    .filter((r) => r.status === 'sent' && !r.deleted_at)
    .sort((a, b) => (a.sent_at ?? '~').localeCompare(b.sent_at ?? '~') || a.id.localeCompare(b.id))
}

/** Active vendors that supply the category, by name. */
export function vendorsFor(
  vendors: readonly VendorOption[],
  links: readonly VendorLinkRow[],
  categoryId: string,
): VendorOption[] {
  const supplying = new Set(links.filter((l) => !l.deleted_at && l.category_id === categoryId).map((l) => l.vendor_id))
  return vendors
    .filter((v) => v.active && !v.deleted_at && supplying.has(v.id))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** A request's live lines with item names, in item-name order. */
export function approvalLines(lines: readonly RequisitionLineRow[], items: readonly ItemInfo[]): ApprovalLine[] {
  const byId = new Map(items.map((i) => [i.id, i]))
  return lines
    .filter((l) => !l.deleted_at)
    .map((l) => {
      const item = byId.get(l.item_id)
      const requested = Number(l.qty_requested)
      return {
        id: l.id,
        itemId: l.item_id,
        name: item?.name ?? '',
        uom: item?.uom_code ?? '',
        requested,
        approved: l.qty_approved === null || l.qty_approved === undefined ? requested : Number(l.qty_approved),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

export type ApprovalProblem = 'vendor' | 'quantity'

/** What stops an approval: no vendor, or an approved box that is not a number of zero or more. */
export function approvalProblem(vendorId: string, quantities: Record<string, string>): ApprovalProblem | null {
  if (!vendorId) return 'vendor'
  if (Object.values(quantities).some((q) => parseQty(q) === null)) return 'quantity'
  return null
}

export interface Approval {
  id: string
  vendorId: string
  lines: readonly ApprovalLine[]
  /** Line id to the typed approved quantity. */
  quantities: Record<string, string>
  note?: string
}

/** Writes each line's approved quantity, then moves the request to approved with its vendor. */
export async function approveRequisition(db: LocalStore, a: Approval): Promise<void> {
  const quantities: Record<string, string> = {}
  for (const l of a.lines) quantities[l.id] = a.quantities[l.id] ?? ''
  const problem = approvalProblem(a.vendorId, quantities)
  if (problem) throw new Error(`approval: ${problem}`)
  for (const l of a.lines) {
    await write(db, 'requisition_line', { id: l.id, qty_approved: parseQty(quantities[l.id]) })
  }
  const note = a.note?.trim()
  await write(db, 'requisition', {
    id: a.id, status: 'approved', vendor_id: a.vendorId, ...(note ? { decision_note: note } : {}),
  })
}

/** Rejects a submitted request; the note is how the requester learns why. */
export async function rejectRequisition(db: LocalStore, id: string, note: string): Promise<void> {
  const text = note.trim()
  if (!text) throw new Error('approval: note')
  await write(db, 'requisition', { id, status: 'rejected', decision_note: text })
}

/** Closes a sent request once its goods are in. The server allows no move out of closed. */
export async function closeRequisition(db: LocalStore, id: string): Promise<void> {
  await write(db, 'requisition', { id, status: 'closed' })
}

/** The requester takes a rejected request back to a draft to revise it. */
export async function reopenRequisition(db: LocalStore, id: string): Promise<void> {
  await write(db, 'requisition', { id, status: 'draft' })
}

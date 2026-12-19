import type { LocalStore } from '../../sync/db'
import { extensionFor, queueBlob } from '../../sync/blobQueue'
import { write } from '../../sync/outbox'
import { parseQty } from './requisitions'

// The invoice form's logic (data model section 5). Everything here reads and
// writes the local store only; writes go through write(), which queues them
// for sync_push, and the photo goes to the blob queue (architecture section 5).
// Nothing is stored that can be calculated: a line's total is quantity times
// unit price, and the sum of the lines is only ever shown, never saved.

/** The longest side of a stored photo, in pixels. */
export const MAX_PHOTO_SIDE = 1600

export interface InvoiceRow {
  id: string
  place_id: string
  vendor_id: string
  requisition_id?: string | null
  invoice_no: string
  invoice_date: string
  total_amount: number | string
  currency_code: string
  image_path?: string | null
  flags?: string[] | null
  status?: string
  created_at?: string
  deleted_at?: string | null
}

export interface InvoiceLineRow {
  id: string
  invoice_id: string
  item_id: string
  qty: number | string
  unit_price: number | string
  line_total: number | string
  deleted_at?: string | null
}

export interface PlaceRow {
  id: string
  parent_id?: string | null
  currency_code?: string | null
}

/** Money to two decimals, without float noise. */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100 + 0
}

/** A typed money amount as a number, or null when blank, negative, not a
 *  number, or with more than the two decimals the server keeps. */
export function parseMoney(text: string): number | null {
  const s = text.trim()
  return /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : null
}

/** A line's total: quantity times unit price, to two decimals. */
export function lineTotal(qty: number, unitPrice: number): number {
  return round2(qty * unitPrice)
}

/** The sum of the lines' totals. Shown, never stored. */
export function sumLines(lines: readonly { total: number }[]): number {
  return round2(lines.reduce((s, l) => s + l.total, 0))
}

/** The currency of a place: its own, else its nearest ancestor's. */
export function currencyFor(placeId: string, places: readonly PlaceRow[]): string | null {
  const byId = new Map(places.map((p) => [p.id, p]))
  let at = byId.get(placeId)
  for (let hops = 0; at && hops < 20; hops++) {
    if (at.currency_code) return at.currency_code
    at = at.parent_id ? byId.get(at.parent_id) : undefined
  }
  return null
}

/** Size a photo is scaled to: its longest side at most `max`, never enlarged. */
export function fitWithin(width: number, height: number, max = MAX_PHOTO_SIDE): { width: number; height: number } {
  const long = Math.max(width, height)
  if (long <= max) return { width, height }
  const scale = max / long
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

export interface ResizedPhoto { blob: Blob; type: string }

/** Scales an image file down on the device (at most MAX_PHOTO_SIDE on the long
 *  side) and re-encodes it as JPEG, so a phone photo is not megabytes. */
export async function resizePhoto(file: Blob, max = MAX_PHOTO_SIDE): Promise<ResizedPhoto> {
  const bitmap = await createImageBitmap(file)
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height, max)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('photo: no canvas')
    ctx.drawImage(bitmap, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    if (!blob) throw new Error('photo: could not encode')
    return { blob, type: 'image/jpeg' }
  } finally {
    bitmap.close()
  }
}

export interface DraftLine {
  /** Stable key for the form row. */
  key: string
  itemId: string
  qty: string
  unitPrice: string
}

export interface InvoiceDraft {
  placeId: string
  vendorId: string
  requisitionId: string | null
  invoiceNo: string
  invoiceDate: string
  currency: string
  /** The total printed on the invoice, as typed. */
  totalAmount: string
  lines: readonly DraftLine[]
  photo: ResizedPhoto | null
  /** Also record the lines as stock received. */
  alsoReceive: boolean
}

export type InvoiceProblem = 'vendor' | 'number' | 'date' | 'currency' | 'total' | 'line'

/** A line is blank when nothing was typed in it. */
export function blankLine(l: DraftLine): boolean {
  return !l.itemId && l.qty.trim() === '' && l.unitPrice.trim() === ''
}

/** What stops the invoice being saved, if anything. Blank lines are ignored. */
export function invoiceProblem(d: InvoiceDraft): InvoiceProblem | null {
  if (!d.vendorId) return 'vendor'
  if (!d.invoiceNo.trim()) return 'number'
  if (!d.invoiceDate) return 'date'
  if (!/^[A-Za-z]{3}$/.test(d.currency)) return 'currency'
  if (parseMoney(d.totalAmount) === null) return 'total'
  for (const l of d.lines) {
    if (blankLine(l)) continue
    const qty = parseQty(l.qty)
    if (!l.itemId || qty === null || qty <= 0 || parseMoney(l.unitPrice) === null) return 'line'
  }
  return null
}

/** One form line's calculated total, or null while its quantity or price is not a number. */
export function draftLineTotal(l: DraftLine): number | null {
  const qty = parseQty(l.qty)
  const price = parseMoney(l.unitPrice)
  return qty === null || price === null ? null : lineTotal(qty, price)
}

/** The lines that will be saved, with their calculated totals. */
export function filledLines(d: InvoiceDraft): { itemId: string; qty: number; unitPrice: number; total: number }[] {
  return d.lines.filter((l) => !blankLine(l)).map((l) => {
    const qty = parseQty(l.qty) ?? 0
    const unitPrice = parseMoney(l.unitPrice) ?? 0
    return { itemId: l.itemId, qty, unitPrice, total: lineTotal(qty, unitPrice) }
  })
}

/**
 * Saves the invoice and its lines, queues the photo, and, when asked, a
 * receipt for each line linked to the invoice. All of it is local and queued;
 * the server sees it on the next sync, invoice first. `receiptReason` is the
 * reason the audit log keeps for the receipts (needed when the day's report
 * was already submitted). Returns the invoice id.
 */
export async function saveInvoice(db: LocalStore, d: InvoiceDraft, receiptReason: string): Promise<string> {
  if (invoiceProblem(d)) throw new Error(`invoice: ${invoiceProblem(d)}`)
  const id = crypto.randomUUID()
  const lines = filledLines(d)
  await write(db, 'invoice', {
    id,
    place_id: d.placeId,
    vendor_id: d.vendorId,
    requisition_id: d.requisitionId,
    invoice_no: d.invoiceNo.trim(),
    invoice_date: d.invoiceDate,
    total_amount: parseMoney(d.totalAmount),
    currency_code: d.currency.toUpperCase(),
    status: 'recorded',
  })
  for (const l of lines) {
    await write(db, 'invoice_line', {
      invoice_id: id, item_id: l.itemId, qty: l.qty, unit_price: l.unitPrice, line_total: l.total,
    })
  }
  if (d.alsoReceive) {
    for (const l of lines) {
      await write(db, 'stock_movement', {
        place_id: d.placeId, item_id: l.itemId, movement_date: d.invoiceDate, kind: 'receipt', qty: l.qty,
        vendor_id: d.vendorId, invoice_id: id, unit_cost: l.unitPrice,
      }, { reason: receiptReason })
    }
  }
  if (d.photo) {
    await queueBlob(db, {
      invoice_id: id, place_id: d.placeId, ext: extensionFor(d.photo.type), type: d.photo.type, blob: d.photo.blob,
    })
  }
  return id
}

// ---------------------------------------------------------------- price check
// The server sets `flags` (data model section 5). The device only shows them:
// for a line, the standard price on the invoice's date and how far over it is.

export interface PriceRow {
  item_id: string
  place_id: string
  price: number | string
  valid_from: string
  valid_to?: string | null
  deleted_at?: string | null
}

/** The standard price of an item at a place on a day: the nearest place at
 *  or above it with a price valid that day. Null when there is none. */
export function standardPrice(
  itemId: string, placeId: string, day: string,
  prices: readonly PriceRow[], places: readonly PlaceRow[],
): number | null {
  const byId = new Map(places.map((p) => [p.id, p]))
  let at = byId.get(placeId)
  for (let hops = 0; at && hops < 20; hops++) {
    const here = at.id
    const hit = prices.find((p) => p.item_id === itemId && p.place_id === here && !p.deleted_at
      && p.valid_from <= day && (!p.valid_to || p.valid_to >= day))
    if (hit) return Number(hit.price)
    at = at.parent_id ? byId.get(at.parent_id) : undefined
  }
  return null
}

/** How far a unit price is over the standard price, in percent to one decimal
 *  (null when there is no standard price, or it is not over). */
export function percentOver(unitPrice: number, standard: number | null): number | null {
  if (standard === null || standard <= 0 || unitPrice <= standard) return null
  return Math.round(((unitPrice - standard) / standard) * 1000) / 10
}

/** Whether a line is dearer than the standard price plus the tolerance
 *  (a fraction: 0.1 is ten percent), as the server decides it. */
export function isPriceHigh(unitPrice: number, standard: number | null, tolerance: number): boolean {
  return standard !== null && unitPrice > standard * (1 + tolerance)
}

/** An admin marks a flagged invoice reviewed, with a note (kept in the audit log). */
export async function markReviewed(db: LocalStore, invoiceId: string, note: string): Promise<void> {
  const reason = note.trim()
  if (!reason) throw new Error('markReviewed: a note is required')
  await write(db, 'invoice', { id: invoiceId, status: 'reviewed' }, { reason })
}

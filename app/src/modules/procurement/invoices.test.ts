import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { queuedBlobs } from '../../sync/blobQueue'
import { openLocalStore, type LocalStore, type OutboxRecord } from '../../sync/db'
import {
  currencyFor, fitWithin, invoiceProblem, isPriceHigh, lineTotal, markReviewed, percentOver, saveInvoice,
  standardPrice, sumLines, type InvoiceDraft,
} from './invoices'

const K = 'kitchen-1'
const photo = { blob: new Blob(['x'], { type: 'image/jpeg' }), type: 'image/jpeg' }

function draft(over: Partial<InvoiceDraft> = {}): InvoiceDraft {
  return {
    placeId: K, vendorId: 'v1', requisitionId: null, invoiceNo: 'INV-7', invoiceDate: '2026-03-02',
    currency: 'USD', totalAmount: '30.08',
    lines: [
      { key: 'a', itemId: 'onion', qty: '2.5', unitPrice: '4' },
      { key: 'b', itemId: 'carrot', qty: '4', unitPrice: '5.02' },
      { key: 'c', itemId: '', qty: '', unitPrice: '' },
    ],
    photo: null, alsoReceive: false, ...over,
  }
}

describe('amounts', () => {
  it('calculates a line total to two decimals and sums the lines', () => {
    expect(lineTotal(2.5, 4)).toBe(10)
    expect(lineTotal(3, 0.1)).toBe(0.3)
    expect(lineTotal(4, 5.02)).toBe(20.08)
    expect(sumLines([{ total: 0.1 }, { total: 0.2 }])).toBe(0.3)
  })
  it('takes the currency from the place or its nearest ancestor', () => {
    const places = [
      { id: 'c', parent_id: null, currency_code: 'KES' },
      { id: 'r', parent_id: 'c', currency_code: null },
      { id: 'k', parent_id: 'r', currency_code: null },
      { id: 'o', parent_id: null, currency_code: null },
    ]
    expect(currencyFor('k', places)).toBe('KES')
    expect(currencyFor('o', places)).toBeNull()
  })
})

describe('fitWithin', () => {
  it('scales the long side down to the limit and keeps the proportions', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 })
    expect(fitWithin(3000, 6000)).toEqual({ width: 800, height: 1600 })
  })
  it('never enlarges a small photo', () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 })
    expect(fitWithin(1600, 1600)).toEqual({ width: 1600, height: 1600 })
  })
})

describe('invoiceProblem', () => {
  it('accepts a complete invoice and ignores blank lines', () => {
    expect(invoiceProblem(draft())).toBeNull()
  })
  it('names what is missing', () => {
    expect(invoiceProblem(draft({ vendorId: '' }))).toBe('vendor')
    expect(invoiceProblem(draft({ invoiceNo: '  ' }))).toBe('number')
    expect(invoiceProblem(draft({ invoiceDate: '' }))).toBe('date')
    expect(invoiceProblem(draft({ currency: '' }))).toBe('currency')
    expect(invoiceProblem(draft({ totalAmount: 'abc' }))).toBe('total')
    expect(invoiceProblem(draft({ totalAmount: '' }))).toBe('total')
    expect(invoiceProblem(draft({ totalAmount: '30.123' }))).toBe('total')
  })
  it('refuses a half-filled line', () => {
    expect(invoiceProblem(draft({ lines: [{ key: 'a', itemId: 'onion', qty: '', unitPrice: '3' }] }))).toBe('line')
    expect(invoiceProblem(draft({ lines: [{ key: 'a', itemId: '', qty: '2', unitPrice: '3' }] }))).toBe('line')
    expect(invoiceProblem(draft({ lines: [{ key: 'a', itemId: 'onion', qty: '0', unitPrice: '3' }] }))).toBe('line')
    expect(invoiceProblem(draft({ lines: [{ key: 'a', itemId: 'onion', qty: '2', unitPrice: '-1' }] }))).toBe('line')
    expect(invoiceProblem(draft({ lines: [{ key: 'a', itemId: 'onion', qty: '2', unitPrice: '5.025' }] }))).toBe('line')
  })
})

describe('saveInvoice', () => {
  let db: LocalStore
  beforeEach(() => { db = openLocalStore(`inv-${Math.random()}`) })
  afterEach(async () => { await db.delete() })
  const outbox = async () => ((await db.table('outbox').toArray()) as OutboxRecord[]).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))

  it('queues the invoice, then its lines with calculated totals, and nothing else', async () => {
    const id = await saveInvoice(db, draft(), 'why')
    const out = await outbox()
    expect(out.map((r) => r.table)).toEqual(['invoice', 'invoice_line', 'invoice_line'])
    expect(out[0].row).toMatchObject({
      id, place_id: K, vendor_id: 'v1', invoice_no: 'INV-7', invoice_date: '2026-03-02',
      total_amount: 30.08, currency_code: 'USD', status: 'recorded',
    })
    expect(out[1].row).toMatchObject({ invoice_id: id, item_id: 'onion', qty: 2.5, unit_price: 4, line_total: 10 })
    expect(out[2].row).toMatchObject({ invoice_id: id, item_id: 'carrot', qty: 4, unit_price: 5.02, line_total: 20.08 })
    expect(await db.table('stock_movement').count()).toBe(0)
    expect(await queuedBlobs(db)).toEqual([])
  })

  it('queues the photo under the invoice id', async () => {
    const id = await saveInvoice(db, draft({ photo }), 'why')
    const q = await queuedBlobs(db)
    expect(q).toHaveLength(1)
    expect(q[0]).toMatchObject({ invoice_id: id, place_id: K, ext: 'jpg', type: 'image/jpeg' })
  })

  it('with "also record as stock received" adds a receipt per line linked to the invoice', async () => {
    const id = await saveInvoice(db, draft({ alsoReceive: true }), 'invoice received')
    const out = await outbox()
    expect(out.map((r) => r.table)).toEqual(['invoice', 'invoice_line', 'invoice_line', 'stock_movement', 'stock_movement'])
    expect(out[3].row).toMatchObject({
      place_id: K, item_id: 'onion', movement_date: '2026-03-02', kind: 'receipt', qty: 2.5,
      vendor_id: 'v1', invoice_id: id, unit_cost: 4,
    })
    expect(out[3].reason).toBe('invoice received')
    expect(out[4].row).toMatchObject({ item_id: 'carrot', qty: 4, invoice_id: id, unit_cost: 5.02 })
  })

  it('writes nothing for an invalid draft', async () => {
    await expect(saveInvoice(db, draft({ vendorId: '' }), 'why')).rejects.toThrow('invoice: vendor')
    expect(await outbox()).toEqual([])
  })
})

describe('price check', () => {
  const places = [
    { id: 'c', parent_id: null }, { id: 'r', parent_id: 'c' }, { id: K, parent_id: 'r' },
  ]
  const prices = [
    { item_id: 'onion', place_id: 'c', price: 100, valid_from: '2026-01-01', valid_to: '2026-05-31' },
    { item_id: 'onion', place_id: 'c', price: 50, valid_from: '2026-06-01', valid_to: null },
    { item_id: 'onion', place_id: 'r', price: 80, valid_from: '2026-01-01', valid_to: null },
  ]

  it('takes the standard price of the nearest place valid on the invoice date', () => {
    expect(standardPrice('onion', K, '2026-03-02', prices, places)).toBe(80)
    expect(standardPrice('onion', 'c', '2026-03-02', prices, places)).toBe(100)
    expect(standardPrice('onion', 'c', '2026-06-02', prices, places)).toBe(50)
    expect(standardPrice('carrot', K, '2026-03-02', prices, places)).toBeNull()
  })

  it('gives the percentage over, and the flag only past the tolerance', () => {
    expect(percentOver(111, 100)).toBe(11)
    expect(percentOver(100, 100)).toBeNull()
    expect(percentOver(5, null)).toBeNull()
    expect(isPriceHigh(111, 100, 0.1)).toBe(true)
    expect(isPriceHigh(109, 100, 0.1)).toBe(false)
    expect(isPriceHigh(110, 100, 0.1)).toBe(false)
    expect(isPriceHigh(111, null, 0.1)).toBe(false)
  })
})

describe('marking reviewed', () => {
  let db: LocalStore
  beforeEach(() => { db = openLocalStore(`rev-${Math.random()}`) })
  afterEach(async () => { await db.delete() })

  it('queues the status change with the note as its reason, and refuses a blank note', async () => {
    await db.table('invoice').put({ id: 'i1', place_id: K, status: 'recorded', flags: ['price_high'], version: 3 })
    await expect(markReviewed(db, 'i1', '  ')).rejects.toThrow()
    await markReviewed(db, 'i1', ' Agreed with the vendor ')
    const [rec] = (await db.table('outbox').toArray()) as OutboxRecord[]
    expect(rec.table).toBe('invoice')
    expect(rec.row).toEqual({ id: 'i1', status: 'reviewed' })
    expect(rec.reason).toBe('Agreed with the vendor')
    expect(rec.base_version).toBe(3)
  })
})

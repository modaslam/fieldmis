import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openLocalStore, type LocalStore, type OutboxRecord } from '../../sync/db'
import {
  approvalLines, approvalProblem, approvedQueue, approveRequisition, closeRequisition, reopenRequisition, rejectRequisition, sentQueue, submittedQueue, vendorsFor,
  type VendorLinkRow, type VendorOption,
} from './approvals'
import type { RequisitionLineRow, RequisitionRow } from './requisitions'

const req = (id: string, status: RequisitionRow['status'], over: Partial<RequisitionRow> = {}): RequisitionRow => ({
  id, place_id: 'k1', category_id: 'veg', period_start: '2026-03-01', period_end: '2026-03-07', status, ...over,
})

describe('the approval queue', () => {
  it('holds submitted requests only, oldest first, skipping withdrawn ones', () => {
    const rows = [
      req('a', 'submitted', { created_at: '2026-02-02T00:00:00Z' }),
      req('b', 'draft'),
      req('c', 'submitted', { created_at: '2026-02-01T00:00:00Z' }),
      req('d', 'approved'),
      req('e', 'submitted', { deleted_at: '2026-02-03T00:00:00Z' }),
    ]
    expect(submittedQueue(rows).map((r) => r.id)).toEqual(['c', 'a'])
  })
})

describe('the approved list', () => {
  it('holds approved requests only, earliest decision first', () => {
    const rows = [
      req('a', 'approved', { decided_at: '2026-02-02T00:00:00Z' }),
      req('b', 'submitted'),
      req('c', 'approved', { decided_at: '2026-02-01T00:00:00Z' }),
      req('d', 'sent'),
      req('e', 'approved', { decided_at: '2026-02-01T00:00:00Z', deleted_at: '2026-02-03T00:00:00Z' }),
    ]
    expect(approvedQueue(rows).map((r) => r.id)).toEqual(['c', 'a'])
  })
})
describe('the sent list', () => {
  it('holds sent requests only, longest wait first', () => {
    const rows = [
      req('a', 'sent', { sent_at: '2026-02-02T00:00:00Z' }),
      req('b', 'approved'),
      req('c', 'sent', { sent_at: '2026-02-01T00:00:00Z' }),
      req('d', 'closed', { sent_at: '2026-01-01T00:00:00Z' }),
      req('e', 'sent', { sent_at: '2026-01-01T00:00:00Z', deleted_at: '2026-02-03T00:00:00Z' }),
    ]
    expect(sentQueue(rows).map((r) => r.id)).toEqual(['c', 'a'])
  })
})
describe('vendors to pick from', () => {
  const vendors: VendorOption[] = [
    { id: 'v1', name: 'Zed Farm', active: true },
    { id: 'v2', name: 'Alpha Greens', active: true },
    { id: 'v3', name: 'Dry Goods', active: true },
    { id: 'v4', name: 'Awaiting review', active: false },
    { id: 'v5', name: 'Closed down', active: true, deleted_at: '2026-01-01T00:00:00Z' },
  ]
  const links: VendorLinkRow[] = [
    { vendor_id: 'v1', category_id: 'veg' },
    { vendor_id: 'v2', category_id: 'veg' },
    { vendor_id: 'v3', category_id: 'dry' },
    { vendor_id: 'v4', category_id: 'veg' },
    { vendor_id: 'v5', category_id: 'veg' },
  ]
  it('lists active vendors that supply the category, by name', () => {
    expect(vendorsFor(vendors, links, 'veg').map((v) => v.id)).toEqual(['v2', 'v1'])
    expect(vendorsFor(vendors, links, 'dry').map((v) => v.id)).toEqual(['v3'])
  })
  it('ignores a removed link', () => {
    const cut = [{ vendor_id: 'v1', category_id: 'veg', deleted_at: '2026-01-01T00:00:00Z' }, ...links.slice(1)]
    expect(vendorsFor(vendors, cut, 'veg').map((v) => v.id)).toEqual(['v2'])
  })
})

describe('lines on the detail', () => {
  const lines: RequisitionLineRow[] = [
    { id: 'l2', requisition_id: 'r', item_id: 'carrot', qty_requested: '4.000', qty_approved: null },
    { id: 'l1', requisition_id: 'r', item_id: 'onion', qty_requested: '10.000', qty_approved: '8.000' },
    { id: 'l3', requisition_id: 'r', item_id: 'onion', qty_requested: 1, deleted_at: '2026-01-01T00:00:00Z' },
  ]
  const items = [{ id: 'onion', name: 'Onion', uom_code: 'kg' }, { id: 'carrot', name: 'Carrot', uom_code: 'kg' }]
  it('shows what was asked, starting the approved box at the request or the earlier approval', () => {
    expect(approvalLines(lines, items)).toEqual([
      { id: 'l2', itemId: 'carrot', name: 'Carrot', uom: 'kg', requested: 4, approved: 4 },
      { id: 'l1', itemId: 'onion', name: 'Onion', uom: 'kg', requested: 10, approved: 8 },
    ])
  })
})

describe('approvalProblem', () => {
  it('needs a vendor and numbers, zero or more', () => {
    expect(approvalProblem('', { l1: '2' })).toBe('vendor')
    expect(approvalProblem('v1', { l1: 'x' })).toBe('quantity')
    expect(approvalProblem('v1', { l1: '' })).toBe('quantity')
    expect(approvalProblem('v1', { l1: '-1' })).toBe('quantity')
    expect(approvalProblem('v1', { l1: '0', l2: '2.5' })).toBeNull()
  })
})

describe('deciding', () => {
  let db: LocalStore
  beforeEach(() => { db = openLocalStore(crypto.randomUUID()) })
  afterEach(async () => { db.close(); await db.delete() })
  const outbox = async () => (await db.table('outbox').toArray()) as OutboxRecord[]
  const lines = approvalLines([
    { id: 'l1', requisition_id: 'r', item_id: 'onion', qty_requested: 10 },
    { id: 'l2', requisition_id: 'r', item_id: 'carrot', qty_requested: 4 },
  ], [{ id: 'onion', name: 'Onion', uom_code: 'kg' }, { id: 'carrot', name: 'Carrot', uom_code: 'kg' }])

  it('approve writes each line\'s approved quantity first, then the status with the vendor', async () => {
    await approveRequisition(db, { id: 'r', vendorId: 'v1', lines, quantities: { l1: '8', l2: '4' }, note: 'Fine' })
    const out = await outbox()
    expect(out.map((o) => o.table)).toEqual(['requisition_line', 'requisition_line', 'requisition'])
    expect(out.slice(0, 2).map((o) => [o.row.id, o.row.qty_approved]).sort()).toEqual([['l1', 8], ['l2', 4]])
    expect(out[2].row).toEqual({ id: 'r', status: 'approved', vendor_id: 'v1', decision_note: 'Fine' })
  })

  it('approve refuses without a vendor or with a bad quantity, queuing nothing', async () => {
    await expect(approveRequisition(db, { id: 'r', vendorId: '', lines, quantities: { l1: '8', l2: '4' } })).rejects.toThrow('vendor')
    await expect(approveRequisition(db, { id: 'r', vendorId: 'v1', lines, quantities: { l1: '8', l2: '' } })).rejects.toThrow('quantity')
    expect(await outbox()).toEqual([])
  })

  it('reject needs a note', async () => {
    await expect(rejectRequisition(db, 'r', '   ')).rejects.toThrow('note')
    expect(await outbox()).toEqual([])
    await rejectRequisition(db, 'r', ' Too much ')
    expect((await outbox())[0].row).toEqual({ id: 'r', status: 'rejected', decision_note: 'Too much' })
  })

  it('a rejected request reopens as a draft', async () => {
    await reopenRequisition(db, 'r')
    expect((await outbox())[0].row).toEqual({ id: 'r', status: 'draft' })
  })

  it('closing a sent request changes the status and nothing else', async () => {
    await closeRequisition(db, 'r')
    expect((await outbox()).map((o) => [o.table, o.row])).toEqual([['requisition', { id: 'r', status: 'closed' }]])
  })
})

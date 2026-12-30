// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import '../../core/i18n'
import { AccessContext, emptyAccessValue } from '../../core/AccessContext'
import { openLocalStore, type LocalStore } from '../../sync/db'
import ApprovalsPanel from './ApprovalsPanel'

let db: LocalStore
beforeEach(() => { db = openLocalStore(crypto.randomUUID()) })
afterEach(async () => { cleanup(); db.close(); await db.delete() })

const place = (id: string, name: string) => ({ id, name, type_key: 't', parent_id: null })
const request = (id: string, place_id: string, status: string) =>
  ({ id, place_id, category_id: 'veg', vendor_id: 'v1', period_start: '2026-03-01', period_end: '2026-03-07', status, deleted_at: null })

async function show() {
  await db.table('item_category').put({ id: 'veg', label: 'Vegetables' })
  await db.table('item').put({ id: 'onion', name: 'Onion', uom_code: 'kg' })
  await db.table('vendor').put({ id: 'v1', name: 'Alpha Greens', active: true })
  await db.table('requisition').put(request('r1', 'p1', 'sent'))
  await db.table('requisition').put(request('r2', 'p2', 'sent'))
  await db.table('requisition_line').put({ id: 'l1', requisition_id: 'r1', item_id: 'onion', qty_requested: 10, qty_approved: 7 })
  const access = {
    grants: [{ permission: 'req.approve', place_id: 'p1' }],
    places: [place('p1', 'North'), place('p2', 'South')], links: [],
  }
  render(<AccessContext.Provider value={{ ...emptyAccessValue, access }}><ApprovalsPanel db={db} /></AccessContext.Provider>)
}

describe('closing a sent request', () => {
  it('lists the sent requests of the places the approver decides for', async () => {
    await show()
    const list = await screen.findByRole('list', { name: 'Sent, waiting for delivery' })
    expect(within(list).getAllByRole('listitem').map((x) => x.textContent)).toEqual([expect.stringContaining('North')])
  })

  it('shows what was ordered, closes it, and goes back to a list without it', async () => {
    await show()
    fireEvent.click(await screen.findByTestId('to-close-r1'))
    expect((await screen.findByTestId('approved-onion')).textContent).toContain('7')
    expect(await screen.findByText('Alpha Greens')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close request' }))
    expect(await screen.findByText('No sent requests waiting for delivery.')).toBeTruthy()
    await waitFor(async () => expect(await db.table('requisition').get('r1')).toMatchObject({ status: 'closed' }))
  })
})

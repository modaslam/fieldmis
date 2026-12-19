import { describe, expect, it } from 'vitest'
import { kindOf, parseBody, routeFor, targetOf, type NotificationRow } from './notifications'
import { emptyAccess, type Access } from './access'

function note(title: string, body: unknown): NotificationRow {
  return { id: 'n1', user_id: 'u1', alert_id: 'a1', title, body: typeof body === 'string' ? body : JSON.stringify(body), created_at: '2026-12-10T08:00:00Z', read_at: null }
}

describe('notification targets', () => {
  it('reads the kind from the translation key in the title', () => {
    expect(kindOf(note('alert.missing_entry', {}))).toBe('missing_entry')
    expect(kindOf(note('something else', {}))).toBeNull()
  })

  it('a missing entry points at its day and place', () => {
    const n = note('alert.missing_entry', { place_id: 'p1', item_id: null, day: '2026-12-10', ref_id: null })
    expect(targetOf(n)).toEqual({ kind: 'day', placeId: 'p1', day: '2026-12-10' })
  })

  it('low stock points at its item and place', () => {
    const n = note('alert.low_stock', { place_id: 'p1', item_id: 'i1', day: null, ref_id: null, qty: 2 })
    expect(targetOf(n)).toEqual({ kind: 'item', placeId: 'p1', itemId: 'i1' })
  })

  it('an invoice flag has no screen to open yet', () => {
    expect(targetOf(note('alert.invoice_flag', { place_id: 'p1', ref_id: 'inv1' }))).toBeNull()
  })

  it('over target opens the day at the report\'s place, not the counted place', () => {
    const n = note('alert.over_target', { place_id: 'school1', item_id: null, day: '2026-12-10', ref_id: 'r1' })
    expect(targetOf(n, 'kitchen1')).toEqual({ kind: 'day', placeId: 'kitchen1', day: '2026-12-10' })
  })

  it('over target opens nothing when the report is not known on the device', () => {
    const n = note('alert.over_target', { place_id: 'school1', item_id: null, day: '2026-12-10', ref_id: 'r1' })
    expect(targetOf(n)).toBeNull()
  })

  it('a body that is not JSON opens nothing and parses to an empty object', () => {
    expect(parseBody(note('alert.missing_entry', 'not json'))).toEqual({})
    expect(targetOf(note('alert.missing_entry', 'not json'))).toBeNull()
  })
})

describe('where a notification opens', () => {
  const access: Access = {
    grants: [
      { permission: 'daily.enter', place_id: 'p1' },
      { permission: 'stock.view', place_id: 'p1' },
    ],
    places: [{ id: 'p1', type_key: 'k', parent_id: null, name: 'P' }],
    links: [],
  }

  it('a day opens the entry screen when the user may enter', () => {
    expect(routeFor(access, { kind: 'day', placeId: 'p1', day: '2026-12-10' }))
      .toEqual({ page: 'daily', placeId: 'p1', day: '2026-12-10' })
  })

  it('a day falls back to the alerts page without daily.enter', () => {
    expect(routeFor(emptyAccess, { kind: 'day', placeId: 'p1', day: '2026-12-10' }))
      .toEqual({ page: 'alerts', placeId: 'p1' })
  })

  it('an item opens the stock page when the user may view stock', () => {
    expect(routeFor(access, { kind: 'item', placeId: 'p1', itemId: 'i1' })).toEqual({ page: 'stock', placeId: 'p1' })
  })

  it('no target opens the alerts page', () => {
    expect(routeFor(access, null)).toEqual({ page: 'alerts' })
  })
})

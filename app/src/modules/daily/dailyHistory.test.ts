import { describe, expect, it } from 'vitest'
import { editRefusal, toHistory, type AuditRow, type HistoryNames } from './dailyHistory'

const base = { today: '2026-12-18', windowDays: 3, mayEnter: true, mayCorrect: false }

describe('editRefusal', () => {
  it('lets a chef edit within the window, edge included', () => {
    expect(editRefusal({ ...base, day: '2026-12-17' })).toBeNull()
    expect(editRefusal({ ...base, day: '2026-12-15' })).toBeNull()
  })
  it('refuses a chef outside the window', () => {
    expect(editRefusal({ ...base, day: '2026-12-14' })).toBe('window')
  })
  it('lets a manager edit any day', () => {
    expect(editRefusal({ ...base, mayEnter: false, mayCorrect: true, day: '2026-01-01' })).toBeNull()
  })
  it('refuses someone who may not enter', () => {
    expect(editRefusal({ ...base, mayEnter: false, day: '2026-12-18' })).toBe('permission')
  })
})

const names: HistoryNames = {
  actor: (id) => (id === 'u1' ? 'Asha' : null),
  place: (id) => `place ${id}`,
  menuOption: (id) => `menu ${id}`,
}
const row = (over: Partial<AuditRow>): AuditRow => ({
  id: 1, table_name: 'count_line', row_id: 'l1', action: 'update', old_row: null, new_row: null,
  reason: null, actor_id: 'u1', at: '2026-12-17T10:00:00.000Z', ...over,
})

describe('toHistory', () => {
  it('shows old and new values with who and why, newest first', () => {
    const out = toHistory([
      row({ id: 1, action: 'insert', new_row: { place_id: 'c1', value: '10' } }),
      row({ id: 2, at: '2026-12-18T09:00:00.000Z', reason: 'miscount', old_row: { place_id: 'c1', value: '10' }, new_row: { place_id: 'c1', value: '12' } }),
    ], names)
    expect(out).toHaveLength(2)
    expect(out[0]).toMatchObject({ actor: 'Asha', reason: 'miscount', changes: [{ kind: 'count', place: 'place c1', from: '10', to: '12' }] })
    expect(out[1].changes).toEqual([{ kind: 'count', place: 'place c1', from: null, to: '10' }])
  })
  it('groups the rows of one save and skips rows that changed nothing', () => {
    const out = toHistory([
      row({ id: 1, table_name: 'daily_report', old_row: { status: 'draft' }, new_row: { status: 'submitted' }, reason: 'r' }),
      row({ id: 2, old_row: { place_id: 'c1', value: 5 }, new_row: { place_id: 'c1', value: 6 }, reason: 'r' }),
      row({ id: 3, table_name: 'daily_report', old_row: { status: 'submitted', note: 'a' }, new_row: { status: 'submitted', note: 'a' }, at: '2026-12-17T11:00:00.000Z' }),
    ], names)
    expect(out).toHaveLength(1)
    expect(out[0].changes.map((c) => c.kind)).toEqual(['status', 'count'])
  })
  it('shows a removed line as going to nothing and menu ids as names', () => {
    const out = toHistory([
      row({ id: 1, old_row: { place_id: 'c1', value: 4 }, new_row: { place_id: 'c1', value: 4, deleted_at: '2026-12-17' }, reason: 'x' }),
      row({ id: 2, table_name: 'daily_report', at: '2026-12-17T12:00:00.000Z', old_row: { menu_option_ids: [] }, new_row: { menu_option_ids: ['m1'] }, reason: 'y' }),
    ], names)
    expect(out[0].changes).toEqual([{ kind: 'menu', from: null, to: 'menu m1' }])
    expect(out[1].changes).toEqual([{ kind: 'count', place: 'place c1', from: '4', to: null }])
  })
})

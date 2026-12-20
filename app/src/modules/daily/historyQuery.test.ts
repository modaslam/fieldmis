import { describe, expect, it } from 'vitest'
import { readHistoryRows, type HistoryClient } from './historyQuery'

// A recording stand-in for the client: what was asked, and the rows it answers with.
function fake(lineIds: string[], audit: object[]) {
  const calls: string[] = []
  const db: HistoryClient = {
    from: (table) => ({
      select: (columns) => ({
        eq: (column, value) => { calls.push(`${table}.eq(${column},${value})`); return Promise.resolve({ data: lineIds.map((id) => ({ id })), error: null }) },
        in: (column, values) => {
          calls.push(`${table}.in(${column},${values.join('|')})`)
          const chain = {
            in: (c2: string, v2: string[]) => { calls.push(`${table}.in(${c2},${v2.join('|')})`); return chain },
            order: (c3: string) => { calls.push(`${table}.order(${c3})`); return Promise.resolve({ data: audit, error: null }) },
          }
          void columns
          return chain
        },
      }),
    }),
  }
  return { db, calls }
}

describe('readHistoryRows', () => {
  it('reads the report\'s line ids first, then audit_log by row id with no jsonb filter', async () => {
    const { db, calls } = fake(['l1', 'l2'], [{ id: 1 }])
    const rows = await readHistoryRows(db, 'r1')
    expect(calls).toEqual([
      'count_line.eq(report_id,r1)',
      'audit_log.in(table_name,daily_report|count_line)',
      'audit_log.in(row_id,r1|l1|l2)',
      'audit_log.order(at)',
    ])
    expect(rows).toHaveLength(1)
  })

  it('asks for the report alone when it has no lines', async () => {
    const { db, calls } = fake([], [])
    await readHistoryRows(db, 'r1')
    expect(calls).toContain('audit_log.in(row_id,r1)')
  })

  it('shows the history of a line that was soft-deleted (its audit rows come back and are used)', async () => {
    const gone = { id: 7, table_name: 'count_line', row_id: 'l1', action: 'update', old_row: { value: 5 }, new_row: { value: 5, deleted_at: 'x' }, reason: 'wrong day', actor_id: null, at: '2026-12-17T10:00:00.000Z' }
    const { db } = fake(['l1'], [gone])
    expect((await readHistoryRows(db, 'r1'))[0].reason).toBe('wrong day')
  })

  it('passes an error up', async () => {
    const db = { from: () => ({ select: () => ({ eq: () => Promise.resolve({ data: null, error: new Error('no') }) }) }) } as unknown as HistoryClient
    await expect(readHistoryRows(db, 'r1')).rejects.toThrow('no')
  })
})

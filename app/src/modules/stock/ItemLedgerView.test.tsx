// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import '../../core/i18n'
import ItemLedgerView from './ItemLedgerView'
import { todayLocal } from './stockLedger'
import type { ItemRow } from './stockDay'
import type { StockData } from './stockScreenData'

afterEach(cleanup)

const move = (id: string, kind: string, qty: number, note: string | null = null) =>
  ({ id, place_id: 'p1', item_id: 'i1', movement_date: todayLocal(), kind, qty, note, deleted_at: null })

function show(movements: ReturnType<typeof move>[]) {
  const data = { movements, uoms: [{ code: 'kg', label: 'Kilogram' }] } as unknown as StockData
  render(<ItemLedgerView data={data} placeId="p1" item={{ id: 'i1', name: 'Rice', uom_code: 'kg' } as ItemRow} onBack={() => {}} />)
}

const cells = (row: HTMLElement) => ['ledger-in', 'ledger-out', 'ledger-balance'].map((id) => within(row).getByTestId(id).textContent)

describe('ItemLedgerView', () => {
  it('writes what came in and what went out in their own columns, with the same decimals all the way down', () => {
    show([move('a', 'opening', 31.5), move('b', 'adjustment', -2.5, 'Spilled'), move('c', 'consumption', -4)])
    const rows = screen.getAllByTestId('ledger-entry')
    expect(rows.map(cells)).toEqual([['31.5', '', '31.5'], ['', '2.5', '29.0'], ['', '4.0', '25.0']])
    expect(rows.find((r) => within(r).queryByText('Spilled'))?.textContent).toContain('Spilled')
    expect(cells(screen.getByTestId('ledger-opening'))).toEqual(['', '', '0.0'])
    expect(screen.getByTestId('ledger-closing').textContent).toContain('25.0')
  })

  it('shows whole numbers without decimals, and a balance below zero in red', () => {
    show([move('a', 'opening', 3), move('b', 'consumption', -5)])
    const last = screen.getAllByTestId('ledger-entry')[1]
    expect(cells(last)).toEqual(['', '5', '-2'])
    expect(within(last).getByTestId('ledger-balance').className).toContain('text-red')
  })
})

import { expect, test } from '@playwright/test'
import { layDown, NEGATIVE_BALANCES, psql, TAKE_AWAY } from './demo-data'

// The demo stock is received before it is used: no kitchen holds a negative balance of any
// item on any day of the month that is laid down.
test.afterAll(() => psql(TAKE_AWAY))

for (const [name, today, month] of [
  ['the month up to today', 'current_date', new Date().toISOString().slice(0, 7) + '-01'],
  ['the month of the final screenshots', '2026-12-16', '2026-12-01'],
] as const) {
  test(`no balance is below zero on any day of ${name}`, () => {
    psql(TAKE_AWAY)
    psql(layDown(today))
    expect(psql(NEGATIVE_BALANCES(month)).trim()).toBe('')
  })
}

test('the checker does see a negative balance', () => {
  psql(TAKE_AWAY)
  psql(layDown('2026-12-16'))
  psql(`insert into stock_movement (id, place_id, item_id, movement_date, kind, qty)
        select ('e2e1a1d0' || substr(md5('x'), 9))::uuid, place_id, item_id, date '2026-12-10', 'wastage', -1000 from stock_movement
         where id::text like 'e2e1a1d0-%' limit 1;`)
  expect(psql(NEGATIVE_BALANCES('2026-12-01')).trim()).not.toBe('')
})

import { expect, test, type Page } from '@playwright/test'
import { goOffline, goOnline, serverAs, signInAs, waitForHook, waitForOfflineReady, waitForOutboxDrain } from './helpers'
import { fx } from './fixture'

function dayAgo(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() - n)
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const VENDOR = 'E2E Corner Shop'

/** Removes the day's rows through the app's own write path. */
async function removeLocally(page: Page, reportId: string, movementIds: string[]) {
  await page.evaluate(async ([report, moves]) => {
    const hook = (window as unknown as { __fieldmisE2E: { write(t: string, r: Record<string, unknown>, o: Record<string, unknown>): Promise<void> } }).__fieldmisE2E
    for (const id of moves as string[]) await hook.write('stock_movement', { id }, { op: 'delete', reason: 'e2e clean up' })
    await hook.write('daily_report', { id: report as string }, { op: 'delete', reason: 'e2e clean up' })
  }, [reportId, movementIds] as const)
}

test('a field user records usage and a receipt offline; the server shows them and the balances agree', async ({ page, context }) => {
  const server = await serverAs('field')
  const { data: existing } = await server.from('daily_report').select('report_date').is('deleted_at', null)
  const taken = new Set((existing ?? []).map((r) => r.report_date as string))
  const day = [1, 2].map(dayAgo).find((d) => !taken.has(d))
  expect(day, 'every recent day already has a report; clear the demo reports to run this').toBeDefined()

  const { data: item } = await server.from('item').select('id, name').eq('name', fx.usage_item).single()
  expect(item, `the demo seed has no ${fx.usage_item}`).not.toBeNull()

  await signInAs(page, 'field')
  await waitForOfflineReady(page)
  await waitForHook(page)
  await waitForOutboxDrain(page)

  await expect(page.locator('[role="group"]').first().getByRole('textbox').first()).toBeVisible()
  await page.getByLabel('Date').fill(day!)
  await expect(page.getByTestId('day-state')).toContainText('Not started')

  let reportId = ''
  let movementIds: string[] = []
  try {
    await goOffline(context)

    // Used today: found by search, since nothing is in stock yet.
    await page.getByLabel('Search other items').fill(fx.usage_item)
    await page.getByLabel(`Used: ${fx.usage_item}`).fill('3')

    // Received today: item, quantity, a vendor typed in, a unit cost.
    await page.getByRole('tab', { name: 'Received today' }).click()
    await page.getByRole('button', { name: 'Add received item' }).click()
    const receipt = page.getByRole('group', { name: 'Received item 1' })
    await receipt.getByLabel('Item').selectOption({ label: fx.usage_item })
    await receipt.getByLabel('Quantity').fill('10')
    await receipt.getByLabel('Vendor').fill(VENDOR)
    await receipt.getByLabel('Unit cost (optional)').fill('2.5')

    // The balance after, on the device, from the local rows only.
    await page.getByRole('tab', { name: 'Used today' }).click()
    await expect(page.getByTestId(`balance-${item!.id}`)).toContainText('left after')
    await expect(page.getByTestId('day-state')).toContainText('Draft saved')
    await expect(page.getByTestId('day-state')).toContainText('Not sent to the server yet')

    const before = await server.from('stock_movement').select('id').eq('item_id', item!.id).is('deleted_at', null)
    const baselineIds = new Set((before.data ?? []).map((r) => r.id as string))

    await goOnline(context)
    await waitForOutboxDrain(page)
    await expect(page.getByTestId('day-state')).toContainText('Sent to the server')

    const { data: reports } = await server.from('daily_report').select('id, place_id').eq('report_date', day!).is('deleted_at', null)
    expect(reports).toHaveLength(1)
    reportId = reports![0].id
    const placeId = reports![0].place_id as string

    const { data: moves } = await server.from('stock_movement').select('id, kind, qty, vendor_id, unit_cost')
      .eq('report_id', reportId).is('deleted_at', null)
    movementIds = (moves ?? []).map((m) => m.id)
    expect(movementIds.some((id) => baselineIds.has(id))).toBe(false)
    expect((moves ?? []).map((m) => [m.kind, Number(m.qty)]).sort()).toEqual([['consumption', -3], ['receipt', 10]])
    const receiptRow = moves!.find((m) => m.kind === 'receipt')!
    expect(Number(receiptRow.unit_cost)).toBe(2.5)

    // The typed vendor was made, waiting for an admin.
    const { data: vendor } = await server.from('vendor').select('id, active').eq('name', VENDOR).is('deleted_at', null)
    expect(vendor).toHaveLength(1)
    expect(vendor![0].active).toBe(false)
    expect(receiptRow.vendor_id).toBe(vendor![0].id)

    // stock_daily on the server shows both.
    const { data: daily, error } = await server.rpc('stock_daily', { p_place: placeId, p_from: day, p_to: day })
    expect(error).toBeNull()
    const row = (daily as { item_id: string; received: number; consumed: number; closing: number }[]).find((r) => r.item_id === item!.id)!
    expect(Number(row.received)).toBe(10)
    expect(Number(row.consumed)).toBe(3)

    // The balance shown on the device is the server's stock_balance.
    const { data: bal } = await server.from('stock_balance').select('qty').eq('place_id', placeId).eq('item_id', item!.id).single()
    await expect(page.getByTestId(`balance-${item!.id}`)).toHaveText(new RegExp(`^${Number(bal!.qty)} \\S+ left after`))
  } finally {
    await goOnline(context)
    if (reportId) {
      await removeLocally(page, reportId, movementIds)
      await waitForOutboxDrain(page)
    }
  }
})

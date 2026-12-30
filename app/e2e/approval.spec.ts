import { expect, test } from '@playwright/test'
import { goOffline, goOnline, localRow, localWrite, serverAs, signInAs, waitForHook, waitForOfflineReady, waitForOutboxDrain } from './helpers'
import { fx } from './fixture'

const NOTE = `E2E approval ${Date.now()}`

// A period 30 days back: inside the 60 days the device syncs, and sorted below the requests other specs make today.
const PERIOD = (() => {
  const d = new Date()
  d.setDate(d.getDate() - 30)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
})()

test('a field user submits, an admin changes one quantity and approves, the field user sees the approved quantities', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const server = await serverAs('field')
  const { data: category } = await server.from('item_category').select('id, label').eq('key', fx.category).single()
  const { data: items } = await server.from('item').select('id, name').eq('category_id', category!.id).is('deleted_at', null).order('name').limit(2)
  const { data: reportPlace } = await server.from('place').select('id').eq('name', fx.fieldPlace).single()
  const { data: root } = await (await serverAs('admin')).from('place').select('id').is('parent_id', null).eq('name', fx.top).single()
  expect(items?.length, `the demo seed needs two ${fx.category} items`).toBe(2)
  const [first, second] = items!

  // The field user submits a request for two items.
  await signInAs(page, 'field')
  await waitForOfflineReady(page)
  await waitForHook(page)
  await waitForOutboxDrain(page)
  const reqId = crypto.randomUUID()
  await localWrite(page, 'requisition', {
    id: reqId, place_id: reportPlace!.id, category_id: category!.id, period_start: PERIOD, period_end: PERIOD, status: 'draft', note: NOTE,
  })
  await localWrite(page, 'requisition_line', { requisition_id: reqId, item_id: first.id, stock_on_hand: 0, qty_requested: 10 })
  await localWrite(page, 'requisition_line', { requisition_id: reqId, item_id: second.id, stock_on_hand: 0, qty_requested: 4 })
  await localWrite(page, 'requisition', { id: reqId, status: 'submitted' })
  await waitForOutboxDrain(page)
  const { data: sent } = await server.from('requisition').select('status').eq('id', reqId)
  expect(sent).toEqual([{ status: 'submitted' }])

  // The admin has a vendor for the category, then decides.
  const adminContext = await browser.newContext()
  const admin = await adminContext.newPage()
  try {
    await signInAs(admin, 'admin')
    await waitForOfflineReady(admin)
    await waitForHook(admin)
    await waitForOutboxDrain(admin)
    const vendorId = crypto.randomUUID()
    const vendorName = `E2E Vendor ${Date.now()}`
    await localWrite(admin, 'vendor', { id: vendorId, place_id: root!.id, name: vendorName, active: true })
    await localWrite(admin, 'vendor_category', { vendor_id: vendorId, category_id: category!.id })
    await waitForOutboxDrain(admin)

    await expect.poll(async () => ((await localRow(admin, 'requisition', reqId)) as { status?: string } | undefined)?.status, { timeout: 30_000 }).toBe('submitted')
    await admin.getByRole('button', { name: 'Orders' }).click()
    await admin.getByRole('tab', { name: 'Approvals' }).click()
    await admin.getByTestId(`approval-${reqId}`).click()

    const decision = admin.getByRole('region', { name: 'Decide on request' })
    await expect(decision.getByTestId(`asked-${first.id}`)).toContainText('10')
    await decision.getByLabel(`Quantity approved: ${first.name}`).fill('7')
    await decision.getByLabel('Vendor').selectOption({ label: vendorName })
    await decision.getByLabel('Note').fill('Fewer, please')
    await decision.getByRole('button', { name: 'Approve' }).click()
    await waitForOutboxDrain(admin)

    const { data: row } = await server.from('requisition').select('status, vendor_id, decision_note').eq('id', reqId).single()
    expect(row).toMatchObject({ status: 'approved', vendor_id: vendorId, decision_note: 'Fewer, please' })
    const { data: lines } = await server.from('requisition_line').select('item_id, qty_approved').eq('requisition_id', reqId)
    const approved = Object.fromEntries(lines!.map((l) => [l.item_id, Number(l.qty_approved)]))
    expect(approved).toEqual({ [first.id]: 7, [second.id]: 4 })
  } finally {
    await adminContext.close()
  }
  // The field user's device syncs when it comes back online, then shows the decision.
  await goOffline(page.context())
  await goOnline(page.context())
  await expect.poll(async () => ((await localRow(page, 'requisition', reqId)) as { status?: string } | undefined)?.status, { timeout: 60_000 }).toBe('approved')
  await page.getByRole('button', { name: 'Orders' }).click()
  await page.getByTestId(`request-${reqId}`).click()
  await expect(page.getByTestId('detail-status')).toHaveText('Approved')
  await expect(page.getByTestId('decision-note')).toHaveText('Fewer, please')
  await expect(page.getByTestId(`approved-${first.id}`)).toContainText('7')
  await expect(page.getByTestId(`approved-${second.id}`)).toContainText('4')
})

test('an admin closes a request that was sent to its vendor', async ({ page }) => {
  const server = await serverAs('admin')
  const { data: category } = await server.from('item_category').select('id').eq('key', fx.category).single()
  const { data: item } = await server.from('item').select('id').eq('category_id', category!.id).is('deleted_at', null).limit(1).single()
  const { data: reportPlace } = await server.from('place').select('id').eq('name', fx.fieldPlace).single()
  const { data: root } = await server.from('place').select('id').is('parent_id', null).eq('name', fx.top).single()

  await signInAs(page, 'admin')
  await waitForHook(page)
  await waitForOutboxDrain(page)
  const reqId = crypto.randomUUID()
  const vendorId = crypto.randomUUID()
  await localWrite(page, 'vendor', { id: vendorId, place_id: root!.id, name: `E2E Vendor ${Date.now()}`, active: true })
  await localWrite(page, 'vendor_category', { vendor_id: vendorId, category_id: category!.id })
  await localWrite(page, 'requisition', {
    id: reqId, place_id: reportPlace!.id, category_id: category!.id, period_start: PERIOD, period_end: PERIOD, status: 'draft', note: NOTE,
  })
  await localWrite(page, 'requisition_line', { requisition_id: reqId, item_id: item!.id, stock_on_hand: 0, qty_requested: 3 })
  for (const step of [{ status: 'submitted' }, { status: 'approved', vendor_id: vendorId }, { status: 'sent' }]) {
    await localWrite(page, 'requisition', { id: reqId, ...step })
  }
  await waitForOutboxDrain(page)

  await page.getByRole('button', { name: 'Orders' }).click()
  await page.getByRole('tab', { name: 'Approvals' }).click()
  await page.getByTestId(`to-close-${reqId}`).click()
  await page.getByRole('button', { name: 'Close request' }).click()
  await expect(page.getByTestId(`to-close-${reqId}`)).toHaveCount(0)
  await waitForOutboxDrain(page)
  const { data: row } = await server.from('requisition').select('status').eq('id', reqId).single()
  expect(row).toEqual({ status: 'closed' })
})

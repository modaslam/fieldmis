import { expect, test } from '@playwright/test'
import { goOffline, goOnline, localWrite, outboxCounts, serverAs, signInAs, waitForHook, waitForOfflineReady, waitForOutboxDrain } from './helpers'
import { fx } from './fixture'

const NOTE = `E2E requisition ${Date.now()}`

function today(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

test('a field user drafts a requisition offline, submits it, and it reaches the server with the balance at creation', async ({ page, context }) => {
  const server = await serverAs('field')
  const { data: category } = await server.from('item_category').select('id, label').eq('key', fx.category).single()
  const { data: item } = await server.from('item').select('id, name').eq('category_id', category!.id).is('deleted_at', null).order('name').limit(1).single()
  const { data: reportPlace } = await server.from('place').select('id').eq('name', fx.fieldPlace).single()
  expect(item, `the demo seed has no ${fx.category} item`).not.toBeNull()

  await signInAs(page, 'field')
  await waitForOfflineReady(page)
  await waitForHook(page)
  await waitForOutboxDrain(page)

  // Stock to count: a receipt the field user records, so the balance is not zero.
  const movementId = crypto.randomUUID()
  await localWrite(page, 'stock_movement', {
    id: movementId, place_id: reportPlace!.id, item_id: item!.id, movement_date: today(), kind: 'receipt', qty: 12.5, note: NOTE,
  })
  await waitForOutboxDrain(page)
  const { data: bal } = await server.from('stock_balance').select('qty').eq('place_id', reportPlace!.id).eq('item_id', item!.id).single()
  const balanceAtCreation = Number(bal!.qty)

  try {
    await goOffline(context)
    await page.getByRole('button', { name: 'Orders' }).click()
    await page.getByRole('button', { name: 'New request' }).click()
    const form = page.getByRole('form', { name: 'New request' })
    await form.getByLabel('Category').selectOption({ label: category!.label })
    // The line shows the balance from the device's own sums, and the average daily use.
    await expect(form.getByTestId(`onhand-${item!.id}`)).toHaveText(String(balanceAtCreation))
    await expect(form.getByTestId(`use-${item!.id}`)).toHaveText('0')
    await expect(form).toContainText('Stock as of')

    await form.getByLabel(`Quantity wanted: ${item!.name}`).fill('20')
    await form.getByLabel('Note').fill(NOTE)
    await form.getByRole('button', { name: 'Save draft' }).click()
    await expect(form.getByRole('status')).toContainText('Draft saved')
    expect((await outboxCounts(page)).pending).toBeGreaterThan(0)
    expect((await server.from('requisition').select('id').eq('note', NOTE)).data).toEqual([])

    await form.getByRole('button', { name: 'Submit' }).click()
    // Back on the list: the request shows as submitted on the device, though the server has not seen it.
    await expect(page.getByRole('button', { name: new RegExp(category!.label) }).first()).toHaveAttribute('data-status', 'submitted')
    expect((await server.from('requisition').select('id').eq('note', NOTE)).data).toEqual([])

    await goOnline(context)
    await waitForOutboxDrain(page)
    await expect.poll(async () => (await server.from('requisition').select('status').eq('note', NOTE)).data?.[0]?.status).toBe('submitted')

    const { data: req } = await server.from('requisition').select('id, place_id, category_id, status').eq('note', NOTE).single()
    expect(req).toMatchObject({ place_id: reportPlace!.id, category_id: category!.id, status: 'submitted' })
    const { data: lines } = await server.from('requisition_line').select('item_id, stock_on_hand, qty_requested').eq('requisition_id', req!.id).is('deleted_at', null)
    expect(lines).toHaveLength(1)
    expect(lines![0].item_id).toBe(item!.id)
    expect(Number(lines![0].qty_requested)).toBe(20)
    // stock_on_hand is the balance when the line was created, as the server's own sum has it.
    expect(Number(lines![0].stock_on_hand)).toBe(balanceAtCreation)
  } finally {
    await goOnline(context)
    await page.evaluate(async (id) => {
      const hook = (window as unknown as { __fieldmisE2E: { write(t: string, r: Record<string, unknown>, o: Record<string, unknown>): Promise<void> } }).__fieldmisE2E
      await hook.write('stock_movement', { id }, { op: 'delete', reason: 'e2e clean up' })
    }, movementId)
    await waitForOutboxDrain(page)
  }
})

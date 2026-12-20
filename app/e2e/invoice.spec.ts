import { expect, test } from '@playwright/test'
import { goOffline, goOnline, localWrite, outboxCounts, serverAs, signInAs, waitForHook, waitForOfflineReady, waitForOutboxDrain } from './helpers'
import { fx } from './fixture'

const NO = `E2E-INV-${Date.now()}`

/** A PNG larger than the 1600 px limit, drawn in the page. */
async function bigPng(page: import('@playwright/test').Page, width: number, height: number): Promise<Buffer> {
  const b64 = await page.evaluate(([w, h]) => {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const g = c.getContext('2d')!
    const grad = g.createLinearGradient(0, 0, w, h)
    grad.addColorStop(0, '#c00')
    grad.addColorStop(1, '#00c')
    g.fillStyle = grad
    g.fillRect(0, 0, w, h)
    return c.toDataURL('image/png').split(',')[1]
  }, [width, height] as const)
  return Buffer.from(b64, 'base64')
}

test('an admin records an invoice with a photo offline; it syncs, the photo opens for the admin and not for a field user of another reporting place', async ({ page, context }) => {
  const server = await serverAs('admin')
  const fieldServer = await serverAs('field')
  const { data: category } = await server.from('item_category').select('id, label').eq('key', fx.category).single()
  const { data: item } = await server.from('item').select('id, name').eq('category_id', category!.id).is('deleted_at', null).order('name').limit(1).single()
  const { data: root } = await server.from('place').select('id').is('parent_id', null).eq('name', fx.top).single()
  // The field user works at their own place, so the invoice goes to another one.
  const { data: reportPlace } = await server.from('place').select('id').eq('name', fx.other_reporting_place).single()
  expect(item, `the demo seed has no ${fx.category} item`).not.toBeNull()

  await signInAs(page, 'admin')
  await waitForOfflineReady(page)
  await waitForHook(page)
  await waitForOutboxDrain(page)

  const vendorId = crypto.randomUUID()
  const vendorName = `E2E Vendor ${Date.now()}`
  await localWrite(page, 'vendor', { id: vendorId, place_id: root!.id, name: vendorName, active: true })
  await waitForOutboxDrain(page)

  const png = await bigPng(page, 2400, 1200)
  let invoiceId = ''
  try {
    await goOffline(context)
    await page.getByRole('button', { name: 'Orders' }).click()
    await page.getByRole('tab', { name: 'Invoices' }).click()
    await page.getByRole('main').getByLabel('Place', { exact: true }).selectOption({ label: fx.other_reporting_place })
    await page.getByRole('button', { name: 'New invoice' }).click()
    const form = page.getByRole('form', { name: 'New invoice' })
    await form.getByLabel('Vendor').selectOption({ label: vendorName })
    await form.getByLabel('Invoice number').fill(NO)
    await form.getByLabel('Total on the invoice').fill('50.50')
    const currency = form.getByLabel('Currency')
    if (await currency.isEditable()) await currency.fill('USD')
    await form.getByLabel('Item 1', { exact: true }).selectOption({ label: item!.name })
    await form.getByLabel('Quantity, item 1').fill('10')
    await form.getByLabel('Unit price, item 1').fill('5.05')
    // The line total is calculated, not typed.
    await expect(form.getByTestId('line-total-1')).toHaveText('50.50')
    await form.getByTestId('photo-file').setInputFiles({ name: 'invoice.png', mimeType: 'image/png', buffer: png })
    await expect(form.getByRole('img', { name: 'Photo of the invoice' })).toBeVisible()
    await form.getByRole('button', { name: 'Also record these as stock received' }).click()
    await form.getByRole('button', { name: 'Save invoice' }).click()

    // Back on the list, offline: the invoice shows on the device and the server has not seen it.
    const row = page.getByRole('button', { name: new RegExp(NO) })
    await expect(row).toBeVisible()
    expect((await outboxCounts(page)).pending).toBeGreaterThan(0)
    expect((await server.from('invoice').select('id').eq('invoice_no', NO)).data).toEqual([])
    invoiceId = (await row.getAttribute('data-testid'))!.replace('invoice-', '')

    await goOnline(context)
    await waitForOutboxDrain(page)
    await expect.poll(async () => (await server.from('invoice').select('image_path').eq('invoice_no', NO)).data?.[0]?.image_path, { timeout: 30_000 })
      .toBe(`${reportPlace!.id}/${invoiceId}.jpg`)
    await waitForOutboxDrain(page)

    const { data: inv } = await server.from('invoice').select('*').eq('invoice_no', NO).single()
    expect(inv).toMatchObject({
      id: invoiceId, place_id: reportPlace!.id, vendor_id: vendorId, currency_code: expect.any(String), status: 'recorded', flags: [],
    })
    expect(Number(inv!.total_amount)).toBe(50.5)
    const { data: lines } = await server.from('invoice_line').select('item_id, qty, unit_price, line_total').eq('invoice_id', invoiceId).is('deleted_at', null)
    expect(lines).toHaveLength(1)
    expect([Number(lines![0].qty), Number(lines![0].unit_price), Number(lines![0].line_total)]).toEqual([10, 5.05, 50.5])
    const { data: receipts } = await server.from('stock_movement').select('kind, qty, vendor_id, unit_cost').eq('invoice_id', invoiceId).is('deleted_at', null)
    expect(receipts).toHaveLength(1)
    expect(receipts![0]).toMatchObject({ kind: 'receipt', vendor_id: vendorId })
    expect(Number(receipts![0].qty)).toBe(10)

    // The photo is in Storage, scaled down on the device, and opens for the admin.
    const stored = await server.storage.from('invoices').download(inv!.image_path)
    expect(stored.error).toBeNull()
    const bytes = Buffer.from(await stored.data!.arrayBuffer()).toString('base64')
    const size = await page.evaluate(async (b64) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob())
      return { width: bmp.width, height: bmp.height }
    }, bytes)
    expect(size).toEqual({ width: 1600, height: 800 })
    await row.click()
    await expect(page.getByRole('img', { name: 'Photo of the invoice' })).toBeVisible()

    // A field user of another reporting place can neither read the row nor open the photo.
    expect((await fieldServer.from('invoice').select('id').eq('invoice_no', NO)).data).toEqual([])
    const refused = await fieldServer.storage.from('invoices').download(inv!.image_path)
    expect(refused.data).toBeNull()
    expect(refused.error).not.toBeNull()
  } finally {
    await goOnline(context)
    if (invoiceId) {
      const { data: lines } = await server.from('invoice_line').select('id').eq('invoice_id', invoiceId)
      const { data: moves } = await server.from('stock_movement').select('id').eq('invoice_id', invoiceId)
      await page.evaluate(async ([ids, lineIds, moveIds]) => {
        const hook = (window as unknown as { __fieldmisE2E: { write(t: string, r: Record<string, unknown>, o: Record<string, unknown>): Promise<void> } }).__fieldmisE2E
        for (const id of moveIds) await hook.write('stock_movement', { id }, { op: 'delete', reason: 'e2e clean up' })
        for (const id of lineIds) await hook.write('invoice_line', { id }, { op: 'delete' })
        await hook.write('invoice', { id: ids }, { op: 'delete' })
      }, [invoiceId, (lines ?? []).map((l) => l.id), (moves ?? []).map((m) => m.id)] as const)
      await waitForOutboxDrain(page)
    }
  }
})

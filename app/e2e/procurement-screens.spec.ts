import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { fx } from './fixture'
import { localWrite, serverAs, signInAs, waitForHook, waitForOfflineReady, waitForOutboxDrain } from './helpers'

// Requests and invoices (T49): screenshots for the design check.
// Pictures go to docs/design/screens/T49.
const SHOTS = resolve(import.meta.dirname, '../../docs/design/screens/T49')
const PHONE = { width: 390, height: 844 }
const WIDE = { width: 1280, height: 800 }
const MARK = `E2E screens ${Date.now()}`

test.beforeAll(() => mkdirSync(SHOTS, { recursive: true }))

async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled', fullPage: true })
}

async function ready(page: Page, role: 'field' | 'admin') {
  await signInAs(page, role)
  await waitForOfflineReady(page)
  await waitForHook(page)
  await waitForOutboxDrain(page)
}

async function orders(page: Page) {
  const bar = page.getByRole('navigation').getByRole('button', { name: 'Orders', exact: true }).first()
  const onBar = await bar.waitFor({ timeout: 3000 }).then(() => true, () => false)
  if (onBar) return bar.click()
  await page.getByRole('navigation').getByRole('button', { name: 'More' }).click()
  await page.getByRole('dialog', { name: 'More' }).getByRole('button', { name: 'Orders', exact: true }).click()
}

test('requests, approvals and invoices as screens', async ({ browser }) => {
  test.skip(!fx.hasPersona('admin'), `the ${fx.project} demo has no admin`)
  test.setTimeout(180_000)
  const server = await serverAs('admin')
  const { data: category } = await server.from('item_category').select('id, label').eq('key', fx.category).single()
  const { data: items } = await server.from('item').select('id, name').eq('category_id', category!.id).is('deleted_at', null).order('name').limit(2)
  const { data: fieldPlace } = await server.from('place').select('id').eq('name', fx.fieldPlace).single()
  const { data: root } = await server.from('place').select('id').is('parent_id', null).eq('name', fx.top).single()
  const { data: prices } = await server.from('item_price').select('item_id, price').in('item_id', items!.map((i) => i.id)).is('valid_to', null)
  expect(items!.length, `the demo seed has no ${fx.category} items`).toBe(2)
  const [first, second] = items!
  const reqId = crypto.randomUUID()
  const today = new Date().toISOString().slice(0, 10)

  // The field user's request form, then the same request once submitted.
  const fieldCtx = await browser.newContext({ viewport: PHONE })
  const field = await fieldCtx.newPage()
  try {
    await ready(field, 'field')
    await orders(field)
    await field.getByRole('button', { name: 'New request' }).click()
    const form = field.getByRole('form', { name: 'New request' })
    await form.getByLabel('Category').selectOption({ label: category!.label })
    await form.getByLabel(`Quantity wanted: ${first.name}`).fill('10')
    await form.getByLabel('Note').fill(MARK)
    await shot(field, 'request-form-phone')
    await form.getByRole('button', { name: 'Back' }).click()

    await localWrite(field, 'requisition', {
      id: reqId, place_id: fieldPlace!.id, category_id: category!.id, period_start: today, period_end: today, status: 'draft', note: MARK,
    })
    await localWrite(field, 'requisition_line', { requisition_id: reqId, item_id: first.id, stock_on_hand: 0, qty_requested: 10 })
    await localWrite(field, 'requisition_line', { requisition_id: reqId, item_id: second.id, stock_on_hand: 0, qty_requested: 4 })
    await localWrite(field, 'requisition', { id: reqId, status: 'submitted' })
    await waitForOutboxDrain(field)
    await field.getByTestId(`request-${reqId}`).click()
    await expect(field.getByTestId('detail-status')).toHaveText('Submitted')
    await shot(field, 'request-submitted-phone')
  } finally {
    await fieldCtx.close()
  }

  // The admin: a vendor for the category, the queue, the decision, and invoices.
  const adminCtx = await browser.newContext({ viewport: WIDE })
  const admin = await adminCtx.newPage()
  try {
    await ready(admin, 'admin')
    const vendorId = crypto.randomUUID()
    await localWrite(admin, 'vendor', { id: vendorId, place_id: root!.id, name: `${MARK} vendor`, active: true })
    await localWrite(admin, 'vendor_category', { vendor_id: vendorId, category_id: category!.id })
    await waitForOutboxDrain(admin)
    await expect.poll(async () => (await server.from('requisition').select('status').eq('id', reqId)).data?.[0]?.status, { timeout: 30_000 }).toBe('submitted')

    await orders(admin)
    await admin.getByRole('tab', { name: 'Approvals' }).click()
    await expect(admin.getByTestId(`approval-${reqId}`)).toBeVisible()
    await shot(admin, 'approvals-queue-1280')

    await admin.setViewportSize(PHONE)
    await admin.getByTestId(`approval-${reqId}`).click()
    const decision = admin.getByRole('region', { name: 'Decide on request' })
    await decision.getByLabel(`Quantity approved: ${first.name}`).fill('7')
    await shot(admin, 'approval-detail-phone')

    // The invoice form, then a flagged invoice: a price well over the standard one.
    await admin.getByRole('button', { name: 'Back' }).click()
    await admin.getByRole('tab', { name: 'Invoices' }).click()
    await admin.getByRole('button', { name: 'New invoice' }).click()
    const invoice = admin.getByRole('form', { name: 'New invoice' })
    await invoice.getByLabel('Vendor').selectOption({ label: `${MARK} vendor` })
    await invoice.getByLabel('Invoice number').fill(`${MARK}-draft`)
    await invoice.getByLabel('Item 1', { exact: true }).selectOption({ label: first.name })
    await invoice.getByLabel('Quantity, item 1').fill('5')
    await invoice.getByLabel('Unit price, item 1').fill('12.50')
    await shot(admin, 'invoice-form-phone')
    await invoice.getByRole('button', { name: 'Back' }).click()

    const priced = (prices ?? [])[0]
    const itemId = priced?.item_id ?? first.id
    const unit = priced ? Number(priced.price) * 2 : 20
    const invoiceId = crypto.randomUUID()
    await localWrite(admin, 'invoice', {
      id: invoiceId, place_id: fieldPlace!.id, vendor_id: vendorId, invoice_no: `${MARK}-flagged`, invoice_date: today,
      total_amount: unit * 5, currency_code: 'USD', status: 'recorded',
    })
    await localWrite(admin, 'invoice_line', { invoice_id: invoiceId, item_id: itemId, qty: 5, unit_price: unit, line_total: unit * 5 })
    await waitForOutboxDrain(admin)
    await expect.poll(async () => (await server.from('invoice').select('flags').eq('id', invoiceId)).data?.[0]?.flags?.length, { timeout: 30_000 }).toBeGreaterThan(0)
    await admin.getByLabel('Place', { exact: true }).selectOption({ label: fx.fieldPlace }).catch(() => undefined)
    await expect(admin.getByTestId(`flagged-${invoiceId}`)).toBeVisible({ timeout: 30_000 })
    await admin.getByTestId(`invoice-${invoiceId}`).click()
    await expect(admin.getByTestId('invoice-flags')).toBeVisible()
    await shot(admin, 'invoice-flagged-phone')
  } finally {
    await adminCtx.close()
  }
})

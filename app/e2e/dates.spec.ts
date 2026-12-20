import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { fx } from './fixture'
import { localWrite, serverAs, signInAs, waitForHook, waitForOfflineReady, waitForOutboxDrain } from './helpers'

// Dates in words (T53): a request's period reads "Dec 28 to Jan 3", not two ISO dates.
// Pictures go to docs/design/screens/T53.
const SHOTS = resolve(import.meta.dirname, '../../docs/design/screens/T53')
const MARK = `E2E dates ${Date.now()}`

test.beforeAll(() => mkdirSync(SHOTS, { recursive: true }))

async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled', fullPage: true })
}

test('a request shows its period in words', async ({ browser }) => {
  test.setTimeout(120_000)
  const server = await serverAs('admin')
  const { data: category } = await server.from('item_category').select('id').eq('key', fx.category).single()
  const { data: items } = await server.from('item').select('id').eq('category_id', category!.id).is('deleted_at', null).limit(1)
  const { data: fieldPlace } = await server.from('place').select('id').eq('name', fx.fieldPlace).single()
  const reqId = crypto.randomUUID()
  // Two days either side of a month end that has passed or is near: any real range will do.
  const start = '2026-12-28'
  const end = '2027-01-03'

  for (const [name, size] of [['phone', { width: 390, height: 844 }], ['wide', { width: 1280, height: 800 }]] as const) {
    const ctx = await browser.newContext({ viewport: size })
    const page = await ctx.newPage()
    try {
      await signInAs(page, 'field')
      await waitForOfflineReady(page)
      await waitForHook(page)
      await waitForOutboxDrain(page)
      if (name === 'phone') {
        await localWrite(page, 'requisition', {
          id: reqId, place_id: fieldPlace!.id, category_id: category!.id, period_start: start, period_end: end, status: 'draft', note: MARK,
        })
        await localWrite(page, 'requisition_line', { requisition_id: reqId, item_id: items![0].id, stock_on_hand: 0, qty_requested: 3 })
        await localWrite(page, 'requisition', { id: reqId, status: 'submitted' })
        await waitForOutboxDrain(page)
      }
      const bar = page.getByRole('navigation').getByRole('button', { name: 'Orders', exact: true }).first()
      if (await bar.waitFor({ timeout: 3000 }).then(() => true, () => false)) await bar.click()
      else {
        await page.getByRole('navigation').getByRole('button', { name: 'More' }).click()
        await page.getByRole('dialog', { name: 'More' }).getByRole('button', { name: 'Orders', exact: true }).click()
      }
      await page.getByTestId(`request-${reqId}`).click()
      await expect(page.getByText('Dec 28, 2026 to Jan 3, 2027')).toBeVisible()
      await expect(page.getByText(start)).toHaveCount(0)
      await shot(page, `request-detail-${name}`)
    } finally {
      await ctx.close()
    }
  }
})

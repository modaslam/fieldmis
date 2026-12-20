import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { fx } from './fixture'
import { serverAs, signInAs, waitForHook, waitForOfflineReady, waitForOutboxDrain } from './helpers'

// T54: a kitchen that holds stock sees its items as rows in the day's entry,
// without typing in the search box. Pictures go to docs/design/screens/T54.
const SHOTS = resolve(import.meta.dirname, '../../docs/design/screens/T54')
const PHONE = { width: 390, height: 844 }

test.beforeAll(() => mkdirSync(SHOTS, { recursive: true }))

async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  await page.locator('[role="tablist"]').evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await page.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled' })
}

test('a kitchen with stock lists its items as rows, and the quantity moves "left after"', async ({ page }) => {
  test.setTimeout(120_000)
  const admin = await serverAs('admin')
  const kitchen = (await admin.from('place').select('id').eq('name', fx.fieldPlace).is('deleted_at', null).single()).data!
  const item = (await admin.from('item').select('id').eq('name', fx.usage_item).single()).data!

  // Opening stock of 12 at the kitchen, made through sync_push as the app writes, taken away at the end.
  const stockId = crypto.randomUUID()
  const today = new Date()
  const p = (x: number) => String(x).padStart(2, '0')
  const date = `${today.getFullYear()}-${p(today.getMonth() + 1)}-${p(today.getDate())}`
  const push = async (op: 'upsert' | 'delete', row: Record<string, unknown>) => {
    const { data, error } = await admin.rpc('sync_push', {
      p_mutations: [{ mutation_id: crypto.randomUUID(), op, table: 'stock_movement', row }],
    })
    expect(error).toBeNull()
    expect((data as { status: string }[]).every((d) => d.status === 'applied' || d.status === 'overwrote'), JSON.stringify(data)).toBe(true)
  }
  await push('upsert', { id: stockId, place_id: kitchen.id, item_id: item.id, movement_date: date, kind: 'opening', qty: 12 })

  try {
    await page.setViewportSize(PHONE)
    await signInAs(page, 'field')
    await waitForOfflineReady(page)
    await waitForHook(page)
    await waitForOutboxDrain(page)
    await expect(page.getByTestId('day-state')).toBeVisible()

    // The row is there with its balance, and the search box has not been touched.
    const balance = page.getByTestId(`balance-${item.id}`)
    await expect(balance).toHaveText(/^12 \S+ left after/)
    await expect(page.getByLabel('Search other items')).toHaveCount(0)
    await expect(page.getByLabel(`Used: ${fx.usage_item}`)).toBeVisible()
    await shot(page, 'used-390')

    // A quantity changes what is left after.
    await page.getByLabel(`Used: ${fx.usage_item}`).fill('5')
    await expect(balance).toHaveText(/^7 \S+ left after/)

    // Received today: the same pattern, item by item.
    await page.getByRole('tab', { name: 'Received today' }).click()
    await shot(page, 'received-390')
  } finally {
    // The draft the quantity started: its movements and the report, through the app's own write path.
    const field = await serverAs('field')
    const { data: reports } = await field.from('daily_report').select('id').eq('report_date', date).is('deleted_at', null)
    for (const r of reports ?? []) {
      const { data: moves } = await field.from('stock_movement').select('id').eq('report_id', r.id).is('deleted_at', null)
      await page.evaluate(async ([report, moveIds]) => {
        const hook = (window as unknown as { __fieldmisE2E: { write(t: string, r: Record<string, unknown>, o: Record<string, unknown>): Promise<void> } }).__fieldmisE2E
        for (const id of moveIds as string[]) await hook.write('stock_movement', { id }, { op: 'delete', reason: 'e2e clean up' })
        await hook.write('daily_report', { id: report as string }, { op: 'delete', reason: 'e2e clean up' })
      }, [r.id as string, (moves ?? []).map((m) => m.id as string)] as const)
    }
    await waitForOutboxDrain(page)
    await push('delete', { id: stockId })
  }
})

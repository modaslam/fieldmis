import { expect, test, type Page } from '@playwright/test'
import { serverAs, signInAs, waitForHook, waitForOutboxDrain } from './helpers'
import { fx } from './fixture'
import { prepareShots, shotsDir, shotTo } from './shots'

const SHOTS = shotsDir('T46')
test.beforeAll(() => prepareShots(SHOTS))
async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ ...shotTo(SHOTS, `${name}.png`), animations: 'disabled', fullPage: true })
}

const NOTE = 'E2E stock count correction'

test('a manager records an adjustment with a note and the balance changes', async ({ page }) => {
  const server = await serverAs('manager')
  const { data: item } = await server.from('item').select('id, name').eq('name', fx.adjust_item).is('deleted_at', null).maybeSingle()
  expect(item, `the demo seed has no ${fx.adjust_item}`).not.toBeNull()

  await signInAs(page, 'manager')
  await waitForHook(page)
  await page.getByRole('link', { name: 'Stock' }).or(page.getByRole('button', { name: 'Stock' })).first().click()
  await expect(page.getByRole('heading', { name: 'Stock', level: 1 })).toBeVisible()

  // What the screen shows for this item before: its balance, or nothing yet.
  // The adjustment button appears only once the place's stock has loaded;
  // before that the list is not there and an existing balance would read as 0.
  await expect(page.getByRole('button', { name: 'Opening stock / adjustment' })).toBeVisible()
  const cell = page.getByTestId(`balance-${item!.id}`)
  const before = (await cell.count()) > 0 ? parseFloat((await cell.textContent()) ?? '0') : 0

  let createdId = ''
  try {
    await page.getByRole('button', { name: 'Opening stock / adjustment' }).click()
    const form = page.getByRole('form', { name: 'Opening stock / adjustment' })
    await form.getByLabel('Item').selectOption({ label: item!.name as string })
    await form.getByLabel('Direction').selectOption({ label: 'Add to stock' })
    await form.getByLabel(/^Quantity/).fill('7.5')

    // An adjustment without a note is refused on the screen.
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form.getByText(/needs a note/)).toBeVisible()

    await form.getByLabel(/^Note/).fill(NOTE)
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form.getByRole('status')).toContainText('Saved')
    await waitForOutboxDrain(page)
    await form.getByRole('button', { name: 'Close' }).click()

    // On the server: one adjustment row with the note, and the balance moved by it.
    const { data: rows } = await server.from('stock_movement').select('id, place_id, kind, qty, note')
      .eq('item_id', item!.id).eq('note', NOTE).is('deleted_at', null)
    expect(rows).toHaveLength(1)
    createdId = rows![0].id as string
    expect(rows![0].kind).toBe('adjustment')
    expect(Number(rows![0].qty)).toBe(7.5)
    const place = rows![0].place_id as string
    const { data: after } = await server.from('stock_balance').select('qty').eq('place_id', place).eq('item_id', item!.id).single()
    expect(Number(after!.qty)).toBe(before + 7.5)

    // The list shows the new balance, and the item's ledger shows the movement.
    await expect(page.getByTestId(`balance-${item!.id}`)).toContainText(`${Number(after!.qty)} `)
    await page.getByTestId(`balance-row-${item!.id}`).click()
    const entry = page.getByTestId('ledger-entry').filter({ hasText: NOTE })
    await expect(entry.getByTestId('ledger-in')).toHaveText(/^7\.50*$/)
    await expect(entry.getByTestId('ledger-out')).toBeEmpty()
    await expect(page.getByTestId('ledger-closing')).toContainText(String(Number(after!.qty)))
  } finally {
    if (createdId) {
      await page.evaluate(async (id) => {
        const hook = (window as unknown as { __fieldmisE2E: { write(t: string, r: Record<string, unknown>, o: Record<string, unknown>): Promise<void> } }).__fieldmisE2E
        await hook.write('stock_movement', { id }, { op: 'delete', reason: 'e2e clean up' })
      }, createdId)
      await waitForOutboxDrain(page)
    }
  }
})

test('screenshots: balances, one ledger and the adjustment form', async ({ page }) => {
  const server = await serverAs('manager')
  const { data: item } = await server.from('item').select('id, name').eq('name', fx.adjust_item).is('deleted_at', null).maybeSingle()
  expect(item).not.toBeNull()
  const shotNote = 'E2E screenshot stock'
  await page.setViewportSize({ width: 390, height: 844 })
  await signInAs(page, 'manager')
  await waitForHook(page)
  await page.getByRole('link', { name: 'Stock' }).or(page.getByRole('button', { name: 'Stock' })).first().click()
  await expect(page.getByRole('button', { name: 'Opening stock / adjustment' })).toBeVisible()
  let createdId = ''
  try {
    // Put something on the shelf so the balances and the ledger have rows.
    await page.getByRole('button', { name: 'Opening stock / adjustment' }).click()
    const form = page.getByRole('form', { name: 'Opening stock / adjustment' })
    await shot(page, 'adjustment-form-phone')
    await form.getByLabel('Item').selectOption({ label: item!.name as string })
    await form.getByLabel(/^Quantity/).fill('12')
    await form.getByLabel(/^Note/).fill(shotNote)
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form.getByRole('status')).toContainText('Saved')
    await waitForOutboxDrain(page)
    await form.getByRole('button', { name: 'Close' }).click()
    const { data: rows } = await server.from('stock_movement').select('id').eq('item_id', item!.id).eq('note', shotNote).is('deleted_at', null)
    createdId = rows![0].id as string

    await expect(page.getByTestId(`balance-${item!.id}`)).toBeVisible()
    await shot(page, 'balances-phone')
    await page.setViewportSize({ width: 1280, height: 800 })
    await shot(page, 'balances-1280')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByTestId(`balance-row-${item!.id}`).click()
    await expect(page.getByTestId('ledger-closing')).toBeVisible()
    await shot(page, 'ledger-phone')
  } finally {
    if (createdId) {
      await page.evaluate(async (id) => {
        const hook = (window as unknown as { __fieldmisE2E: { write(t: string, r: Record<string, unknown>, o: Record<string, unknown>): Promise<void> } }).__fieldmisE2E
        await hook.write('stock_movement', { id }, { op: 'delete', reason: 'e2e clean up' })
      }, createdId)
      await waitForOutboxDrain(page)
    }
  }
})

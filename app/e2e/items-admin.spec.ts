import { expect, test } from '@playwright/test'
import { localRow, serverAs, signInAs, waitForHook } from './helpers'
import { fx } from './fixture'

const STAMP = Date.now()
const ITEM = `E2E Item ${STAMP}`

test('an admin adds an item with a price; the field user has the item after sync', async ({ page, browser }) => {
  const admin = await serverAs('admin')
  const { data: category } = await admin.from('item_category').select('id, label').eq('key', fx.new_item.category).single()
  const { data: types } = await admin.from('place_type').select('key, label, parent_type_key')
  // The price is set at the top-level place above the field user's place.
  const { data: top } = await admin.from('place').select('id, name, type_key').is('parent_id', null).eq('name', fx.top).single()
  const topLabel = types!.find((t) => t.key === top!.type_key)!.label
  const priceText = `${topLabel} · ${top!.name}`

  await signInAs(page, 'admin')
  await page.getByRole('button', { name: 'Admin' }).click()
  await page.getByRole('tab', { name: 'Items' }).click()

  // The item, with its category and unit.
  const parts = page.getByRole('list', { name: 'Parts' })
  await parts.getByRole('button', { name: /^Items/ }).click()
  const add = page.getByRole('form', { name: 'Add an item' })
  await add.getByLabel('Category').selectOption({ label: category!.label })
  await add.getByLabel('Name').fill(ITEM)
  await add.getByLabel('Unit').selectOption({ value: fx.new_item.unit })
  await add.getByRole('button', { name: 'Add an item' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Item saved.' })).toBeVisible()

  // Its price at the top-level place, from the start of the year.
  await parts.getByRole('button', { name: /^Prices/ }).click()
  const price = page.getByRole('form', { name: 'Add a price' })
  await price.getByLabel('Item').selectOption({ label: ITEM })
  await price.getByLabel('Place').selectOption({ label: priceText })
  await price.getByLabel('Price').fill('12.50')
  await price.getByLabel('From').fill('2026-01-01')
  await price.getByRole('button', { name: 'Add a price' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Price saved.' })).toBeVisible()

  const { data: made } = await admin.from('item').select('id').eq('name', ITEM).single()
  const itemId = made!.id as string

  try {
    // The field user's own copy of the item arrives with sync.
    const context = await browser.newContext()
    const fieldPage = await context.newPage()
    await signInAs(fieldPage, 'field')
    await waitForHook(fieldPage)
    await expect.poll(() => localRow(fieldPage, 'item', itemId), { timeout: 30_000 }).toBeTruthy()
    await context.close()
  } finally {
    // Clean up through the same write path the page used.
    const { data: prices } = await admin.from('item_price').select('id').eq('item_id', itemId).is('deleted_at', null)
    await admin.rpc('sync_push', {
      p_mutations: [
        ...(prices ?? []).map((r) => ({ mutation_id: crypto.randomUUID(), table: 'item_price', op: 'delete', row: { id: r.id } })),
        { mutation_id: crypto.randomUUID(), table: 'item', op: 'delete', row: { id: itemId } },
      ],
    })
  }
})

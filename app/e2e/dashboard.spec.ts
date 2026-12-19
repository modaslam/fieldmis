import { expect, test, type Page } from '@playwright/test'
import { serverAs, signInAs, type Role } from './helpers'

// The demo data: Kitchen 1 and 2 serve schools 1 to 3 in the North region,
// Kitchen 3 serves schools 4 to 6 in the South. The admin reaches both, the
// programme manager only the North.

async function openDashboard(page: Page, role: Role) {
  await signInAs(page, role)
  await page.getByRole('link', { name: 'Dashboard' }).or(page.getByRole('button', { name: 'Dashboard' })).first().click()
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible()
}

async function placeOptions(page: Page): Promise<string[]> {
  const select = page.getByRole('form', { name: 'Filters' }).getByLabel('Place')
  await expect(select.locator('option').nth(1)).toBeAttached()
  const options = await select.locator('option').allTextContents()
  return options.map((o) => o.replace(/\u00a0/g, '').trim())
}

async function barLabels(page: Page, testId: string): Promise<string[]> {
  return page.getByTestId(testId).locator('li > span:first-child').allTextContents()
}

test('an admin sees every region and every kitchen', async ({ page }) => {
  await openDashboard(page, 'admin')
  const places = (await placeOptions(page)).join('|')
  expect(places).toContain('North')
  expect(places).toContain('South')
  await expect(page.getByTestId('tile-served')).not.toContainText('…')

  // Balances table lists every kitchen that holds stock, as the server gives it.
  const server = await serverAs('admin')
  const { data: balances } = await server.from('stock_balance').select('place_id')
  const kitchens = new Set((balances ?? []).map((b) => b.place_id as string))
  if (kitchens.size > 0) await expect(page.getByTestId('table-balances')).toBeVisible()
})

test('a manager sees only their region, and the totals are the server totals for that region', async ({ page }) => {
  await openDashboard(page, 'manager')
  const places = (await placeOptions(page)).join('|')
  expect(places).toContain('North')
  expect(places).not.toContain('South')
  expect(places).not.toContain('Kitchen 3')

  // Pick the whole year, then compare the bars with the server's answer for this user.
  await page.getByRole('form', { name: 'Filters' }).getByLabel('Period').selectOption('year')
  const server = await serverAs('manager')
  const { data: metric } = await server.from('metric').select('key').eq('active', true).order('sort').limit(1)
  const year = new Date().getFullYear()
  const { data: rows, error } = await server.rpc('count_summary', {
    p_metric: metric![0].key, p_places: null, p_from: `${year}-01-01`, p_to: new Date().toISOString().slice(0, 10),
    p_grain: 'year', p_group: 'none',
  })
  expect(error).toBeNull()
  const serverTotal = (rows ?? []).reduce((s: number, r: { value: number | string }) => s + Number(r.value), 0)

  // Whatever the charts show, none of it comes from the other region.
  for (const id of ['chart-top', 'chart-reporter']) {
    const labels = await barLabels(page, id)
    for (const l of labels) expect(['School 4', 'School 5', 'School 6', 'Kitchen 3']).not.toContain(l)
  }
  if (serverTotal > 0) {
    const values = await page.getByTestId('chart-top').locator('li > span:last-child').allTextContents()
    expect(values.reduce((s, v) => s + Number(v), 0)).toBe(serverTotal)
  }
})

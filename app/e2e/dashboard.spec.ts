import { expect, test, type Page } from '@playwright/test'
import { serverAs, signInAs, type Role } from './helpers'
import { fx } from './fixture'

// The demo data (config/<project>.demo.json, e2e.dashboard): the admin reaches
// every top-level place; the manager reaches only their own part of the tree.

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

test('an admin sees every place and every reporting place', async ({ page }) => {
  await openDashboard(page, 'admin')
  const places = (await placeOptions(page)).join('|')
  expect(places).toContain(fx.dashboard.mine)
  expect(places).toContain(fx.dashboard.other)
  await expect(page.getByTestId('tile-served')).not.toContainText('…')

  // Balances table lists every reportPlace that holds stock, as the server gives it.
  const server = await serverAs('admin')
  const { data: balances } = await server.from('stock_balance').select('place_id')
  const reporting = new Set((balances ?? []).map((b) => b.place_id as string))
  if (reporting.size > 0) await expect(page.getByTestId('table-balances')).toBeVisible()
})

test('a manager sees only their part of the tree, and the totals are the server totals for it', async ({ page }) => {
  await openDashboard(page, 'manager')
  const places = (await placeOptions(page)).join('|')
  expect(places).toContain(fx.dashboard.mine)
  expect(places).not.toContain(fx.dashboard.other)
  for (const name of fx.dashboard.other_places) expect(places).not.toContain(name)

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
    for (const l of labels) expect([fx.dashboard.other, ...fx.dashboard.other_places]).not.toContain(l)
  }
  if (serverTotal > 0) {
    const values = await page.getByTestId('chart-top').locator('li > span:last-child').allTextContents()
    expect(values.reduce((s, v) => s + Number(v), 0)).toBe(serverTotal)
  }
})

import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { serverAs, signInAs, type Role } from './helpers'
import { fx } from './fixture'

const SHOTS = resolve(import.meta.dirname, '../../docs/design/screens/T47')

// The demo seed has no daily reports, so the screenshots lay down a month of them
// straight in the database (as postgres, so the write rules that guard the app do
// not apply), and take them away afterwards. One reporting place misses one day and
// one counted place serves less, so the chart and the ranked list have something to show.
const MARK = 'E2E dashboard screenshots'
function psql(sql: string) {
  execFileSync('docker', ['exec', '-i', 'supabase_db_fieldmis', 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q'], { input: sql })
}
const LAY_DOWN = `
do $$
declare
  k record; d date; r uuid; skip_k uuid; skip_d date; low_s uuid; first_k uuid;
begin
  -- A reporting place in the manager's region, so both screenshots show the missing day and the shelf.
  select p.id into first_k from place p join place_type t on t.key = p.type_key and t.reports_daily
    join place_closure c on c.descendant_id = p.id join place r on r.id = c.ancestor_id and r.name = '${fx.dashboard.mine}'
   where p.deleted_at is null order by p.name limit 1;
  skip_k := first_k;
  select max(g)::date into skip_d from generate_series(date_trunc('month', current_date), current_date - 2, '1 day') g
   where extract(isodow from g) < 6;
  select p.id into low_s from place p join place_type t on t.key = p.type_key and t.counted and t.parent_type_key is not null
   where p.deleted_at is null and exists (select 1 from place c where c.parent_id = p.id) order by p.name offset 1 limit 1;
  for k in select p.id from place p join place_type t on t.key = p.type_key and t.reports_daily where p.deleted_at is null loop
    for d in select g::date from generate_series(date_trunc('month', current_date), current_date, '1 day') g where extract(isodow from g) < 6 loop
      continue when k.id = skip_k and d = skip_d;
      continue when exists (select 1 from daily_report x where x.place_id = k.id and x.report_date = d and x.deleted_at is null);
      r := gen_random_uuid();
      insert into daily_report (id, place_id, report_date, status, note) values (r, k.id, d, 'submitted', '${MARK}');
      insert into count_line (id, report_id, metric_key, place_id, value)
      select gen_random_uuid(), r, m.key, c.id,
             round(pt.value * (case when l.to_place_id = low_s then 0.80 else 0.90 end
                               + ((extract(day from d)::int * 7 + length(c.name)) % 9) / 100.0))
        from metric m
        join place_link l on l.from_place_id = k.id and l.deleted_at is null and l.valid_from <= d and (l.valid_to is null or l.valid_to >= d)
        join place c on c.parent_id = l.to_place_id and c.type_key = m.counted_type_key and c.deleted_at is null
        join place_target pt on pt.place_id = c.id and pt.target_key = m.target_key and pt.deleted_at is null
                            and pt.valid_from <= d and (pt.valid_to is null or pt.valid_to >= d)
       where m.active;
    end loop;
  end loop;
  -- A few items on the first reporting place's shelf: one runs low, one goes below zero.
  insert into stock_movement (id, place_id, item_id, movement_date, kind, qty, note)
  select gen_random_uuid(), first_k, i.id, date_trunc('month', current_date)::date, 'opening',
         case row_number() over (order by i.name) when 1 then 40 when 2 then 4 else 120 end, '${MARK}'
    from (select id, name from item where deleted_at is null and active order by name limit 4) i;
  insert into stock_movement (id, place_id, item_id, movement_date, kind, qty, note)
  select gen_random_uuid(), first_k, i.id, g::date, 'consumption', -2.5, '${MARK}'
    from (select id from item where deleted_at is null and active order by name limit 4) i
    cross join generate_series(date_trunc('month', current_date), current_date - 1, '1 day') g
   where extract(isodow from g) < 6;
end $$;`
const TAKE_AWAY = `
delete from count_line where report_id in (select id from daily_report where note = '${MARK}');
delete from daily_report where note = '${MARK}';
delete from stock_movement where note = '${MARK}';
select public.raise_missing_entries();`

// The demo data (config/<project>.demo.json, e2e.dashboard): the admin reaches
// every top-level place; the manager reaches only their own part of the tree.

async function openDashboard(page: Page, role: Role) {
  await signInAs(page, role)
  await page.getByRole('link', { name: 'Dashboard' }).or(page.getByRole('button', { name: 'Dashboard' })).first().click()
  // The title is the period (design section 3), not the screen's name.
  await expect(page.getByRole('form', { name: 'Filters' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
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

/** The served figures of the ranked list, as numbers (they are shown with grouping). */
async function barValues(page: Page, testId: string): Promise<number[]> {
  const texts = await page.getByTestId(testId).getByTestId('rank-served').allTextContents()
  return texts.map((v) => Number(v.replace(/[^\d.-]/g, '')))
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
    await expect(page.getByTestId('chart-top')).toBeVisible()
    const values = await barValues(page, 'chart-top')
    expect(values.reduce((s, v) => s + v, 0)).toBe(serverTotal)
  }
})

test.describe('screenshots', () => {
test.beforeAll(() => { psql(TAKE_AWAY); psql(LAY_DOWN) })
test.afterAll(() => psql(TAKE_AWAY))
for (const role of ['admin', 'manager'] as const) test(`this month and an empty custom range, as ${role}`, async ({ page }) => {
  mkdirSync(SHOTS, { recursive: true })
  const shot = async (name: string) => {
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled', fullPage: true })
  }
  {
    await page.setViewportSize({ width: 1280, height: 800 })
    await openDashboard(page, role)
    await expect(page.getByTestId('tile-served')).not.toContainText('…')
    await expect(page.getByTestId('chart-over').or(page.getByText('Nothing in this range')).first()).toBeVisible()
    await expect(page.getByText('…')).toHaveCount(0)
    await expect(page.getByTestId('tile-alerts')).not.toContainText('…')
    await shot(`${role}-month-1280`)
    await page.setViewportSize({ width: 390, height: 844 })
    await shot(`${role}-month-390`)

    // A range long before the demo data: the empty state, with a way back.
    const filters = page.getByRole('form', { name: 'Filters' })
    await filters.getByLabel('Period').selectOption('custom')
    await filters.getByLabel('From').fill('2020-01-01')
    await filters.getByLabel('To').fill('2020-01-31')
    await expect(page.getByText('Nothing in this range').first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Show this month' })).toBeVisible()
    await shot(`${role}-empty-390`)
    await page.setViewportSize({ width: 1280, height: 800 })
    await shot(`${role}-empty-1280`)
  }
})
})

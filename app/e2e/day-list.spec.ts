import { expect, test } from '@playwright/test'
import { goOffline, goOnline, localWrite, serverAs, signInAs, waitForHook, waitForOfflineReady, waitForOutboxDrain } from './helpers'

function dayAgo(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() - n)
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

test('the last 60 days list shows each day\'s state and total from the store, with no connection after a reload', async ({ page, context }) => {
  test.skip(!process.env.DEMO_FIELD_EMAIL, 'run the seed first: demo logins are in .env.local')

  const server = await serverAs('field')
  const { data: existing, error } = await server.from('daily_report').select('report_date').is('deleted_at', null)
  expect(error).toBeNull()
  const taken = new Set((existing ?? []).map((r) => r.report_date as string))
  const ago = [1, 2].find((n) => !taken.has(dayAgo(n)))
  expect(ago, 'every recent day already has a report; clear the demo reports to run this').toBeDefined()
  const day = dayAgo(ago!)

  await signInAs(page, 'field')
  await waitForOfflineReady(page)
  await waitForHook(page)
  await waitForOutboxDrain(page)

  // A draft for that day with no counts, written the way the entry screen writes.
  const { data: perms } = await server.from('my_permissions').select('place_id').eq('permission', 'daily.enter')
  const reportId = crypto.randomUUID()
  await localWrite(page, 'daily_report', {
    id: reportId, place_id: perms![0].place_id, report_date: day, status: 'draft', menu_option_ids: [], note: null,
  })
  await waitForOutboxDrain(page)

  try {
    await goOffline(context)
    await page.reload()
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()

    await page.getByRole('button', { name: 'Last 60 days' }).click()
    const list = page.getByRole('list', { name: 'Last 60 days' })
    await expect(list).toBeVisible()
    const rows = list.getByRole('button')
    await expect(rows).toHaveCount(60)
    await expect(rows.nth(ago!)).toContainText('Draft saved')
    await expect(rows.nth(ago!).locator('[data-testid="day-total"]')).toHaveText('0')
  } finally {
    await goOnline(context)
    await page.evaluate(async (id) => {
      const hook = (window as unknown as { __fieldmisE2E: { write(t: string, r: Record<string, unknown>, o: Record<string, unknown>): Promise<void> } }).__fieldmisE2E
      await hook.write('daily_report', { id }, { op: 'delete' })
    }, reportId)
    await waitForOutboxDrain(page)
  }
})

import { expect, test } from '@playwright/test'
import { serverAs, signInAs } from './helpers'

function isoDay(d: Date): string {
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

test('a missing day shows red on the calendar and opens the entry screen for that date', async ({ page }) => {
  test.skip(!process.env.DEMO_FIELD_EMAIL, 'run the seed first: demo logins are in .env.local')
  const server = await serverAs('field')
  const { data: perms, error: permError } = await server.from('my_permissions').select('place_id').eq('permission', 'daily.enter')
  expect(permError).toBeNull()
  const placeId = perms![0].place_id as string

  // The server's own answer for the last 30 days: pick the latest missing working day before today.
  const today = new Date()
  const from = new Date(today)
  from.setDate(from.getDate() - 30)
  const { data: cal, error: calError } = await server.rpc('entry_calendar', {
    p_place: placeId, p_from: isoDay(from), p_to: isoDay(new Date(today.getTime() - 86_400_000)),
  })
  expect(calError).toBeNull()
  const rows = (cal ?? []) as { day: string; state: string }[]
  const missing = rows.filter((r) => r.state === 'missing').map((r) => r.day).sort().at(-1)
  // Fail, not skip: a missing day is the check's precondition. Clear a demo report to create one.
  expect(missing, 'no missing working day in the last 30 days; clear a demo report to run this').toBeDefined()

  await signInAs(page, 'field')
  await page.getByRole('button', { name: 'Calendar' }).click()
  await expect(page.getByRole('heading', { name: 'Calendar', level: 1 })).toBeVisible()

  const cell = page.getByTestId(`cal-day-${missing}`)
  await expect(cell).toHaveAttribute('data-state', 'missing')
  await expect(cell).toHaveClass(/bg-red-/)

  await cell.click()
  // The entry screen opens on that date for the same reporting place.
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(missing!)
  await expect(page.getByTestId('day-state')).toBeVisible()
})

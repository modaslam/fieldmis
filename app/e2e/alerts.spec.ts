import { expect, test } from '@playwright/test'
import { serverAs, signInAs } from './helpers'

// T25: a missing day raises a notification for the field user. After sync it shows in
// the bell's list, and tapping it opens the entry screen on that date.
test('a field user sees a missing-day notification after sync and it opens that date', async ({ page }) => {
  test.skip(!process.env.DEMO_FIELD_EMAIL, 'run the seed first: demo logins are in .env.local')
  const server = await serverAs('field')
  const { data: notes, error } = await server
    .from('notification')
    .select('id, title, body, created_at')
    .eq('title', 'alert.missing_entry')
    .order('created_at', { ascending: false })
    .limit(1)
  expect(error).toBeNull()
  // Fail, not skip: the notification is the check's precondition. The check runs
  // every 30 minutes, or the demo report can be cleared to create a missing day.
  expect(notes?.length, 'no missing_entry notification for the field user; wait for the check or clear a demo report').toBeGreaterThan(0)
  const note = notes![0]
  const { day } = JSON.parse(note.body as string) as { day: string }

  await signInAs(page, 'field')
  await page.getByRole('button', { name: /^Notifications/ }).click()
  const item = page.getByTestId(`notification-${note.id}`)
  await expect(item).toBeVisible({ timeout: 30_000 })
  await item.click()

  // The entry screen opens on that date.
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(day)
  await expect(page.getByTestId('day-state')).toBeVisible()
})

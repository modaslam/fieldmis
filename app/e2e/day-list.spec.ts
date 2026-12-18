import { expect, test } from '@playwright/test'
import { goOffline, goOnline, signInAs, waitForHook, waitForOfflineReady, waitForOutboxDrain } from './helpers'

test('the last 60 days list shows with no connection after a reload', async ({ page, context }) => {
  test.skip(!process.env.DEMO_CHEF_EMAIL, 'run the seed first: demo logins are in .env.local')

  await signInAs(page, 'chef')
  await waitForOfflineReady(page)
  await waitForHook(page)
  await waitForOutboxDrain(page)

  try {
    await goOffline(context)
    await page.reload()
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()

    await page.getByRole('button', { name: 'Last 60 days' }).click()
    const list = page.getByRole('list', { name: 'Last 60 days' })
    await expect(list).toBeVisible()
    await expect(list.getByRole('button')).toHaveCount(60)
  } finally {
    await goOnline(context)
  }
})

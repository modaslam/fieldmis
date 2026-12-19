import { expect, test } from '@playwright/test'

test('the app shell opens offline and the user stays signed in', async ({ page, context }) => {
  const login = process.env.DEMO_FIELD_EMAIL
  const password = process.env.DEMO_FIELD_PASSWORD
  test.skip(!login || !password, 'run the seed first: demo logins are in .env.local')

  await page.goto('/')
  await page.getByLabel('Email or login name').fill(login!)
  await page.getByLabel('Password').fill(password!)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()

  // The service worker must be controlling the page before we cut the network.
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.reload()
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()

  await context.setOffline(true)
  await page.reload()

  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign in' })).toHaveCount(0)
})

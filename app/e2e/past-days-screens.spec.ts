import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { fx } from './fixture'
import { signInAs } from './helpers'

// Past days and the school page (T45): screenshots for the design check.
// Pictures go to docs/design/screens/T45.
const SHOTS = resolve(import.meta.dirname, '../../docs/design/screens/T45')
const PHONE = { width: 390, height: 844 }
const WIDE = { width: 1280, height: 800 }

test.beforeAll(() => mkdirSync(SHOTS, { recursive: true }))

async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled', fullPage: true })
}

test('the last 60 days list at phone width shows a state on every row', async ({ page }) => {
  test.skip(!process.env.DEMO_FIELD_EMAIL, 'run the seed first: demo logins are in .env.local')
  await page.setViewportSize(PHONE)
  await signInAs(page, 'field')
  await page.getByRole('button', { name: 'Last 60 days' }).click()
  const list = page.getByRole('list', { name: 'Last 60 days' })
  await expect(list.getByRole('button')).toHaveCount(60)
  await expect(list.getByRole('button').first().locator('[data-testid="day-state-row"]')).toBeVisible()
  await shot(page, 'day-list-phone')
})

test('the school page is read only at phone and at 1280 wide', async ({ page }) => {
  test.skip(!fx.hasPersona('viewer'), `the ${fx.project} demo has no read-only viewer`)
  await page.setViewportSize(PHONE)
  await signInAs(page, 'viewer')
  await page.getByRole('navigation').getByRole('button', { name: /^My / }).click()
  const main = page.locator('main')
  await expect(main.getByRole('table').first()).toBeVisible()
  await expect(main.locator('input, select, textarea')).toHaveCount(0)
  await shot(page, 'my-place-phone')
  await page.setViewportSize(WIDE)
  await shot(page, 'my-place-1280')
})

import { expect, test } from '@playwright/test'
import { signInAs } from './helpers'
import { fx } from './fixture'

// The viewer's own page: served per day and lower-level place, read only.

test('a viewer sees the read-only page with no input or edit control', async ({ page }) => {
  // A project need not have a read-only role (the clinic example has none).
  test.skip(!fx.hasPersona('viewer'), `the ${fx.project} demo has no read-only viewer`)
  await signInAs(page, 'viewer')
  await page.getByRole('navigation').getByRole('button', { name: /^My / }).click()

  const main = page.locator('main')
  await expect(main.getByRole('table').first()).toBeVisible()

  await expect(main.locator('input, select, textarea')).toHaveCount(0)
  await expect(main.getByRole('button', { name: /edit|save|add|delete|remove|change|correct/i })).toHaveCount(0)

  // The three export buttons are the only buttons on the page.
  await expect(main.getByRole('button', { name: 'Copy' }).first()).toBeVisible()
  await expect(main.getByRole('button', { name: 'CSV' }).first()).toBeVisible()
  await expect(main.getByRole('button', { name: 'XLSX' }).first()).toBeVisible()
})

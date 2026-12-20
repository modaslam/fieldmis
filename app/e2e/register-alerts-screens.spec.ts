import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { fx } from './fixture'
import { signInAs, type Role } from './helpers'

// The register and the alerts list (T48): screenshots for the design check.
// Pictures go to docs/design/screens/T48.
const SHOTS = resolve(import.meta.dirname, '../../docs/design/screens/T48')
const SIZES = { phone: { width: 390, height: 844 }, '1280': { width: 1280, height: 800 } }

test.beforeAll(() => mkdirSync(SHOTS, { recursive: true }))

async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled', fullPage: true })
}

async function open(page: Page, role: Role, nav: string) {
  await signInAs(page, role)
  const bar = page.getByRole('navigation').getByRole('button', { name: nav, exact: true })
  // On phones the bar holds five items; the rest sit under More.
  const onBar = await bar.first().waitFor({ timeout: 3000 }).then(() => true, () => false)
  if (onBar) {
    await bar.first().click()
  } else {
    await page.getByRole('navigation').getByRole('button', { name: 'More' }).click()
    await page.getByRole('dialog', { name: 'More' }).getByRole('button', { name: nav, exact: true }).click()
  }
}

for (const [size, viewport] of Object.entries(SIZES)) {
  test(`the month grid at ${size}`, async ({ page }) => {
    test.skip(!process.env.DEMO_FIELD_EMAIL, 'run the seed first: demo logins are in .env.local')
    await page.setViewportSize(viewport)
    await open(page, 'field', 'Calendar')
    const month = page.getByTestId('calendar-month')
    await expect(month).toBeVisible()
    await expect(month.getByRole('button').first()).toBeVisible()
    await shot(page, `month-${size}`)
  })

  test(`the register of all places at ${size}`, async ({ page }) => {
    test.skip(!fx.hasPersona('admin'), `the ${fx.project} demo has no admin`)
    await page.setViewportSize(viewport)
    await open(page, 'admin', 'Calendar')
    await page.getByRole('button', { name: 'All places' }).click()
    const reg = page.getByTestId('calendar-all')
    await expect(reg).toBeVisible()
    await expect(reg.getByRole('row').nth(1)).toBeVisible()
    await shot(page, `register-${size}`)
  })

  test(`the alerts list at ${size}`, async ({ page }) => {
    test.skip(!fx.hasPersona('admin'), `the ${fx.project} demo has no admin`)
    await page.setViewportSize(viewport)
    await open(page, 'admin', 'Alerts')
    await expect(page.getByRole('heading', { name: 'Alerts', level: 1 })).toBeVisible()
    await shot(page, `alerts-${size}`)
  })
}

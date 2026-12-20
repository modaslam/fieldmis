import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { signInAs, type Role } from './helpers'

// The top bar (T52): one row on phones at every role, language in "More" and at the foot of
// the side navigation, the place shown once. Pictures go to docs/design/screens/T52.
const SHOTS = resolve(import.meta.dirname, '../../docs/design/screens/T52')
const PHONE = { width: 390, height: 844 }
const WIDE = { width: 1280, height: 800 }

test.beforeAll(() => mkdirSync(SHOTS, { recursive: true }))

async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })
}

const ROLES: { role: Role; label: string }[] = [
  { role: 'field', label: 'chef' },
  { role: 'manager', label: 'manager' },
  { role: 'admin', label: 'admin' },
]
for (const { role, label } of ROLES) {
  test(`the phone top bar is one row, no taller than 56, as ${label}`, async ({ page }) => {
    await page.setViewportSize(PHONE)
    await signInAs(page, role)
    const header = page.getByRole('banner')
    await expect(header.getByRole('status')).toBeVisible()
    const box = (await header.boundingBox())!
    await shot(page, `top-bar-${label}-390`)
    expect(box.height).toBeLessThanOrEqual(56)
    await expect(header.getByLabel('Language')).toHaveCount(0)
    await shot(page, `top-bar-${label}-390`)
  })
}

test('language changes from More on a phone', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await signInAs(page, 'field')
  await page.getByRole('navigation').getByRole('button', { name: 'More' }).click()
  await page.getByRole('dialog', { name: 'More' }).getByLabel('Language').selectOption('fr')
  await expect(page.getByRole('dialog', { name: 'Plus' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Se déconnecter' })).toBeVisible()
  await shot(page, 'more-language-390')
})

test('language changes from the side navigation on a wide screen', async ({ page }) => {
  await page.setViewportSize(WIDE)
  await signInAs(page, 'manager')
  const side = page.getByRole('navigation')
  await side.getByLabel('Language').selectOption('fr')
  await expect(page.getByRole('button', { name: 'Se déconnecter' })).toBeVisible()
  await expect(side.getByLabel('Langue')).toHaveValue('fr')
  await shot(page, 'side-language-1280')
})

test('the calendar shows the place once', async ({ page }) => {
  await page.setViewportSize(WIDE)
  await signInAs(page, 'manager')
  await page.getByRole('navigation').getByRole('button', { name: 'Calendar' }).click()
  const main = page.getByRole('main')
  await expect(main.getByRole('heading').first()).toBeVisible()
  await expect(main.getByLabel('Place')).toHaveCount(0)
  await expect(page.getByRole('banner').getByLabel('Place').or(page.getByRole('banner').getByText(/·/)).first()).toBeVisible()
  await shot(page, 'calendar-1280')
})

test('the dashboard names what its picker chooses', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await signInAs(page, 'admin')
  await page.getByRole('navigation').getByRole('button', { name: 'More' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Dashboard' }).click()
  await expect(page.getByRole('form', { name: 'Filters' }).getByLabel('Show')).toBeVisible()
  await shot(page, 'dashboard-390')
})

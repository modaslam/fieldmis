import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { fx } from './fixture'
import { serverAs, signInAs, waitForHook, waitForOfflineReady } from './helpers'

// Set-up screens (T50): screenshots for the design check.
// Pictures go to docs/design/screens/T50.
const SHOTS = resolve(import.meta.dirname, '../../docs/design/screens/T50')
const PHONE = { width: 390, height: 844 }
const WIDE = { width: 1280, height: 800 }

test.beforeAll(() => mkdirSync(SHOTS, { recursive: true }))

async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled', fullPage: true })
}

async function openAdmin(page: Page) {
  const bar = page.getByRole('navigation').getByRole('button', { name: 'Admin', exact: true }).first()
  const onBar = await bar.waitFor({ timeout: 3000 }).then(() => true, () => false)
  if (onBar) return bar.click()
  await page.getByRole('navigation').getByRole('button', { name: 'More' }).click()
  await page.getByRole('dialog', { name: 'More' }).getByRole('button', { name: 'Admin', exact: true }).click()
}

for (const [size, view] of [['390', PHONE], ['1280', WIDE]] as const) {
  test(`set-up screens at ${size}`, async ({ browser }) => {
    test.skip(!fx.hasPersona('admin'), `the ${fx.project} demo has no admin`)
    test.setTimeout(120_000)
    const phone = size === '390'
    const server = await serverAs('admin')
    const { data: user } = await server.from('profile').select('full_name').not('full_name', 'is', null).order('full_name').limit(1).single()
    const ctx = await browser.newContext({ viewport: view })
    const page = await ctx.newPage()
    try {
      await signInAs(page, 'admin')
      await waitForOfflineReady(page)
      await waitForHook(page)
      await openAdmin(page)

      // Places: the tree, then one place's detail.
      await page.getByRole('tab', { name: 'Places' }).click()
      const tree = page.getByRole('list', { name: 'Places', exact: true })
      await expect(tree.getByRole('button').first()).toBeVisible()
      await shot(page, `places-${size}`)
      await tree.getByRole('button', { name: new RegExp(`^${fx.fieldPlace}( |$)`) }).click()
      await expect(page.getByTestId('split-detail').getByRole('heading', { name: fx.fieldPlace })).toBeVisible()
      await shot(page, `place-detail-${size}`)
      if (phone) await page.getByTestId('split-detail').getByRole('button', { name: 'Back' }).click()

      // Items: the parts, then the items part.
      await page.getByRole('tab', { name: 'Items' }).click()
      const parts = page.getByRole('list', { name: 'Parts' })
      await expect(parts).toBeVisible()
      await shot(page, `items-parts-${size}`)
      await parts.getByRole('button', { name: /^Items/ }).click()
      await expect(page.getByTestId('split-detail').getByRole('heading', { name: 'Items' })).toBeVisible()
      await shot(page, `items-${size}`)
      if (phone) await page.getByTestId('split-detail').getByRole('button', { name: 'Back' }).click()
      await parts.getByRole('button', { name: /^Prices/ }).click()
      await expect(page.getByTestId('split-detail').getByRole('heading', { name: 'Prices' })).toBeVisible()
      await shot(page, `prices-${size}`)

      // Users: the list, then one user's detail.
      await page.getByRole('tab', { name: 'Users' }).click()
      const users = page.getByRole('list', { name: 'Users' })
      await expect(users.getByRole('button').first()).toBeVisible()
      await shot(page, `users-${size}`)
      await users.getByRole('button', { name: new RegExp(`^${user!.full_name}`) }).click()
      await expect(page.getByTestId('split-detail').getByRole('heading', { name: user!.full_name! })).toBeVisible()
      await shot(page, `user-detail-${size}`)
    } finally {
      await ctx.close()
    }
  })
}

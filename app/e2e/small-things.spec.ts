import { expect, test, type Page } from '@playwright/test'
import { signInAs } from './helpers'
import { prepareShots, shotsDir, shotTo } from './shots'

// T56: the place in the phone top bar is whole or shortened without a cut word; the day's
// entry title is one line. Pictures only with E2E_SHOTS=1 (docs/design/screens/T56).
const SHOTS = shotsDir('T56')
test.beforeAll(() => prepareShots(SHOTS))

const shot = async (page: Page, name: string) => {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ ...shotTo(SHOTS, `${name}.png`), animations: 'disabled' })
}

for (const width of [360, 390]) {
  test(`the place in the top bar is not cut at ${width} as admin`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await signInAs(page, 'admin')
    const header = page.getByRole('banner')
    const select = header.getByLabel('Place')
    await expect(select).toBeAttached()
    const text = header.locator('[data-select-text]')
    await expect(text).toBeVisible()
    const seen = await text.evaluate((el) => ({ text: el.textContent ?? '', whole: el.scrollWidth <= el.clientWidth }))
    // Whole, with its level word or without it; never cut in the middle of a word.
    expect(seen.text.length).toBeGreaterThan(0)
    expect(seen.whole).toBe(true)
    const names = await select.evaluate((el: HTMLSelectElement) => [...el.options].map((o) => o.textContent ?? ''))
    expect(names).toContain(seen.text)
    // The sync status sits under the place, inside the one row.
    const status = (await header.getByRole('status').boundingBox())!
    const place = (await text.boundingBox())!
    expect(status.y).toBeGreaterThanOrEqual(place.y + place.height - 2)
    expect((await header.boundingBox())!.height).toBeLessThanOrEqual(56)
    expect((await select.boundingBox())!.height).toBeGreaterThanOrEqual(48)
    await shot(page, `top-bar-admin-${width}`)
  })
}

for (const width of [360, 390]) {
  for (const lang of ['en', 'fr']) {
    test(`the day's entry title is one line at ${width} in ${lang}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      await signInAs(page, 'field')
      if (lang === 'fr') {
        await page.getByRole('navigation').getByRole('button', { name: 'More' }).click()
        await page.getByRole('dialog', { name: 'More' }).getByLabel('Language').selectOption('fr')
        await page.keyboard.press('Escape')
        await page.getByRole('navigation').getByRole('button').first().click()
      }
      const title = page.getByRole('heading', { level: 1 }).first()
      await expect(title).toBeVisible()
      const lines = await title.evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)))
      expect(lines).toBe(1)
      expect((await title.textContent())!).toMatch(/^[^,]{2,5}[.,]? ?[^,]*$|^\w{3}, \w{3} \d+$/)
      await shot(page, `day-title-${lang}-${width}`)
    })
  }
}

import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { prepareShots, shotsDir, shotTo } from './shots'

// The parts gallery (T42) exists in the end-to-end build at /gallery. No sign-in, no data.
const SHOTS = shotsDir('T42')
const WIDTHS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'wide', width: 1280, height: 800 },
]

async function openGallery(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height })
  await page.goto('/gallery')
  await expect(page.getByRole('heading', { level: 1, name: 'Parts' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
}

test.beforeAll(() => prepareShots(SHOTS))

for (const w of WIDTHS) {
  test(`gallery looks as approved at ${w.name} width`, async ({ page }) => {
    await openGallery(page, w.width, w.height)
    // The bundled font, not a fallback.
    expect(await page.evaluate(() => document.fonts.check('16px "Atkinson Hyperlegible Next"'))).toBe(true)
    await page.screenshot({ ...shotTo(SHOTS, `gallery-${w.width}.png`), fullPage: true })
    await expect(page).toHaveScreenshot(`gallery-${w.name}.png`, { fullPage: true, maxDiffPixelRatio: 0.002 })
  })
}

test('the dialog opens as a sheet on phones', async ({ page }) => {
  await openGallery(page, 390, 844)
  await page.getByRole('button', { name: 'Open the dialog' }).click()
  const dialog = page.getByRole('dialog', { name: 'Why the change' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Reason for the change')).toBeFocused()
  await page.screenshot({ ...shotTo(SHOTS, `gallery-dialog-390.png`) })
  await expect(page).toHaveScreenshot('gallery-dialog-phone.png', { maxDiffPixelRatio: 0.002 })
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

for (const w of WIDTHS) {
  test(`gallery passes the accessibility check at ${w.name} width`, async ({ page }) => {
    await openGallery(page, w.width, w.height)
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze()
    const found = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
    expect(found).toEqual([])
  })
}

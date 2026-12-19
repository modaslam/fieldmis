import { expect, test } from '@playwright/test'
import { serverAs, signInAs } from './helpers'
import { fx } from './fixture'

// The second field user's top-level place has another language, currency and
// time zone than the first one's (in the feeding demo: French, CFP franc,
// Tahiti, against English, Kenyan shilling, Nairobi). At 05:30 UTC the two
// demo zones are on different calendar days.
function fixedMoment(): { now: Date; second: string; first: string } {
  const now = new Date()
  now.setUTCHours(5, 30, 0, 0)
  const day = (zone: string) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  return { now, second: day(fx.top2Zone), first: day(fx.topZone) }
}

test.describe('the field user of the second top-level place', () => {
  test.skip(!process.env.DEMO_FIELD2_EMAIL, 'run the seed first: demo logins are in .env.local')
  // The device is in the first place's zone; the screen must still show the second place's day.
  test.use({ timezoneId: fx.topZone })

  test('sees their language, the date at their place and prices in their currency', async ({ page }) => {
    const { now, second, first } = fixedMoment()
    expect(second).not.toBe(first)
    await page.clock.setFixedTime(now)

    const server = await serverAs('field2')
    const { data: category } = await server.from('item_category').select('id, label').eq('key', fx.category).single()
    const { data: item } = await server.from('item').select('id, name').eq('category_id', category!.id).is('deleted_at', null).order('name').limit(1).single()
    const { data: price } = await server.from('item_price').select('price, currency_code').eq('item_id', item!.id).eq('currency_code', fx.top2Currency).single()
    expect(price, `the demo seed has no ${fx.top2Currency} price`).not.toBeNull()

    // The sign-in page comes before the place is known, so it is in the default language.
    await signInAs(page, 'field2', 'Se déconnecter')

    // French screens.
    await expect(page.getByRole('button', { name: 'Journalier' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Commandes' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0)

    // Today is the place's day, not the device's.
    await expect(page.getByLabel('Date', { exact: true })).toHaveValue(second)
    await expect(page.getByLabel('Date', { exact: true })).not.toHaveValue(first)

    // Prices in the place's currency, written the French way.
    await page.getByRole('button', { name: 'Commandes' }).click()
    await page.getByRole('button', { name: 'Nouvelle demande' }).click()
    const form = page.getByRole('form', { name: 'Nouvelle demande' })
    await form.getByLabel('Catégorie').selectOption({ label: category!.label })
    const shown = (await form.getByTestId(`price-${item!.id}`).textContent())!.replace(/[\u00a0\u202f]/g, ' ')
    expect(shown).toMatch(fx.top2CurrencyShown)
    expect(shown).not.toContain(fx.topCurrency)
    expect(shown).toContain(String(Number(price!.price)))
  })

  test('the first field user still sees English and their own place\'s day', async ({ page }) => {
    const { now, second, first } = fixedMoment()
    await page.clock.setFixedTime(now)
    await signInAs(page, 'field')
    await expect(page.getByRole('button', { name: 'Daily' })).toBeVisible()
    await expect(page.getByLabel('Date', { exact: true })).toHaveValue(first)
    await expect(page.getByLabel('Date', { exact: true })).not.toHaveValue(second)
  })
})

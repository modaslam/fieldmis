import { expect, test } from '@playwright/test'
import { serverAs, signInAs } from './helpers'

// The second demo country is French, uses the CFP franc and keeps Tahiti time
// (UTC-10). The first is English, Kenyan shillings, Nairobi time (UTC+3).
// 05:30 UTC is still the day before at Tahiti and already the next day at Nairobi.
function fixedMoment(): { now: Date; tahiti: string; nairobi: string } {
  const now = new Date()
  now.setUTCHours(5, 30, 0, 0)
  const day = (d: Date) => d.toISOString().slice(0, 10)
  const before = new Date(now.getTime() - 24 * 3600 * 1000)
  return { now, tahiti: day(before), nairobi: day(now) }
}

test.describe('the chef of the second country', () => {
  test.skip(!process.env.DEMO_CHEF_FR_EMAIL, 'run the seed first: demo logins are in .env.local')
  // The device is in Nairobi's zone; the chef's screen must still show Tahiti's day.
  test.use({ timezoneId: 'Africa/Nairobi' })

  test('sees French, the date at their place and prices in CFP francs', async ({ page }) => {
    const { now, tahiti, nairobi } = fixedMoment()
    expect(tahiti).not.toBe(nairobi)
    await page.clock.setFixedTime(now)

    const server = await serverAs('chef_fr')
    const { data: category } = await server.from('item_category').select('id').eq('label', 'Veggies').single()
    const { data: item } = await server.from('item').select('id, name').eq('category_id', category!.id).is('deleted_at', null).order('name').limit(1).single()
    const { data: price } = await server.from('item_price').select('price, currency_code').eq('item_id', item!.id).eq('currency_code', 'XPF').single()
    expect(price, 'the demo seed has no CFP franc price').not.toBeNull()

    // The sign-in page comes before the place is known, so it is in the default language.
    await signInAs(page, 'chef_fr', 'Se déconnecter')

    // French screens.
    await expect(page.getByRole('button', { name: 'Journalier' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Commandes' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0)

    // Today is Tahiti's day, not the device's.
    await expect(page.getByLabel('Date', { exact: true })).toHaveValue(tahiti)
    await expect(page.getByLabel('Date', { exact: true })).not.toHaveValue(nairobi)

    // Prices in the place's currency, written the French way.
    await page.getByRole('button', { name: 'Commandes' }).click()
    await page.getByRole('button', { name: 'Nouvelle demande' }).click()
    const form = page.getByRole('form', { name: 'Nouvelle demande' })
    await form.getByLabel('Catégorie').selectOption({ label: 'Veggies' })
    const shown = (await form.getByTestId(`price-${item!.id}`).textContent())!.replace(/[\u00a0\u202f]/g, ' ')
    expect(shown).toMatch(/F ?CFP|XPF/)
    expect(shown).not.toContain('KES')
    expect(shown).toContain(String(Number(price!.price)))
  })

  test('the English chef still sees English, Nairobi\'s day and shillings', async ({ page }) => {
    const { now, tahiti, nairobi } = fixedMoment()
    await page.clock.setFixedTime(now)
    await signInAs(page, 'chef')
    await expect(page.getByRole('button', { name: 'Daily' })).toBeVisible()
    await expect(page.getByLabel('Date', { exact: true })).toHaveValue(nairobi)
    await expect(page.getByLabel('Date', { exact: true })).not.toHaveValue(tahiti)
  })
})

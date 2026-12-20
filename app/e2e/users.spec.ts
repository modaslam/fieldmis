import { expect, test } from '@playwright/test'
import { serverAs, signInAs } from './helpers'
import { fx } from './fixture'
import { psql, REMOVE_TEST_USERS } from './demo-data'

const LOGIN = `e2e-field-${Date.now()}`
const NAME = 'E2E Field user'

// The user this test makes is removed again, so a second run leaves the same rows.
test.beforeAll(() => psql(REMOVE_TEST_USERS))
test.afterAll(() => psql(REMOVE_TEST_USERS))

test('an admin creates a field user for a reporting place; they sign in and reach only that place', async ({ page, browser }) => {
  const server = await serverAs('admin')
  const { data: k2 } = await server.from('place').select('id').eq('name', fx.other_reporting_place).single()
  const { data: k1 } = await server.from('place').select('id').eq('name', fx.fieldPlace).single()
  const { data: k2Type } = await server.from('place').select('type:type_key (label)').eq('name', fx.other_reporting_place).single()
  const { data: roleRow } = await server.from('role').select('key, label').eq('key', fx.fieldRole).single()

  await signInAs(page, 'admin')
  await page.getByRole('button', { name: 'Admin' }).click()
  await page.getByRole('button', { name: 'New user' }).click()
  const form = page.getByRole('form', { name: 'New user' })
  await form.getByLabel('Email or login name').fill(LOGIN)
  await form.getByLabel('Full name').fill(NAME)
  await form.getByLabel('Role').selectOption({ label: roleRow!.label })
  await form.getByLabel('Place').selectOption({ label: `${(k2Type as unknown as { type: { label: string } }).type.label} · ${fx.other_reporting_place}` })
  await form.getByRole('button', { name: 'Create user' }).click()

  const shown = page.getByTestId('temp-password')
  await expect(shown).toBeVisible()
  const password = (await shown.textContent())!.trim()
  await expect(page.getByRole('list', { name: 'Users' }).getByText(NAME).first()).toBeVisible()

  // The new user signs in on their own phone and reaches that place only.
  const context = await browser.newContext()
  const fieldPage = await context.newPage()
  await fieldPage.goto('/')
  await fieldPage.getByLabel('Email or login name').fill(LOGIN)
  await fieldPage.getByLabel('Password').fill(password)
  await fieldPage.getByRole('button', { name: 'Sign in' }).click()
  await expect(fieldPage.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await expect(fieldPage.getByRole('button', { name: 'Admin' })).toHaveCount(0)

  const fieldUser = (await import('@supabase/supabase-js')).createClient(
    process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321', process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false } })
  const signedIn = await fieldUser.auth.signInWithPassword({ email: `${LOGIN}@users.invalid`, password })
  expect(signedIn.error).toBeNull()
  expect((await fieldUser.rpc('can', { p_permission: 'daily.enter', p_place_id: k2!.id })).data).toBe(true)
  expect((await fieldUser.rpc('can', { p_permission: 'daily.enter', p_place_id: k1!.id })).data).toBe(false)
  const { data: visible } = await fieldUser.from('place').select('id').eq('id', k1!.id)
  expect(visible).toEqual([])

  // Deactivating blocks the next sign-in and the live session at once.
  // Earlier runs leave users with the same name, so find this one by its id.
  const row = page.getByTestId(`user-${signedIn.data.user!.id}`)
  await row.click()
  await page.getByRole('button', { name: 'Deactivate' }).click()
  await expect(row.getByText('Inactive')).toBeVisible()
  expect((await fieldUser.rpc('can', { p_permission: 'daily.enter', p_place_id: k2!.id })).data).toBe(false)
  const again = (await import('@supabase/supabase-js')).createClient(
    process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321', process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false } })
  expect((await again.auth.signInWithPassword({ email: `${LOGIN}@users.invalid`, password })).error).not.toBeNull()
  await context.close()
})

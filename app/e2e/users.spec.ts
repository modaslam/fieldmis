import { expect, test } from '@playwright/test'
import { serverAs, signInAs } from './helpers'

const LOGIN = `e2e-chef-${Date.now()}`

test('an admin creates a chef for a kitchen; that chef signs in and reaches only that kitchen', async ({ page, browser }) => {
  const server = await serverAs('admin')
  const { data: k2 } = await server.from('place').select('id').eq('name', 'Kitchen 2').single()
  const { data: k1 } = await server.from('place').select('id').eq('name', 'Kitchen 1').single()
  const { data: k2Type } = await server.from('place').select('type:type_key (label)').eq('name', 'Kitchen 2').single()
  const { data: roleRow } = await server.from('role').select('key, label').eq('key', 'head_chef').single()

  await signInAs(page, 'admin')
  await page.getByRole('button', { name: 'Admin' }).click()
  await page.getByRole('button', { name: 'New user' }).click()
  const form = page.getByRole('form', { name: 'New user' })
  await form.getByLabel('Email or login name').fill(LOGIN)
  await form.getByLabel('Full name').fill('E2E Chef')
  await form.getByLabel('Role').selectOption({ label: roleRow!.label })
  await form.getByLabel('Place').selectOption({ label: `${(k2Type as unknown as { type: { label: string } }).type.label} · Kitchen 2` })
  await form.getByRole('button', { name: 'Create user' }).click()

  const shown = page.getByTestId('temp-password')
  await expect(shown).toBeVisible()
  const password = (await shown.textContent())!.trim()
  await expect(page.getByText('E2E Chef')).toBeVisible()

  // The chef signs in on their own phone and sees Kitchen 2 only.
  const context = await browser.newContext()
  const chefPage = await context.newPage()
  await chefPage.goto('/')
  await chefPage.getByLabel('Email or login name').fill(LOGIN)
  await chefPage.getByLabel('Password').fill(password)
  await chefPage.getByRole('button', { name: 'Sign in' }).click()
  await expect(chefPage.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await expect(chefPage.getByRole('button', { name: 'Admin' })).toHaveCount(0)

  const chef = (await import('@supabase/supabase-js')).createClient(
    process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321', process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false } })
  expect((await chef.auth.signInWithPassword({ email: `${LOGIN}@users.invalid`, password })).error).toBeNull()
  expect((await chef.rpc('can', { p_permission: 'daily.enter', p_place_id: k2!.id })).data).toBe(true)
  expect((await chef.rpc('can', { p_permission: 'daily.enter', p_place_id: k1!.id })).data).toBe(false)
  const { data: visible } = await chef.from('place').select('id').eq('id', k1!.id)
  expect(visible).toEqual([])

  // Deactivating blocks the next sign-in and the live session at once.
  const row = page.locator('li', { hasText: 'E2E Chef' }).first()
  await row.getByRole('button', { name: 'Deactivate' }).click()
  await expect(row.getByText('Inactive')).toBeVisible()
  expect((await chef.rpc('can', { p_permission: 'daily.enter', p_place_id: k2!.id })).data).toBe(false)
  const again = (await import('@supabase/supabase-js')).createClient(
    process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321', process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false } })
  expect((await again.auth.signInWithPassword({ email: `${LOGIN}@users.invalid`, password })).error).not.toBeNull()
  await context.close()
})

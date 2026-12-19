import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { expect, type BrowserContext, type Page } from '@playwright/test'

export type Role = 'chef' | 'chef_fr' | 'teacher' | 'manager' | 'admin'

/** Demo logins are written to .env.local by the seed script. */
export function demoLogin(role: Role): { email: string; password: string } {
  const email = process.env[`DEMO_${role.toUpperCase()}_EMAIL`]
  const password = process.env[`DEMO_${role.toUpperCase()}_PASSWORD`]
  if (!email || !password) throw new Error(`No demo ${role} login: run the seed first (see .env.local)`)
  return { email, password }
}

/** `signedIn` is the sign-out button's name: the screen may already be in another language. */
export async function signInAs(page: Page, role: Role, signedIn = 'Sign out'): Promise<void> {
  const { email, password } = demoLogin(role)
  await page.goto('/')
  await page.getByLabel('Email or login name').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('button', { name: signedIn })).toBeVisible()
}

/** Waits until the service worker controls the page, so a reload works offline. */
export async function waitForOfflineReady(page: Page): Promise<void> {
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.reload()
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
}

export const goOffline = (context: BrowserContext) => context.setOffline(true)
export const goOnline = (context: BrowserContext) => context.setOffline(false)

/** The hook the app installs when built with VITE_E2E=1. */
interface Hook {
  localRow(table: string, id: string): Promise<Record<string, unknown> | undefined>
  write(table: string, row: Record<string, unknown>, opts?: { reason?: string }): Promise<void>
  outbox(): Promise<{ pending: number; rejected: number }>
}
type HookWindow = Window & { __fieldmisE2E?: Hook }

export async function waitForHook(page: Page): Promise<void> {
  await page.waitForFunction(() => Boolean((window as HookWindow).__fieldmisE2E))
}

export async function localWrite(page: Page, table: string, row: Record<string, unknown>, reason?: string): Promise<void> {
  await page.evaluate(([t, r, why]) => (window as HookWindow).__fieldmisE2E!.write(t as string, r as Record<string, unknown>, { reason: why as string | undefined }), [table, row, reason] as const)
}

export function localRow(page: Page, table: string, id: string) {
  return page.evaluate(([t, i]) => (window as HookWindow).__fieldmisE2E!.localRow(t, i), [table, id] as const)
}

export function outboxCounts(page: Page) {
  return page.evaluate(() => (window as HookWindow).__fieldmisE2E!.outbox())
}

/** Waits for every local write to be acknowledged by the server. */
export async function waitForOutboxDrain(page: Page, timeout = 30_000): Promise<void> {
  await expect.poll(async () => (await outboxCounts(page)).pending, { timeout }).toBe(0)
}

/** A client for reading the server as a demo user (never a service-role key). */
export async function serverAs(role: Role): Promise<SupabaseClient> {
  const url = process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321'
  const key = process.env.VITE_SUPABASE_ANON_KEY
  if (!key) throw new Error('VITE_SUPABASE_ANON_KEY is not set (playwright.config.ts sets it)')
  const client = createClient(url, key, { auth: { persistSession: false } })
  const { error } = await client.auth.signInWithPassword(demoLogin(role))
  if (error) throw error
  return client
}

import { expect, test, type Page } from '@playwright/test'
import { goOffline, goOnline, serverAs, signInAs, waitForHook, waitForOfflineReady, waitForOutboxDrain, type Role } from './helpers'
import { prepareShots, shotsDir, shotTo } from './shots'

// The shell and sign-in (T43): screenshots for the design check, plus what each
// role's menu holds. Pictures go to docs/design/screens/T43.
const SHOTS = shotsDir('T43')
const PHONE = { width: 390, height: 844 }
const WIDE = { width: 1280, height: 800 }

test.beforeAll(() => prepareShots(SHOTS))

async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ ...shotTo(SHOTS, `${name}.png`), fullPage: true })
}

test('sign-in', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  await shot(page, 'sign-in-390')
})

const ROLES: { role: Role; label: string }[] = [
  { role: 'field', label: 'chef' },
  { role: 'viewer', label: 'teacher' },
  { role: 'manager', label: 'manager' },
  { role: 'admin', label: 'admin' },
]
for (const { role, label } of ROLES) {
  test(`the shell as ${label}`, async ({ page }) => {
    await page.setViewportSize(PHONE)
    await signInAs(page, role)
    await expect(page.getByRole('navigation').locator('button').first()).toBeVisible()
    await shot(page, `shell-${label}-390`)
    await page.setViewportSize(WIDE)
    await expect(page.getByRole('navigation').getByRole('button').first()).toBeVisible()
    await shot(page, `shell-${label}-1280`)
  })
}

test('the phone bar holds five items at most, the rest under More', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await signInAs(page, 'admin')
  const bar = page.getByRole('navigation')
  expect(await bar.getByRole('button').count()).toBeLessThanOrEqual(5)
  await bar.getByRole('button', { name: 'More' }).click()
  await expect(page.getByRole('dialog', { name: 'More' })).toBeVisible()
  await shot(page, 'more-390')
})

// Open issue 1 (from T39): the admin's bar ran off a 375 px screen and its last items could not be tapped.
test('at 375 wide the admin bar fits the screen: every item is inside it and the page does not scroll sideways', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await signInAs(page, 'admin')
  const buttons = page.getByRole('navigation').getByRole('button')
  await expect(buttons.first()).toBeVisible()
  for (const box of await buttons.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as { left: number; right: number }))) {
    expect(box.left).toBeGreaterThanOrEqual(0)
    expect(box.right).toBeLessThanOrEqual(375)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
})

test('a refused change is listed and can be discarded', async ({ page }) => {
  const place = (await (await serverAs('viewer')).from('place').select('id, name').is('deleted_at', null).limit(1)).data![0]
  await page.setViewportSize(PHONE)
  await signInAs(page, 'viewer')
  await waitForHook(page)
  await waitForOutboxDrain(page)
  await page.evaluate(([id, name]) => (window as unknown as { __fieldmisE2E: { write(t: string, r: object, o: object): Promise<void> } })
    .__fieldmisE2E.write('place', { id, name: `${name} refused` }, { reason: 'e2e refused' }), [place.id, place.name])
  const refused = page.getByRole('button', { name: /1 refused/ })
  await expect(refused).toBeVisible({ timeout: 20_000 })
  await refused.click()
  await expect(page.getByRole('heading', { name: 'Refused records' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Discard' })).toBeVisible()
  await shot(page, 'rejected-390')
  await page.setViewportSize(WIDE)
  await shot(page, 'rejected-1280')
  await page.getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByText('Nothing was refused.')).toBeVisible()
})

test('offline', async ({ page, context }) => {
  await page.setViewportSize(PHONE)
  await signInAs(page, 'field')
  await waitForOfflineReady(page)
  await waitForHook(page)
  try {
    await goOffline(context)
    await expect(page.getByRole('status')).toContainText('Offline')
    await shot(page, 'offline-390')
  } finally {
    await goOnline(context)
  }
})

test('update required', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await signInAs(page, 'field')
  await waitForHook(page)
  await waitForOutboxDrain(page)
  const put = (on: boolean) => page.evaluate(async (set) => {
    const dbs = await indexedDB.databases()
    for (const info of dbs) {
      const db = await new Promise<IDBDatabase>((res, rej) => { const r = indexedDB.open(info.name!); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
      if (db.objectStoreNames.contains('sync_state')) {
        const tx = db.transaction('sync_state', 'readwrite')
        if (set) tx.objectStore('sync_state').put({ table: '_update_required', cursor: null, min_version: '9.9.9' })
        else tx.objectStore('sync_state').delete('_update_required')
        await new Promise((res) => { tx.oncomplete = res })
      }
      db.close()
    }
  }, on)
  try {
    await put(true)
    await page.reload()
    await expect(page.getByRole('alertdialog')).toBeVisible()
    await shot(page, 'update-required-390')
  } finally {
    await put(false)
  }
})

import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { fx } from './fixture'
import { goOffline, goOnline, serverAs, signInAs, waitForHook, waitForOfflineReady, waitForOutboxDrain } from './helpers'

// The day's entry (T44): a screenshot of every state for the design check, and
// the number boxes filled top to bottom with the keyboard's Next key alone.
// Pictures go to docs/design/screens/T44.
const SHOTS = resolve(import.meta.dirname, '../../docs/design/screens/T44')
const PHONE = { width: 390, height: 844 }
const NARROW = { width: 360, height: 800 }
const WIDE = { width: 1280, height: 800 }

test.beforeAll(() => mkdirSync(SHOTS, { recursive: true }))

// What a phone shows: the window, not the full page, so the fixed bottom area
// and the bottom bar sit where people see them. `bottom` scrolls to the end first.
async function shot(page: Page, name: string, bottom = false) {
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate((b) => window.scrollTo(0, b ? document.body.scrollHeight : 0), bottom)
  await page.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled' })
  await page.evaluate(() => window.scrollTo(0, 0))
}

function dayAgo(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() - n)
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

type Hook = { write(t: string, r: Record<string, unknown>, o: Record<string, unknown>): Promise<void> }

test('every state of the day\'s entry, and Next moves down the boxes', async ({ page, context }) => {
  test.setTimeout(180_000)
  const server = await serverAs('field')
  const { data: existing } = await server.from('daily_report').select('report_date').is('deleted_at', null)
  const taken = new Set((existing ?? []).map((r) => r.report_date as string))
  const day = [1, 2].map(dayAgo).find((d) => !taken.has(d))
  expect(day, 'a recent day with no report is needed; clear the demo reports to run this').toBeDefined()

  // Demo stock for the pictures: a reorder level on one item at the kitchen and
  // two dishes on the menu, made by the admin and taken away at the end.
  const admin = await serverAs('admin')
  const kitchen = (await admin.from('place').select('id').eq('name', fx.fieldPlace).is('deleted_at', null).single()).data!
  const top = (await admin.from('place').select('id').eq('name', fx.top).is('deleted_at', null).single()).data!
  const item = (await admin.from('item').select('id').eq('name', fx.usage_item).single()).data!
  const settingId = crypto.randomUUID()
  const dishes = ['Rice and beans', 'Greens'].map((name) => ({ id: crypto.randomUUID(), place_id: top.id, name }))
  // Through sync_push, as the app writes.
  const push = async (rows: { table: string; row: Record<string, unknown> }[]) => {
    const { data, error } = await admin.rpc('sync_push', {
      p_mutations: rows.map((r) => ({ mutation_id: crypto.randomUUID(), op: 'upsert', ...r })),
    })
    expect(error).toBeNull()
    expect((data as { status: string }[]).every((d) => d.status === 'applied'), JSON.stringify(data)).toBe(true)
  }
  await push([
    { table: 'item_place_setting', row: { id: settingId, item_id: item.id, place_id: kitchen.id, reorder_level: 5 } },
    ...dishes.map((row) => ({ table: 'menu_option', row })),
  ])

  await page.setViewportSize(PHONE)
  await signInAs(page, 'field')
  await waitForOfflineReady(page)
  await waitForHook(page)
  await waitForOutboxDrain(page)

  const boxes = page.locator('[role="group"]').first().getByRole('textbox')
  await expect(boxes.first()).toBeVisible()
  await page.getByLabel('Date').fill(day!)
  await expect(page.getByTestId('day-state')).toContainText('Not started')
  await shot(page, 'empty-390')

  let reportId = ''
  try {
    // Part filled: two boxes, saved as a draft. The main state, also at 360 and 1280.
    await boxes.nth(0).fill('17')
    await boxes.nth(1).fill('5')
    await page.getByRole('button', { name: 'Rice and beans' }).click()
    // Stock: 10 received, then 7 used, which leaves 3 under the reorder level of 5.
    await page.getByRole('tab', { name: 'Received today' }).click()
    await page.getByRole('button', { name: 'Add received item' }).click()
    const receipt = page.getByRole('group', { name: 'Received item 1' })
    await receipt.getByLabel('Item').selectOption({ label: fx.usage_item })
    await receipt.getByLabel('Quantity').fill('10')
    await shot(page, 'received-390-bottom', true)
    await page.getByRole('tab', { name: 'Used today' }).click()
    await page.getByLabel(`Used: ${fx.usage_item}`).fill('7')
    await expect(page.getByTestId(`balance-${item.id}`)).toContainText('reorder at 5')
    await expect(page.getByTestId('day-state')).toContainText('Draft saved')
    await shot(page, 'part-filled-390')
    await shot(page, 'part-filled-390-bottom', true)
    await page.setViewportSize(NARROW)
    await shot(page, 'part-filled-360')
    await page.setViewportSize(WIDE)
    await shot(page, 'part-filled-1280')
    await shot(page, 'part-filled-1280-bottom', true)
    await page.setViewportSize(PHONE)

    // Next alone: from the first box, each Enter (the phone's Next key) lands on the box below.
    const open = page.locator('input[data-number-field]:enabled')
    const count = await open.count()
    expect(count).toBeGreaterThan(2)
    await open.nth(0).focus()
    for (let i = 0; i < count; i++) {
      await expect(open.nth(i)).toBeFocused()
      await page.keyboard.press('Control+A')
      await page.keyboard.type(String(i + 1))
      await page.keyboard.press('Enter')
    }
    // After the last box nothing figure-like holds the focus: the keyboard closes.
    expect(await page.evaluate(() => document.activeElement?.hasAttribute('data-number-field') ?? false)).toBe(false)

    // Not yet sent: submitted offline.
    await goOffline(context)
    await page.getByRole('button', { name: 'Submit' }).click()
    await expect(page.getByTestId('day-state')).toContainText('Not sent to the server yet')
    await shot(page, 'not-sent-390')
    await goOnline(context)
    await waitForOutboxDrain(page)
    await expect(page.getByTestId('day-state')).toContainText('Sent to the server')

    const { data: reports } = await server.from('daily_report').select('id').eq('report_date', day!).is('deleted_at', null)
    reportId = reports![0].id

    // Submitted: read-only, with Edit.
    await expect(boxes.first()).toBeDisabled()
    await shot(page, 'submitted-390')

    // Editing a submitted day: the reason dialog.
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    await boxes.nth(0).fill('20')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await page.getByLabel('Reason for the change').fill('miscounted the first row')
    await expect(page.getByRole('button', { name: 'Save correction' })).toBeEnabled()
    await page.screenshot({ path: `${SHOTS}/correction-dialog-390.png`, animations: 'disabled' })
    await page.getByRole('button', { name: 'Save correction' }).click()
    await expect(boxes.first()).toBeDisabled()
    await waitForOutboxDrain(page)

    // The history of the day.
    await page.getByRole('button', { name: 'History' }).click()
    await expect(page.getByTestId('history-entry').filter({ hasText: 'miscounted the first row' })).toContainText('from 1 to 20')
    await page.getByTestId('history-entry').last().scrollIntoViewIfNeeded()
    await page.screenshot({ path: `${SHOTS}/history-390.png`, animations: 'disabled' })

    // A rejected change: a change to the submitted day with no reason, which the server refuses.
    await page.evaluate((id) => (window as unknown as { __fieldmisE2E: Hook }).__fieldmisE2E
      .write('daily_report', { id, note: 'changed without a reason' }, {}), reportId)
    await expect(page.getByTestId('day-state')).toContainText('The server refused this day', { timeout: 20_000 })
    await shot(page, 'rejected-390')
  } finally {
    await goOnline(context)
    if (reportId) {
      const { data: lines } = await server.from('count_line').select('id').eq('report_id', reportId).is('deleted_at', null)
      const { data: moves } = await server.from('stock_movement').select('id').eq('report_id', reportId).is('deleted_at', null)
      await page.evaluate(async ([report, ids, moveIds]) => {
        const hook = (window as unknown as { __fieldmisE2E: Hook }).__fieldmisE2E
        for (const id of moveIds as string[]) await hook.write('stock_movement', { id }, { op: 'delete', reason: 'e2e clean up' })
        for (const id of ids as string[]) await hook.write('count_line', { id }, { op: 'delete', reason: 'e2e clean up' })
        await hook.write('daily_report', { id: report as string }, { op: 'delete', reason: 'e2e clean up' })
      }, [reportId, (lines ?? []).map((l) => l.id as string), (moves ?? []).map((m) => m.id as string)] as const)
      await waitForOutboxDrain(page)
    }
    const { error } = await admin.rpc('sync_push', {
      p_mutations: [{ table: 'item_place_setting', id: settingId }, ...dishes.map((d) => ({ table: 'menu_option', id: d.id }))]
        .map((r) => ({ mutation_id: crypto.randomUUID(), op: 'delete', table: r.table, row: { id: r.id } })),
    })
    expect(error).toBeNull()
  }

  // Outside the correction window: read-only with the note.
  await page.getByLabel('Date').fill(dayAgo(10))
  await expect(page.getByTestId('edit-refusal')).toBeVisible()
  await shot(page, 'outside-window-390')

  // A future date: the device's clock is set back a day while the screen shows today.
  await page.getByLabel('Date').fill(dayAgo(0))
  await expect(page.getByTestId('day-state')).toBeVisible()
  await page.clock.setFixedTime(new Date(Date.now() - 24 * 3600_000))
  await page.getByRole('button', { name: 'Last 60 days' }).click()
  await expect(page.getByText('This day has not come yet')).toBeVisible()
  await page.getByRole('button', { name: 'Last 60 days' }).click()
  await shot(page, 'future-390')
})

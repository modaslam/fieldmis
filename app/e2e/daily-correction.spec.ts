import { expect, test, type Page } from '@playwright/test'
import { serverAs, signInAs, waitForHook, waitForOfflineReady, waitForOutboxDrain } from './helpers'

function dayAgo(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() - n)
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

async function removeLocally(page: Page, reportId: string, lineIds: string[]) {
  await page.evaluate(async ([report, lines]) => {
    const hook = (window as unknown as { __fieldmisE2E: { write(t: string, r: Record<string, unknown>, o: Record<string, unknown>): Promise<void> } }).__fieldmisE2E
    for (const id of lines as string[]) await hook.write('count_line', { id }, { op: 'delete', reason: 'e2e clean up' })
    await hook.write('daily_report', { id: report as string }, { op: 'delete', reason: 'e2e clean up' })
  }, [reportId, lineIds] as const)
}

test('a field user corrects yesterday with a reason and a manager sees old and new values in History', async ({ page, browser }) => {
  const fieldServer = await serverAs('field')
  const { data: existing, error } = await fieldServer.from('daily_report').select('report_date').is('deleted_at', null)
  expect(error).toBeNull()
  const taken = new Set((existing ?? []).map((r) => r.report_date as string))
  const day = [1, 2].map(dayAgo).find((d) => !taken.has(d))
  // Fail, not skip: this is the task's "Done when" check and must not pass unrun.
  expect(day, 'every recent day already has a report; clear the demo reports to run this').toBeDefined()

  await signInAs(page, 'field')
  await waitForOfflineReady(page)
  await waitForHook(page)
  await waitForOutboxDrain(page)

  const boxes = page.locator('[role="group"]').first().getByRole('textbox')
  await expect(boxes.first()).toBeVisible()
  await page.getByLabel('Date').fill(day!)
  await expect(page.getByTestId('day-state')).toContainText('Not started')

  let reportId = ''
  let lineIds: string[] = []
  try {
    await boxes.nth(0).fill('17')
    await boxes.nth(1).fill('5')
    await page.getByRole('button', { name: 'Submit' }).click()
    await expect(page.getByTestId('day-state')).toContainText('Submitted')
    await waitForOutboxDrain(page)
    await expect(page.getByTestId('day-state')).toContainText('Sent to the server')

    // A submitted day opens read-only, with an Edit button.
    await expect(boxes.first()).toBeDisabled()
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    await expect(boxes.first()).toBeEnabled()
    await boxes.nth(0).fill('20')
    // The reason is asked for in a dialog.
    await page.getByRole('button', { name: 'Save changes' }).click()
    // The reason is required before the correction can be saved.
    await expect(page.getByRole('button', { name: 'Save correction' })).toBeDisabled()
    await page.getByLabel('Reason for the change').fill('miscounted the first row')
    await page.getByRole('button', { name: 'Save correction' }).click()
    // The screen locks again once the correction is queued; then wait for the server.
    await expect(boxes.first()).toBeDisabled()
    await waitForOutboxDrain(page)
    await expect(page.getByTestId('day-state')).toContainText('Sent to the server')

    const { data: reports } = await fieldServer.from('daily_report').select('id, place_id').eq('report_date', day!).is('deleted_at', null)
    expect(reports).toHaveLength(1)
    reportId = reports![0].id
    const placeId = reports![0].place_id as string
    const { data: lines } = await fieldServer.from('count_line').select('id, value').eq('report_id', reportId).is('deleted_at', null)
    expect(lines!.map((l) => Number(l.value)).sort((a, b) => a - b)).toEqual([5, 20])
    lineIds = lines!.map((l) => l.id)

    // The manager reaches that reporting place through the place picker and reads the history.
    const managerContext = await browser.newContext()
    try {
      const mp = await managerContext.newPage()
      await signInAs(mp, 'manager')
      await mp.getByRole('button', { name: 'Daily', exact: true }).click()
      await mp.getByRole('combobox', { name: /^Place/ }).selectOption(placeId)
      await mp.getByLabel('Date').fill(day!)
      await expect(mp.getByTestId('day-state')).toContainText('Submitted', { timeout: 30_000 })
      await mp.getByRole('button', { name: 'History' }).click()
      const entries = mp.getByTestId('history-entry')
      await expect(entries.filter({ hasText: 'miscounted the first row' })).toContainText('from 17 to 20')
    } finally {
      await managerContext.close()
    }
  } finally {
    if (reportId) {
      await removeLocally(page, reportId, lineIds)
      await waitForOutboxDrain(page)
    }
  }
})

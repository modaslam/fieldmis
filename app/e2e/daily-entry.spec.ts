import { expect, test, type Page } from '@playwright/test'
import { goOffline, goOnline, serverAs, signInAs, waitForHook, waitForOfflineReady, waitForOutboxDrain } from './helpers'

function dayAgo(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() - n)
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** Removes the rows the test made, through the app's own write path. */
async function removeLocally(page: Page, reportId: string, lineIds: string[]) {
  await page.evaluate(async ([report, lines]) => {
    const hook = (window as unknown as { __fieldmisE2E: { write(t: string, r: Record<string, unknown>, o: Record<string, unknown>): Promise<void> } }).__fieldmisE2E
    for (const id of lines as string[]) await hook.write('count_line', { id }, { op: 'delete', reason: 'e2e clean up' })
    await hook.write('daily_report', { id: report as string }, { op: 'delete', reason: 'e2e clean up' })
  }, [reportId, lineIds] as const)
}

test('a field user enters a day offline, submits it, and the rows reach the server as submitted', async ({ page, context }) => {
  const server = await serverAs('field')
  const { data: existing, error } = await server.from('daily_report').select('report_date').is('deleted_at', null)
  expect(error).toBeNull()
  const taken = new Set((existing ?? []).map((r) => r.report_date as string))
  // A recent day nobody has entered. Not today and not the edge of the window: the place's own calendar day can differ from the device's.
  const day = [1, 2].map(dayAgo).find((d) => !taken.has(d))
  // Fail, not skip: this is the task's "Done when" check and must not pass unrun.
  expect(day, 'every recent day already has a report; clear the demo reports to run this').toBeDefined()

  await signInAs(page, 'field')
  await waitForOfflineReady(page)
  await waitForHook(page)
  await waitForOutboxDrain(page)

  const group = page.locator('[role="group"]').first()
  const boxes = group.getByRole('textbox')
  await expect(boxes.first()).toBeVisible()
  await page.getByLabel('Date').fill(day!)
  await expect(page.getByTestId('day-state')).toContainText('Not started')
  await expect(boxes.first()).toBeVisible()

  let reportId = ''
  let lineIds: string[] = []
  try {
    await goOffline(context)
    await boxes.nth(0).fill('17')
    await boxes.nth(1).fill('5')
    await expect(page.getByTestId('grand-total')).toHaveText('22')
    await expect(page.getByTestId('day-state')).toContainText('Draft saved')

    await page.getByRole('button', { name: 'Submit' }).click()
    await expect(page.getByTestId('day-state')).toContainText('Submitted')
    await expect(page.getByTestId('day-state')).toContainText('Not sent to the server yet')
    await expect(page.getByRole('button', { name: 'Submit' })).toHaveCount(0)

    // Nothing has reached the server while offline.
    const before = await server.from('daily_report').select('id').eq('report_date', day!).is('deleted_at', null)
    expect(before.data).toEqual([])

    await goOnline(context)
    await waitForOutboxDrain(page)
    await expect(page.getByTestId('day-state')).toContainText('Sent to the server')

    const { data: reports } = await server.from('daily_report').select('id, status').eq('report_date', day!).is('deleted_at', null)
    expect(reports).toHaveLength(1)
    expect(reports![0].status).toBe('submitted')
    reportId = reports![0].id
    const { data: lines } = await server.from('count_line').select('id, value').eq('report_id', reportId).is('deleted_at', null)
    expect(lines!.map((l) => Number(l.value)).sort((a, b) => a - b)).toEqual([5, 17])
    lineIds = lines!.map((l) => l.id)
  } finally {
    await goOnline(context)
    if (reportId) {
      await removeLocally(page, reportId, lineIds)
      await waitForOutboxDrain(page)
    }
  }
})

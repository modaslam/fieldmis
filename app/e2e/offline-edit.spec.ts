import { expect, test } from '@playwright/test'
import { goOffline, goOnline, localRow, localWrite, outboxCounts, serverAs, signInAs, waitForHook, waitForOfflineReady, waitForOutboxDrain } from './helpers'

test('a place renamed offline survives a reload and reaches the server when back online', async ({ page, context }) => {
  const server = await serverAs('admin')
  const { data: places, error } = await server.from('place').select('id, name, version').is('deleted_at', null).order('name').limit(1)
  expect(error).toBeNull()
  const original = places![0]
  const renamed = `${original.name} (e2e ${Date.now()})`

  const serverName = async () =>
    (await server.from('place').select('name').eq('id', original.id).single()).data?.name

  await signInAs(page, 'admin')
  await waitForOfflineReady(page)
  await waitForHook(page)
  await waitForOutboxDrain(page)

  try {
    await goOffline(context)
    await localWrite(page, 'place', { id: original.id, name: renamed }, 'e2e rename')
    await expect(page.getByRole('status')).toContainText('1 waiting to send')
    expect((await outboxCounts(page)).pending).toBe(1)

    // The edit must outlive a reload with no connection.
    await page.reload()
    await waitForHook(page)
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
    expect((await localRow(page, 'place', original.id))?.name).toBe(renamed)
    expect((await outboxCounts(page)).pending).toBe(1)
    expect(await serverName()).toBe(original.name)

    await goOnline(context)
    await waitForOutboxDrain(page)
    await expect.poll(serverName).toBe(renamed)
  } finally {
    // Put the demo data back so the test can run again.
    await goOnline(context)
    await waitForHook(page)
    await localWrite(page, 'place', { id: original.id, name: original.name }, 'e2e restore')
    await waitForOutboxDrain(page)
    await expect.poll(serverName).toBe(original.name)
  }
})

import { expect, test } from '@playwright/test'
import { serverAs, signInAs } from './helpers'

const STAMP = Date.now()
const SITE = `E2E Site ${STAMP}`
const UNITS = [`E2E Unit A ${STAMP}`, `E2E Unit B ${STAMP}`]

test('an admin adds a place with two places beneath it and an enrolment, links it to a kitchen; the chef sees it after sync', async ({ page, browser }) => {
  const admin = await serverAs('admin')
  const { data: hub } = await admin.from('place').select('id, name, parent_id, type_key').eq('name', 'Kitchen 1').single()
  const { data: types } = await admin.from('place_type').select('key, label, parent_type_key, counted')
  const siteType = types!.find((x) => x.counted && x.parent_type_key === types!.find((y) => y.key === hub!.type_key)!.parent_type_key)!
  const unitType = types!.find((x) => x.counted && x.parent_type_key === siteType.key)!
  const { data: parent } = await admin.from('place').select('name').eq('id', hub!.parent_id).single()

  await signInAs(page, 'admin')
  await page.getByRole('button', { name: 'Admin' }).click()
  await page.getByRole('tab', { name: 'Places' }).click()
  const tree = page.getByRole('list', { name: 'Places', exact: true })
  const pick = (name: string) => tree.getByRole('button', { name: new RegExp(`${name}$`) })

  // A new place under the kitchen's parent, then two beneath it.
  await pick(parent!.name).click()
  let add = page.getByRole('form', { name: 'Add a place' })
  await add.getByLabel('Type').selectOption({ label: siteType.label })
  await add.getByLabel('Name').fill(SITE)
  await add.getByRole('button', { name: 'Add a place' }).click()
  await expect(pick(SITE)).toBeVisible()

  await pick(SITE).click()
  add = page.getByRole('form', { name: 'Add a place' })
  for (const name of UNITS) {
    await add.getByLabel('Type').selectOption({ label: unitType.label })
    await add.getByLabel('Name').fill(name)
    await add.getByRole('button', { name: 'Add a place' }).click()
    await expect(pick(name)).toBeVisible()
  }

  // Enrolment on the site; a second figure closes the first.
  await pick(SITE).click()
  const enrol = page.getByRole('form', { name: 'Add a figure' })
  await enrol.getByLabel('Number').fill('90')
  await enrol.getByLabel('From').fill('2026-01-01')
  await enrol.getByRole('button', { name: 'Add a figure' }).click()
  await expect(page.getByRole('list', { name: 'Enrolment' }).getByText(/^90 · 2026-01-01 to open/)).toBeVisible()
  await enrol.getByLabel('Number').fill('110')
  await enrol.getByLabel('From').fill('2026-06-01')
  await enrol.getByRole('button', { name: 'Add a figure' }).click()
  await expect(page.getByRole('list', { name: 'Enrolment' }).getByText(/^90 · 2026-01-01 to 2026-05-31/)).toBeVisible()
  await expect(page.getByRole('list', { name: 'Enrolment' }).getByText(/^110 · 2026-06-01 to open/)).toBeVisible()

  // The kitchen starts supplying it.
  await pick('Kitchen 1').click()
  const supply = page.getByRole('form', { name: 'Add a supplied place' })
  await supply.getByLabel('Supplied place').selectOption({ label: SITE })
  await supply.getByLabel('From').fill('2026-01-01')
  await supply.getByRole('button', { name: 'Add a supplied place' }).click()
  await expect(page.getByRole('list', { name: 'Places it supplies' }).getByText(SITE)).toBeVisible()

  try {
    // The chef signs in on their own phone and sees the new place and its two counting places.
    const context = await browser.newContext()
    const chefPage = await context.newPage()
    await signInAs(chefPage, 'chef')
    for (const name of UNITS) await expect(chefPage.getByText(name)).toBeVisible({ timeout: 30_000 })
    await expect(chefPage.getByText(SITE).first()).toBeVisible()
    await context.close()
  } finally {
    // Clean up through the same write path the page used.
    const ids = async (table: string, col: string, vals: string[]) =>
      ((await admin.from(table).select('id').in(col, vals).is('deleted_at', null)).data ?? []).map((r) => r.id as string)
    const { data: made } = await admin.from('place').select('id').in('name', [SITE, ...UNITS])
    const placeIds = (made ?? []).map((r) => r.id as string)
    const del = (table: string, rows: string[]) => rows.map((id) => ({ mutation_id: crypto.randomUUID(), table, op: 'delete', row: { id } }))
    await admin.rpc('sync_push', {
      p_mutations: [
        ...del('place_link', await ids('place_link', 'to_place_id', placeIds)),
        ...del('place_target', await ids('place_target', 'place_id', placeIds)),
        ...del('place', placeIds.filter((id) => id !== placeIds[0]).concat(placeIds[0])),
      ],
    })
  }
})

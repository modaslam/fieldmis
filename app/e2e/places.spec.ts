import { expect, test, type Page } from '@playwright/test'
import { serverAs, signInAs } from './helpers'
import { fx } from './fixture'

const STAMP = Date.now()
const SITE = `E2E Site ${STAMP}`
const UNITS = [`E2E Unit A ${STAMP}`, `E2E Unit B ${STAMP}`]

// Counted places reach a reporting place in one of two ways, and the project's
// place types say which: beneath it (a counted type whose parent is the
// reporting type), or beside it and supplied through a link (a counted type
// under the reporting type's parent). The test builds whichever this project has.

/** Adds the places named under the selected place, each of the given type. */
async function addPlaces(page: Page, typeLabel: string, names: string[], pick: (name: string) => ReturnType<Page['getByRole']>) {
  const add = page.getByRole('form', { name: 'Add a place' })
  for (const name of names) {
    await add.getByLabel('Type').selectOption({ label: typeLabel })
    await add.getByLabel('Name').fill(name)
    await add.getByRole('button', { name: 'Add a place' }).click()
    await expect(pick(name)).toBeVisible()
  }
}

/** Two dated target figures on the selected place: the second closes the first. */
async function addTargets(page: Page) {
  const form = page.getByRole('form', { name: 'Add a figure' })
  const list = page.getByRole('list', { name: 'Target' })
  await form.getByLabel('Number').fill('90')
  await form.getByLabel('From').fill('2026-01-01')
  await form.getByRole('button', { name: 'Add a figure' }).click()
  await expect(list.getByText(/^90 · Jan 1, 2026 to open/)).toBeVisible()
  await form.getByLabel('Number').fill('110')
  await form.getByLabel('From').fill('2026-06-01')
  await form.getByRole('button', { name: 'Add a figure' }).click()
  await expect(list.getByText(/^90 · Jan 1, 2026 to May 31, 2026/)).toBeVisible()
  await expect(list.getByText(/^110 · Jun 1, 2026 to open/)).toBeVisible()
}

test('an admin adds counted places with a target where the field user counts; the field user sees them after sync', async ({ page, browser }) => {
  const admin = await serverAs('admin')
  const { data: hub } = await admin.from('place').select('id, name, parent_id, type_key').eq('name', fx.fieldPlace).single()
  const { data: types } = await admin.from('place_type').select('key, label, parent_type_key, counted')
  const hubType = types!.find((y) => y.key === hub!.type_key)!
  const ownType = types!.find((x) => x.counted && x.parent_type_key === hubType.key)
  const siteType = types!.find((x) => x.counted && x.parent_type_key === hubType.parent_type_key)
  const unitType = siteType && types!.find((x) => x.counted && x.parent_type_key === siteType.key)
  expect(ownType ?? (siteType && unitType), `${fx.project}: no counted place type beneath or beside ${hubType.key}`).toBeTruthy()
  const { data: parent } = await admin.from('place').select('name').eq('id', hub!.parent_id).single()

  await signInAs(page, 'admin')
  await page.getByRole('button', { name: 'Admin' }).click()
  await page.getByRole('tab', { name: 'Places' }).click()
  const tree = page.getByRole('list', { name: 'Places', exact: true })
  const pick = (name: string) => tree.getByRole('button', { name: new RegExp(`^${name}( |$)`) })
  const made = ownType ? UNITS : [SITE, ...UNITS]

  if (ownType) {
    // Beneath the reporting place: two counted places, a target on the first.
    await pick(hub!.name).click()
    await addPlaces(page, ownType.label, UNITS, pick)
    await pick(UNITS[0]).click()
    await addTargets(page)
  } else {
    // Beside it: a new place under the reporting place's parent, two beneath
    // that, a target on it, and the reporting place starts supplying it.
    await pick(parent!.name).click()
    await addPlaces(page, siteType!.label, [SITE], pick)
    await pick(SITE).click()
    await addPlaces(page, unitType!.label, UNITS, pick)
    await pick(SITE).click()
    await addTargets(page)
    await pick(hub!.name).click()
    const supply = page.getByRole('form', { name: 'Add a supplied place' })
    await supply.getByLabel('Supplied place').selectOption({ label: SITE })
    await supply.getByLabel('From').fill('2026-01-01')
    await supply.getByRole('button', { name: 'Add a supplied place' }).click()
    await expect(page.getByRole('list', { name: 'Places it supplies' }).getByText(SITE, { exact: true })).toBeVisible()
  }

  try {
    // The field user signs in on their own phone and has a box for each new counted place.
    const context = await browser.newContext()
    const fieldPage = await context.newPage()
    await signInAs(fieldPage, 'field')
    for (const name of UNITS) await expect(fieldPage.getByText(name)).toBeVisible({ timeout: 30_000 })
    if (!ownType) await expect(fieldPage.getByText(SITE).first()).toBeVisible()
    await context.close()
  } finally {
    // Clean up through the same write path the page used: links and targets, then children before parents.
    const ids = async (table: string, col: string, vals: string[]) =>
      ((await admin.from(table).select('id').in(col, vals).is('deleted_at', null)).data ?? []).map((r) => r.id as string)
    const { data: rows } = await admin.from('place').select('id, name').in('name', made)
    const placeIds = made.slice().reverse().map((n) => (rows ?? []).find((r) => r.name === n)?.id as string | undefined).filter((x): x is string => !!x)
    const del = (table: string, ids: string[]) => ids.map((id) => ({ mutation_id: crypto.randomUUID(), table, op: 'delete', row: { id } }))
    await admin.rpc('sync_push', {
      p_mutations: [
        ...del('place_link', await ids('place_link', 'to_place_id', placeIds)),
        ...del('place_target', await ids('place_target', 'place_id', placeIds)),
        ...del('place', placeIds),
      ],
    })
  }
})

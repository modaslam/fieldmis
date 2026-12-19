// Function test for send-requisition, in dry-run: the real handler against the
// local database, with a mailer that records instead of sending.
//   npm run fn:test        (needs `supabase start` and the demo seed)
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, describe, it } from 'node:test'
import { existsSync } from 'node:fs'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { adminClient, connection, ROOT } from '../../seed/lib.ts'
import { loginVars, personaPlace, readDemo, topOf, type Persona } from '../../../config/project.ts'
import { handle, type Deps, type Mail, type Mailer } from './handler.ts'
import { renderRequisitionEmail } from './render.ts'

if (existsSync(`${ROOT}/.env.local`)) process.loadEnvFile(`${ROOT}/.env.local`)

// The project FIELDMIS_CONFIG names (feeding when unset): its demo places.
const demo = readDemo()

describe('email text', () => {
  const base = {
    programme: 'Feeding programme',
    vendorName: 'Green <Grocer>',
    placeLabel: 'Kitchen',
    placeName: 'K1',
    periodStart: '2026-03-02',
    periodEnd: '2026-03-08',
    note: null,
    lines: [{ item: 'Tomato & onion', qty: 12.5, unit: 'kg' }],
  }
  it('uses the language of the vendor place and escapes text', () => {
    const fr = renderRequisitionEmail({ ...base, locale: 'fr-KE' })
    assert.match(fr.subject, /commande pour Kitchen K1/)
    assert.match(fr.html, /Bonjour Green &lt;Grocer&gt;,/)
    assert.match(fr.html, /Tomato &amp; onion/)
    assert.match(fr.html, /<th[^>]*>Quantité<\/th>/)
    assert.match(fr.html, /12,5/)
  })
  it('falls back to English for an unknown or missing locale', () => {
    for (const locale of [null, 'xx', 'zz-ZZ']) {
      assert.match(renderRequisitionEmail({ ...base, locale }).html, /<th[^>]*>Quantity<\/th>/)
    }
  })
})

describe('send-requisition (dry-run)', () => {
  const { url, anonKey } = connection()
  const admin: SupabaseClient = adminClient()
  const opts = { auth: { autoRefreshToken: false, persistSession: false } }
  const created = { requisitions: [] as string[], vendor: '' }
  let mails: Mail[] = []
  let failNext = false
  const mailer: Mailer = (m) => {
    if (failNext) {
      failNext = false
      return Promise.resolve({ ok: false, error: '503 provider down' })
    }
    mails.push(m)
    return Promise.resolve({ ok: true })
  }
  const dbs: Record<string, SupabaseClient> = {}
  let place = ''
  let category = ''
  let items: { id: string; name: string }[] = []

  async function login(role: Persona): Promise<SupabaseClient> {
    const c = createClient(url, anonKey, opts)
    const { error } = await c.auth.signInWithPassword({
      email: process.env[loginVars(role).email]!,
      password: process.env[loginVars(role).password]!,
    })
    assert.ifError(error)
    return c
  }
  const deps = (userDb: SupabaseClient): Deps => ({ userDb, adminDb: admin, mailer, from: 'orders@test.invalid', programmeName: 'Test programme', dryRun: true })
  const call = (userDb: SupabaseClient, requisitionId: string, extra: object = {}) =>
    handle({ requisition_id: requisitionId, ...extra }, deps(userDb))

  /** A request at the field user's place, directly in the database (as the server may). */
  async function makeRequest(status: string, withVendor = true): Promise<string> {
    const id = randomUUID()
    const { error } = await admin.from('requisition').insert({
      id, place_id: place, category_id: category, period_start: '2026-03-02', period_end: '2026-03-08',
      status, vendor_id: withVendor ? created.vendor : null,
    })
    assert.ifError(error)
    created.requisitions.push(id)
    const { error: lineErr } = await admin.from('requisition_line').insert(
      items.slice(0, 2).map((it, i) => ({ id: randomUUID(), requisition_id: id, item_id: it.id, qty_requested: 10, qty_approved: i === 0 ? 8 : 0 })),
    )
    assert.ifError(lineErr)
    return id
  }
  const messages = async (id: string) => (await admin.from('outbound_message').select('*').eq('ref_id', id)).data ?? []
  const statusOf = async (id: string) => (await admin.from('requisition').select('status, sent_at').eq('id', id).single()).data!

  before(async () => {
    for (const r of ['field', 'field2', 'admin'] as Persona[]) dbs[r] = await login(r)
    const { data: k } = await admin.from('place').select('id, parent_id').eq('name', personaPlace(demo, 'field').name).single()
    place = k!.id
    const { data: root } = await admin.from('place').select('id').is('parent_id', null).eq('name', topOf(demo, personaPlace(demo, 'field')).name).single()
    const { data: its } = await admin.from('item').select('id, name, category_id').eq('active', true).is('deleted_at', null)
    const byCat = Map.groupBy(its!, (i) => i.category_id)
    const [cat, list] = [...byCat.entries()].find(([, l]) => l.length >= 2)!
    category = cat
    items = list
    created.vendor = randomUUID()
    const { error } = await admin.from('vendor').insert({ id: created.vendor, place_id: root!.id, name: 'T30 test vendor', email: 'vendor@test.invalid', active: true })
    assert.ifError(error)
  })
  after(async () => {
    const now = new Date().toISOString()
    for (const id of created.requisitions) {
      await admin.from('outbound_message').delete().eq('ref_id', id)
      await admin.from('requisition_line').update({ deleted_at: now }).eq('requisition_id', id)
      await admin.from('requisition').update({ deleted_at: now }).eq('id', id)
    }
    if (created.vendor) await admin.from('vendor').update({ deleted_at: now, active: false }).eq('id', created.vendor)
  })

  it('refuses a caller who is not signed in', async () => {
    const id = await makeRequest('approved')
    const r = await call(createClient(url, anonKey, opts), id)
    assert.equal(r.status, 401)
    assert.deepEqual(await messages(id), [])
    assert.equal((await statusOf(id)).status, 'approved')
  })

  it('refuses a caller without req.approve at the place', async () => {
    const id = await makeRequest('approved')
    const field = await call(dbs.field, id)
    assert.equal(field.status, 403)
    assert.equal(field.body.error, 'not_permitted')
    const outsider = await call(dbs.field2, id) // another top-level place: cannot even see it
    assert.equal(outsider.status, 404)
    assert.deepEqual(await messages(id), [])
    assert.equal((await statusOf(id)).status, 'approved')
    assert.equal(mails.length, 0)
  })

  it('refuses a request that is not approved', async () => {
    for (const status of ['draft', 'submitted', 'rejected', 'sent']) {
      const id = await makeRequest(status)
      const r = await call(dbs.admin, id)
      assert.equal(r.status, 409, status)
      assert.equal(r.body.error, 'not_approved')
      assert.deepEqual(await messages(id), [])
      assert.equal((await statusOf(id)).status, status)
    }
    assert.equal(mails.length, 0)
  })

  it('refuses a bad id and an unknown request', async () => {
    assert.equal((await handle({ requisition_id: 'nope' }, deps(dbs.admin))).status, 400)
    assert.equal((await call(dbs.admin, randomUUID())).status, 404)
  })

  it('refuses an approved request with no vendor', async () => {
    const id = await makeRequest('approved', false)
    assert.equal((await call(dbs.admin, id)).body.error, 'no_vendor')
  })

  it('previews the email without sending or logging it', async () => {
    const id = await makeRequest('approved')
    const r = await call(dbs.admin, id, { preview: true })
    assert.equal(r.status, 200)
    assert.equal(r.body.to, 'vendor@test.invalid')
    assert.match(String(r.body.subject), /Test programme/)
    assert.match(String(r.body.html), new RegExp(items[0].name))
    assert.doesNotMatch(String(r.body.html), new RegExp(`>${items[1].name}<`), 'a line with nothing approved is left out')
    assert.deepEqual(await messages(id), [])
    assert.equal((await statusOf(id)).status, 'approved')
    assert.equal(mails.length, 0)
  })

  it('sends: writes outbound_message and moves the status to sent', async () => {
    mails = []
    const id = await makeRequest('approved')
    const r = await call(dbs.admin, id)
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.equal(r.body.status, 'sent')
    assert.equal(mails.length, 1)
    assert.equal(mails[0].to, 'vendor@test.invalid')
    assert.match(mails[0].html, /8/)
    const [m] = await messages(id)
    assert.equal(m.kind, 'requisition_email')
    assert.equal(m.status, 'sent')
    assert.equal(m.to_address, 'vendor@test.invalid')
    assert.equal(m.subject, mails[0].subject)
    assert.ok(m.sent_at)
    assert.equal(mails[0].idempotencyKey, m.id)
    const req = await statusOf(id)
    assert.equal(req.status, 'sent')
    assert.ok(req.sent_at)
    // a second try is refused: it is no longer approved
    assert.equal((await call(dbs.admin, id)).status, 409)
    assert.equal(mails.length, 1)
  })

  it('logs a provider failure and leaves the request approved', async () => {
    mails = []
    const id = await makeRequest('approved')
    failNext = true
    const r = await call(dbs.admin, id)
    assert.equal(r.status, 502)
    const [m] = await messages(id)
    assert.equal(m.status, 'failed')
    assert.match(m.error, /503/)
    assert.equal((await statusOf(id)).status, 'approved')
  })
})

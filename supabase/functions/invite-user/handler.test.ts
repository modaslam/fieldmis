// Function test for invite-user: the real handler against the local database.
//   npm run fn:test        (needs `supabase start` and the demo seed)
import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { existsSync } from 'node:fs'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { adminClient, connection, ROOT } from '../../seed/lib.ts'
import { loginVars, personaPlace, readDemo, type Persona } from '../../../config/project.ts'
import { handle, toAuthEmail, type Deps } from './handler.ts'

if (existsSync(`${ROOT}/.env.local`)) process.loadEnvFile(`${ROOT}/.env.local`)

// The project FIELDMIS_CONFIG names (feeding when unset): its demo places and roles.
const demo = readDemo()
const fieldRole = demo.users.find((u) => u.persona === 'field')!.role

describe('invite-user', () => {
  const { url, anonKey } = connection()
  const admin: SupabaseClient = adminClient()
  const opts = { auth: { autoRefreshToken: false, persistSession: false } }
  const dbs: Record<string, SupabaseClient> = {}
  const madeUsers: string[] = []
  const suffix = Date.now()
  let place = ''
  let otherPlace = ''

  const creds = (role: Persona) => ({ email: process.env[loginVars(role).email]!, password: process.env[loginVars(role).password]! })
  async function login(role: Persona): Promise<SupabaseClient> {
    const c = createClient(url, anonKey, opts)
    const { error } = await c.auth.signInWithPassword(creds(role))
    assert.ifError(error)
    return c
  }
  const deps = (userDb: SupabaseClient): Deps => ({ userDb, adminDb: admin })
  const call = (as: string, body: object) => handle(body, deps(dbs[as]))
  const canSignIn = async (email: string, password: string) =>
    (await createClient(url, anonKey, opts).auth.signInWithPassword({ email, password })).error === null
  const profile = async (id: string) => (await admin.from('profile').select('*').eq('id', id).single()).data!

  before(async () => {
    for (const r of ['field', 'manager', 'admin'] as Persona[]) dbs[r] = await login(r)
    place = (await admin.from('place').select('id').eq('name', personaPlace(demo, 'field').name).single()).data!.id
    otherPlace = (await admin.from('place').select('id').eq('name', demo.e2e.other_reporting_place).single()).data!.id
  })
  after(async () => {
    for (const id of madeUsers) {
      await admin.from('assignment').delete().eq('user_id', id)
      await admin.from('profile').delete().eq('id', id)
      await admin.auth.admin.deleteUser(id)
    }
  })

  const invite = (as: string, extra: object = {}) =>
    call(as, { action: 'invite', login: `fn-test-${suffix}`, full_name: 'Test Field User', role_key: fieldRole, place_id: place, ...extra })

  it('maps a login name like the sign-in form does', () => {
    assert.equal(toAuthEmail('Amina'), 'amina@users.invalid')
    assert.equal(toAuthEmail('a@b.org'), 'a@b.org')
  })

  it('refuses a caller without admin.users, creating nothing', async () => {
    for (const as of ['field', 'manager']) {
      const r = await invite(as)
      assert.equal(r.status, 403, as)
      assert.equal(r.body.error, 'not_permitted')
    }
    const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
    assert.equal(data.users.some((u) => u.email === toAuthEmail(`fn-test-${suffix}`)), false)
  })

  it('refuses a missing field, an unknown role and an unknown action', async () => {
    assert.equal((await invite('admin', { full_name: '' })).status, 400)
    assert.equal((await invite('admin', { place_id: 'nope' })).status, 400)
    assert.equal((await invite('admin', { role_key: 'no_such_role' })).body.error, 'unknown_role')
    assert.equal((await call('admin', { action: 'explode' })).status, 400)
  })

  let userId = ''
  let password = ''
  it('creates the user, the profile and the first assignment; the user can sign in', async () => {
    const r = await invite('admin', { phone: '555', locale: 'en' })
    assert.equal(r.status, 200, JSON.stringify(r.body))
    userId = String(r.body.user_id)
    madeUsers.push(userId)
    password = String(r.body.temporary_password)
    assert.equal(r.body.login, `fn-test-${suffix}@users.invalid`)
    const p = await profile(userId)
    assert.equal(p.full_name, 'Test Field User')
    assert.equal(p.active, true)
    const { data: a } = await admin.from('assignment').select('role_key, place_id').eq('user_id', userId)
    assert.deepEqual(a, [{ role_key: fieldRole, place_id: place }])
    assert.equal(await canSignIn(String(r.body.login), password), true)
  })

  it('refuses a duplicate email and leaves the first user as it was', async () => {
    const again = await invite('admin')
    assert.equal(again.status, 409)
    assert.equal(again.body.error, 'email_taken')
    const sameDemo = await invite('admin', { login: creds('field').email.toUpperCase() })
    assert.equal(sameDemo.body.error, 'email_taken')
    const { data: a } = await admin.from('assignment').select('id').eq('user_id', userId)
    assert.equal(a!.length, 1)
    assert.equal(await canSignIn(`fn-test-${suffix}@users.invalid`, password), true)
  })

  it('the new user reaches only their place', async () => {
    const newUser = createClient(url, anonKey, opts)
    assert.ifError((await newUser.auth.signInWithPassword({ email: `fn-test-${suffix}@users.invalid`, password })).error)
    const { data: mine } = await newUser.rpc('can', { p_permission: 'daily.enter', p_place_id: place })
    const { data: other } = await newUser.rpc('can', { p_permission: 'daily.enter', p_place_id: otherPlace })
    assert.equal(mine, true)
    assert.equal(other, false)
  })

  it('deactivate: refused for a non-admin; for an admin it blocks sign-in and access at once', async () => {
    const newUser = createClient(url, anonKey, opts)
    assert.ifError((await newUser.auth.signInWithPassword({ email: `fn-test-${suffix}@users.invalid`, password })).error)
    assert.equal((await call('field', { action: 'deactivate', user_id: userId })).status, 403)
    assert.equal((await profile(userId)).active, true)

    const r = await call('admin', { action: 'deactivate', user_id: userId })
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.equal((await profile(userId)).active, false)
    assert.equal(await canSignIn(`fn-test-${suffix}@users.invalid`, password), false)
    // The session they already hold is refused by the database straight away.
    const { data: still } = await newUser.rpc('can', { p_permission: 'daily.enter', p_place_id: place })
    assert.equal(still, false)
    const { data: pushed } = await newUser.rpc('sync_push', {
      p_mutations: [{ mutation_id: crypto.randomUUID(), table: 'profile', op: 'upsert', row: { id: userId, full_name: 'Still me' } }],
    })
    assert.equal((pushed as { status: string }[])[0].status, 'rejected')
    assert.equal((await profile(userId)).full_name, 'Test Field User')
  })

  it('reactivate lets them in again; reset_password changes the password', async () => {
    assert.equal((await call('admin', { action: 'reactivate', user_id: userId })).status, 200)
    assert.equal(await canSignIn(`fn-test-${suffix}@users.invalid`, password), true)
    assert.equal((await call('manager', { action: 'reset_password', user_id: userId })).status, 403)
    const r = await call('admin', { action: 'reset_password', user_id: userId })
    assert.equal(r.status, 200)
    const fresh = String(r.body.temporary_password)
    assert.notEqual(fresh, password)
    assert.equal(await canSignIn(`fn-test-${suffix}@users.invalid`, password), false)
    assert.equal(await canSignIn(`fn-test-${suffix}@users.invalid`, fresh), true)
  })

  it('an admin cannot deactivate themself; an unknown user is not found', async () => {
    const me = (await dbs.admin.auth.getUser()).data.user!.id
    assert.equal((await call('admin', { action: 'deactivate', user_id: me })).body.error, 'cannot_deactivate_self')
    assert.equal((await call('admin', { action: 'deactivate', user_id: crypto.randomUUID() })).status, 404)
  })
})

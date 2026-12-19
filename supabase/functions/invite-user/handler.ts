// invite-user: create a user and manage one. Database clients are passed in so
// the decision runs the same in the Edge Function and in tests.
//
//   userDb   acts as the caller (their JWT). It answers who they are and what
//            they may do (can('admin.users', place)), and makes the profile and
//            assignment writes through sync_push, so row-level security and the
//            audit log see the caller.
//   adminDb  service role: only for the auth user (create, ban, password),
//            which no signed-in user can touch, and to read a target's places.
//
// body: { action, ... }
//   invite          { login, full_name, role_key, place_id, phone?, locale? }
//                   login is an email, or a login name (then <name>@users.invalid)
//                   -> { user_id, login, temporary_password }
//   deactivate      { user_id }  blocks sign-in and, at once, every read and write
//   reactivate      { user_id }
//   reset_password  { user_id }  -> { temporary_password }
import type { SupabaseClient } from '@supabase/supabase-js'

export interface Deps {
  userDb: SupabaseClient
  adminDb: SupabaseClient
}
export interface Result {
  status: number
  body: Record<string, unknown>
}

const fail = (status: number, error: string, extra: Record<string, unknown> = {}): Result => ({ status, body: { error, ...extra } })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Matches toAuthEmail in the app: a login without @ is a name at the reserved domain. */
export const toAuthEmail = (login: string) => (login.includes('@') ? login : `${login}@users.invalid`).toLowerCase()
/** A password the admin hands over once. */
export function temporaryPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, 'a').replace(/\//g, 'b').replace(/=/g, '')
}

async function pushOk(d: Deps, mutations: object[]): Promise<Result | null> {
  const { data, error } = await d.userDb.rpc('sync_push', { p_mutations: mutations })
  const outcomes = (data ?? []) as { status?: string; reason?: string; detail?: string }[]
  const bad = outcomes.find((o) => o.status === 'rejected')
  if (error || !data || bad || outcomes.length !== mutations.length) {
    return fail(bad?.reason === 'not_permitted' ? 403 : 500, bad?.reason === 'not_permitted' ? 'not_permitted' : 'write_failed', { reason: bad?.reason, detail: bad?.detail ?? error?.message })
  }
  return null
}
const mutation = (table: string, row: Record<string, unknown>, op = 'upsert', base_version?: number) => ({
  mutation_id: crypto.randomUUID(), table, op, row, ...(base_version === undefined ? {} : { base_version }),
})

/** Whether the caller holds admin.users at a place (null = anywhere). */
async function mayAdminister(d: Deps, placeId: string | null): Promise<boolean | Result> {
  const { data, error } = await d.userDb.rpc('can', { p_permission: 'admin.users', p_place_id: placeId })
  if (error) return fail(500, 'permission_check_failed')
  return data === true
}

async function invite(b: Record<string, unknown>, d: Deps): Promise<Result> {
  const login = typeof b.login === 'string' ? b.login.trim() : ''
  const fullName = typeof b.full_name === 'string' ? b.full_name.trim() : ''
  if (!login || /\s/.test(login) || !fullName) return fail(400, 'bad_request')
  if (typeof b.role_key !== 'string' || typeof b.place_id !== 'string' || !UUID.test(b.place_id)) return fail(400, 'bad_request')
  const allowed = await mayAdminister(d, b.place_id)
  if (typeof allowed !== 'boolean') return allowed
  if (!allowed) return fail(403, 'not_permitted')
  const { data: role } = await d.adminDb.from('role').select('key').eq('key', b.role_key).maybeSingle()
  if (!role) return fail(422, 'unknown_role')
  const { data: place } = await d.adminDb.from('place').select('id').eq('id', b.place_id).is('deleted_at', null).maybeSingle()
  if (!place) return fail(422, 'unknown_place')

  const email = toAuthEmail(login)
  const password = temporaryPassword()
  const { data: created, error: createErr } = await d.adminDb.auth.admin.createUser({ email, password, email_confirm: true })
  if (createErr || !created?.user) {
    const taken = createErr?.code === 'email_exists' || /already (been )?registered|exists/i.test(createErr?.message ?? '')
    return taken ? fail(409, 'email_taken') : fail(500, 'create_failed', { detail: createErr?.message })
  }
  const userId = created.user.id
  const refused = await pushOk(d, [
    mutation('profile', {
      id: userId, full_name: fullName, phone: typeof b.phone === 'string' && b.phone.trim() ? b.phone.trim() : null,
      locale: typeof b.locale === 'string' && b.locale.trim() ? b.locale.trim() : null, active: true,
    }),
    mutation('assignment', { id: crypto.randomUUID(), user_id: userId, role_key: b.role_key, place_id: b.place_id }),
  ])
  if (refused) {
    await d.adminDb.auth.admin.deleteUser(userId) // leave no half-made user behind
    return refused
  }
  return { status: 200, body: { user_id: userId, login: email, temporary_password: password } }
}

/** The target's profile, and whether the caller may administer them. */
async function target(b: Record<string, unknown>, d: Deps): Promise<Result | { id: string; version: number }> {
  if (typeof b.user_id !== 'string' || !UUID.test(b.user_id)) return fail(400, 'bad_request')
  const { data: prof } = await d.adminDb.from('profile').select('id, version').eq('id', b.user_id).is('deleted_at', null).maybeSingle()
  if (!prof) return fail(404, 'not_found')
  const { data: places } = await d.adminDb.from('assignment').select('place_id').eq('user_id', prof.id).is('deleted_at', null)
  // Same reach as the profile_update rule: admin.users at every place the user is assigned at,
  // or, with no assignment yet, admin.users everywhere (null place).
  const checks = places && places.length > 0 ? [...new Set(places.map((p) => p.place_id as string))] : [null]
  let allowed = true
  for (const p of checks) {
    const ok = await mayAdminister(d, p)
    if (typeof ok !== 'boolean') return ok
    if (!ok) { allowed = false; break }
  }
  return allowed ? { id: prof.id, version: prof.version } : fail(403, 'not_permitted')
}

async function setActive(b: Record<string, unknown>, d: Deps, active: boolean): Promise<Result> {
  const { data: me } = await d.userDb.auth.getUser()
  if (active === false && me?.user?.id === b.user_id) return fail(409, 'cannot_deactivate_self')
  const t = await target(b, d)
  if ('status' in t) return t
  // Profile first: the database refuses an inactive user's reads and writes from this moment.
  const refused = await pushOk(d, [mutation('profile', { id: t.id, active }, 'upsert', t.version)])
  if (refused) return refused
  const { error } = await d.adminDb.auth.admin.updateUserById(t.id, { ban_duration: active ? 'none' : '876000h' })
  if (error) return fail(500, 'ban_failed', { detail: error.message })
  return { status: 200, body: { user_id: t.id, active } }
}

async function resetPassword(b: Record<string, unknown>, d: Deps): Promise<Result> {
  const t = await target(b, d)
  if ('status' in t) return t
  const password = temporaryPassword()
  const { error } = await d.adminDb.auth.admin.updateUserById(t.id, { password })
  if (error) return fail(500, 'reset_failed', { detail: error.message })
  return { status: 200, body: { user_id: t.id, temporary_password: password } }
}

export async function handle(body: unknown, d: Deps): Promise<Result> {
  const b = (body ?? {}) as Record<string, unknown>
  const { data: user } = await d.userDb.auth.getUser()
  if (!user?.user) return fail(401, 'not_signed_in')
  switch (b.action) {
    case 'invite': return invite(b, d)
    case 'deactivate': return setActive(b, d, false)
    case 'reactivate': return setActive(b, d, true)
    case 'reset_password': return resetPassword(b, d)
    default: return fail(400, 'bad_request')
  }
}

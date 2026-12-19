// The admin's side of users and assignments (data model section 2). Online
// only: the list is read from the server, assignments are written through
// sync_push, and the things only the server can do (create a sign-in, block
// one, set a password) go through the Edge Function invite-user.
import type { SupabaseClient } from '@supabase/supabase-js'

export interface ProfileRow { id: string; full_name: string | null; phone: string | null; locale: string | null; active: boolean; version: number }
export interface AssignmentRow { id: string; user_id: string; role_key: string; place_id: string; deleted_at: string | null }
export interface UserRow extends ProfileRow { assignments: AssignmentRow[] }
export interface RoleRow { key: string; label: string }

export function groupUsers(profiles: ProfileRow[], assignments: AssignmentRow[]): UserRow[] {
  return [...profiles]
    .sort((a, b) => (a.full_name ?? '').localeCompare(b.full_name ?? ''))
    .map((p) => ({ ...p, assignments: assignments.filter((a) => a.user_id === p.id && !a.deleted_at) }))
}

export async function loadUsers(db: SupabaseClient): Promise<{ users: UserRow[]; roles: RoleRow[] }> {
  const [p, a, r] = await Promise.all([
    db.from('profile').select('id, full_name, phone, locale, active, version').is('deleted_at', null),
    db.from('assignment').select('id, user_id, role_key, place_id, deleted_at').is('deleted_at', null),
    db.from('role').select('key, label').order('label'),
  ])
  const error = p.error ?? a.error ?? r.error
  if (error) throw new Error(error.message)
  return { users: groupUsers((p.data ?? []) as ProfileRow[], (a.data ?? []) as AssignmentRow[]), roles: (r.data ?? []) as RoleRow[] }
}

export const assignmentMutations = {
  add: (userId: string, roleKey: string, placeId: string) => ({
    mutation_id: crypto.randomUUID(), table: 'assignment', op: 'upsert' as const,
    row: { id: crypto.randomUUID(), user_id: userId, role_key: roleKey, place_id: placeId },
  }),
  remove: (assignmentId: string) => ({
    mutation_id: crypto.randomUUID(), table: 'assignment', op: 'delete' as const, row: { id: assignmentId },
  }),
}

/** Sends one mutation to sync_push as the signed-in admin; the error is the server's reason. */
export async function pushOne(db: SupabaseClient, m: ReturnType<typeof assignmentMutations.add> | ReturnType<typeof assignmentMutations.remove>): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data, error } = await db.rpc('sync_push', { p_mutations: [m] })
  const out = (data as { status?: string; reason?: string }[] | null)?.[0]
  if (error || !out) return { ok: false, error: 'network' }
  return out.status === 'rejected' ? { ok: false, error: out.reason ?? 'failed' } : { ok: true }
}

export type AdminAction = 'invite' | 'deactivate' | 'reactivate' | 'reset_password'
export type AdminResult = { ok: true; data: Record<string, unknown> } | { ok: false; error: string }
export interface InvokeError { message: string; context?: unknown }
export type Invoke = (name: string, options: { body: object }) => Promise<{ data: unknown; error: InvokeError | null }>
// The client is loaded on first use, so tests that pass their own invoke need no keys.
const defaultInvoke: Invoke = async (name, options) => {
  const { supabase } = await import('../../core/supabase')
  return supabase.functions.invoke(name, options)
}

async function errorCode(error: InvokeError): Promise<string> {
  const ctx = error.context
  if (ctx && typeof (ctx as Response).json === 'function') {
    try {
      const body = (await (ctx as Response).json()) as { error?: unknown }
      if (typeof body.error === 'string') return body.error
    } catch { /* not JSON */ }
    return 'failed'
  }
  return 'network'
}

/** The function's error code (for example email_taken), or 'network' when it could not be reached. */
export async function userAdmin(action: AdminAction, fields: object, invoke: Invoke = defaultInvoke): Promise<AdminResult> {
  let res: Awaited<ReturnType<Invoke>>
  try {
    res = await invoke('invite-user', { body: { action, ...fields } })
  } catch {
    return { ok: false, error: 'network' }
  }
  if (res.error) return { ok: false, error: await errorCode(res.error) }
  return { ok: true, data: (res.data ?? {}) as Record<string, unknown> }
}

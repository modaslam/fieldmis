import { describe, expect, it, vi } from 'vitest'
import { assignmentMutations, groupUsers, userAdmin, type Invoke } from './users'

describe('grouping users', () => {
  it('puts each live assignment under its user, sorted by name, and ignores deleted ones', () => {
    const users = groupUsers(
      [
        { id: 'u2', full_name: 'Zed', phone: null, locale: null, active: true, version: 1 },
        { id: 'u1', full_name: 'Amy', phone: '1', locale: 'en', active: false, version: 3 },
      ],
      [
        { id: 'a1', user_id: 'u1', role_key: 'head_chef', place_id: 'p1', deleted_at: null },
        { id: 'a2', user_id: 'u1', role_key: 'teacher', place_id: 'p2', deleted_at: '2026-01-01' },
        { id: 'a3', user_id: 'u2', role_key: 'admin', place_id: 'p3', deleted_at: null },
      ],
    )
    expect(users.map((u) => u.id)).toEqual(['u1', 'u2'])
    expect(users[0].assignments.map((a) => a.id)).toEqual(['a1'])
    expect(users[0].active).toBe(false)
  })
})

describe('assignment writes', () => {
  it('adds with a fresh id and removes by a soft delete, both through sync_push mutations', () => {
    const add = assignmentMutations.add('u1', 'head_chef', 'p1')
    expect(add).toMatchObject({ table: 'assignment', op: 'upsert', row: { user_id: 'u1', role_key: 'head_chef', place_id: 'p1' } })
    expect(add.row.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(assignmentMutations.remove('a1')).toMatchObject({ table: 'assignment', op: 'delete', row: { id: 'a1' } })
  })
})

describe('calling invite-user', () => {
  it('sends the action and its fields', async () => {
    const invoke = vi.fn<Invoke>().mockResolvedValue({ data: { user_id: 'u9', temporary_password: 'pw' }, error: null })
    expect(await userAdmin('reset_password', { user_id: 'u9' }, invoke)).toEqual({ ok: true, data: { user_id: 'u9', temporary_password: 'pw' } })
    expect(invoke).toHaveBeenCalledWith('invite-user', { body: { action: 'reset_password', user_id: 'u9' } })
  })
  it('reads the error code, and reports an unreachable server as network', async () => {
    const context = new Response(JSON.stringify({ error: 'email_taken' }), { status: 409 })
    expect(await userAdmin('invite', {}, () => Promise.resolve({ data: null, error: { message: 'x', context } }))).toEqual({ ok: false, error: 'email_taken' })
    expect(await userAdmin('invite', {}, () => Promise.reject(new TypeError('Failed to fetch')))).toEqual({ ok: false, error: 'network' })
  })
})

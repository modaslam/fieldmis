import { useMemo, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAccess } from '../../core/AccessContext'
import { canAt } from '../../core/access'
import { useAuth } from '../../core/auth'
import { supabase } from '../../core/supabase'
import ItemsPanel from './ItemsPanel'
import PlacesPanel from './PlacesPanel'
import { assignmentMutations, loadUsers, pushOne, userAdmin, type AdminAction, type RoleRow, type UserRow } from './users'

const field = 'w-full rounded border border-slate-300 p-2'
const button = 'rounded border border-slate-300 px-3 py-2 text-sm'

/** The admin area: one tab for each part the signed-in user has the permission for. */
export default function AdminPage() {
  const { t } = useTranslation()
  const { access } = useAccess()
  const tabs = [
    { key: 'users', permission: 'admin.users', body: <UsersPanel /> },
    { key: 'places', permission: 'admin.places', body: <PlacesPanel /> },
    { key: 'items', permission: 'admin.items', body: <ItemsPanel /> },
  ].filter((x) => canAt(access, x.permission))
  const [chosen, setChosen] = useState('')
  const current = tabs.find((x) => x.key === chosen) ?? tabs[0]
  return (
    <section className="py-4">
      <h2 className="text-xl font-semibold">{t('nav.admin')}</h2>
      {tabs.length > 1 && (
        <div role="tablist" className="mt-3 flex gap-2">
          {tabs.map((x) => (
            <button key={x.key} role="tab" aria-selected={x === current} className={`${button} ${x === current ? 'bg-slate-100 font-semibold' : ''}`} onClick={() => setChosen(x.key)}>
              {t(`admin.tab.${x.key}`)}
            </button>
          ))}
        </div>
      )}
      <div className="mt-3" role="tabpanel">{current?.body}</div>
    </section>
  )
}

/** Users and their role-at-place assignments (online only; needs admin.users). */
function UsersPanel() {
  const { t } = useTranslation()
  const { access, types } = useAccess()
  const { session } = useAuth()
  const me = session?.user.id
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  // A password is shown once, right after it is made; it is not kept anywhere.
  const [password, setPassword] = useState<{ login: string; value: string } | null>(null)
  const [creating, setCreating] = useState(false)

  const places = useMemo(
    () => access.places.filter((p) => canAt(access, 'admin.users', p.id)),
    [access],
  )
  const typeLabel = (key: string) => types.find((x) => x.key === key)?.label ?? ''
  const placeName = (id: string) => access.places.find((p) => p.id === id)?.name ?? ''
  const placeText = (id: string) => {
    const p = access.places.find((x) => x.id === id)
    return p ? `${typeLabel(p.type_key)} · ${p.name}` : ''
  }
  const roleLabel = (key: string) => roles.find((r) => r.key === key)?.label ?? key

  const query = useQuery({ queryKey: ['admin', 'users'], queryFn: () => loadUsers(supabase), staleTime: 0 })
  const reload = async () => { await query.refetch() }
  const users = query.data?.users
  const roles = query.data?.roles ?? []

  const errorText = (code: string) => (t(`admin.error.${code}`, { defaultValue: '' }) || t('admin.error.failed'))
  const done = async (r: { ok: true } | { ok: false; error: string }, okText: string) => {
    setMessage(r.ok ? { kind: 'ok', text: okText } : { kind: 'error', text: errorText(r.error) })
    if (r.ok) await reload()
  }
  const act = async (action: AdminAction, user: UserRow) => {
    setPassword(null)
    const r = await userAdmin(action, { user_id: user.id })
    if (r.ok && action === 'reset_password') {
      setPassword({ login: user.full_name ?? '', value: String(r.data.temporary_password) })
    }
    await done(r, t(`admin.done.${action}`))
  }

  if (query.isError) return <p role="alert" className="py-4">{t('admin.loadFailed')}</p>
  if (!users) return <p className="py-4">{t('layout.loading')}</p>

  return (
    <section>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg font-semibold">{t('admin.users')}</h3>
        <button className={button} onClick={() => { setCreating(true); setMessage(null); setPassword(null) }}>{t('admin.newUser')}</button>
      </div>
      {message && <p role={message.kind === 'error' ? 'alert' : 'status'} className={`mt-3 text-sm ${message.kind === 'error' ? 'text-red-700' : 'text-green-700'}`}>{message.text}</p>}
      {password && (
        <p role="status" className="mt-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm">
          {t('admin.passwordShown', { name: password.login })} <strong data-testid="temp-password">{password.value}</strong>
        </p>
      )}
      {creating && (
        <CreateForm roles={roles} places={places} placeText={(id) => placeText(id)}
          onCancel={() => setCreating(false)}
          onCreated={async (login, pw) => {
            setCreating(false)
            setMessage({ kind: 'ok', text: t('admin.done.invite') })
            setPassword({ login, value: pw })
            await reload()
          }} />
      )}
      <ul className="mt-4 divide-y divide-slate-200" aria-label={t('admin.users')}>
        {users.map((u) => (
          <li key={u.id} className="py-3" data-testid={`user-${u.id}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{u.full_name ?? ''}</span>
              {!u.active && <span className="rounded bg-slate-200 px-2 py-0.5 text-xs">{t('admin.inactive')}</span>}
              <span className="flex-1" />
              {u.active
                ? <button className={button} disabled={u.id === me} onClick={() => void act('deactivate', u)}>{t('admin.deactivate')}</button>
                : <button className={button} onClick={() => void act('reactivate', u)}>{t('admin.reactivate')}</button>}
              <button className={button} onClick={() => void act('reset_password', u)}>{t('admin.resetPassword')}</button>
            </div>
            <ul className="mt-2 space-y-1 text-sm">
              {u.assignments.map((a) => (
                <li key={a.id} className="flex items-center gap-2">
                  <span>{roleLabel(a.role_key)} · {placeText(a.place_id) || placeName(a.place_id)}</span>
                  <button className="text-xs underline" aria-label={t('admin.removeAssignment', { role: roleLabel(a.role_key), place: placeName(a.place_id) })}
                    onClick={async () => done(await pushOne(supabase, assignmentMutations.remove(a.id)), t('admin.done.removed'))}>
                    {t('admin.remove')}
                  </button>
                </li>
              ))}
              {u.assignments.length === 0 && <li className="text-slate-500">{t('admin.noAssignments')}</li>}
            </ul>
            <AddAssignment user={u} roles={roles} places={places} placeText={placeText}
              onAdd={async (role, place) => done(await pushOne(supabase, assignmentMutations.add(u.id, role, place)), t('admin.done.added'))} />
          </li>
        ))}
      </ul>
    </section>
  )
}

interface PickProps { roles: RoleRow[]; places: { id: string }[]; placeText: (id: string) => string }

function AddAssignment({ user, roles, places, placeText, onAdd }: PickProps & { user: UserRow; onAdd: (role: string, place: string) => Promise<void> }) {
  const { t } = useTranslation()
  const [role, setRole] = useState('')
  const [place, setPlace] = useState('')
  return (
    <form className="mt-2 flex flex-wrap items-center gap-2" aria-label={t('admin.addAssignmentFor', { name: user.full_name ?? '' })}
      onSubmit={(e) => { e.preventDefault(); if (role && place) void onAdd(role, place).then(() => { setRole(''); setPlace('') }) }}>
      <select className="rounded border border-slate-300 p-1 text-sm" aria-label={t('admin.role')} value={role} onChange={(e) => setRole(e.target.value)}>
        <option value="">{t('admin.role')}</option>
        {roles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
      </select>
      <select className="rounded border border-slate-300 p-1 text-sm" aria-label={t('admin.place')} value={place} onChange={(e) => setPlace(e.target.value)}>
        <option value="">{t('admin.place')}</option>
        {places.map((p) => <option key={p.id} value={p.id}>{placeText(p.id)}</option>)}
      </select>
      <button className={button} disabled={!role || !place}>{t('admin.addAssignment')}</button>
    </form>
  )
}

function CreateForm({ roles, places, placeText, onCancel, onCreated }: PickProps & { onCancel: () => void; onCreated: (login: string, password: string) => Promise<void> }) {
  const { t } = useTranslation()
  const [v, setV] = useState({ login: '', full_name: '', phone: '', role_key: '', place_id: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((cur) => ({ ...cur, [k]: e.target.value }))
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    const r = await userAdmin('invite', { ...v, phone: v.phone || undefined })
    setBusy(false)
    if (!r.ok) return setError(t(`admin.error.${r.error}`, { defaultValue: '' }) || t('admin.error.failed'))
    await onCreated(String(r.data.login), String(r.data.temporary_password))
  }
  return (
    <form className="mt-4 space-y-3 rounded border border-slate-200 p-3" aria-label={t('admin.newUser')} onSubmit={submit}>
      <label className="block text-sm">{t('admin.login')}
        <input className={field} value={v.login} onChange={set('login')} required autoComplete="off" />
      </label>
      <label className="block text-sm">{t('admin.fullName')}
        <input className={field} value={v.full_name} onChange={set('full_name')} required />
      </label>
      <label className="block text-sm">{t('admin.phone')}
        <input className={field} value={v.phone} onChange={set('phone')} />
      </label>
      <label className="block text-sm">{t('admin.role')}
        <select className={field} value={v.role_key} onChange={set('role_key')} required>
          <option value="" />
          {roles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
        </select>
      </label>
      <label className="block text-sm">{t('admin.place')}
        <select className={field} value={v.place_id} onChange={set('place_id')} required>
          <option value="" />
          {places.map((p) => <option key={p.id} value={p.id}>{placeText(p.id)}</option>)}
        </select>
      </label>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button className={button} disabled={busy}>{t('admin.create')}</button>
        <button type="button" className={button} onClick={onCancel}>{t('admin.cancel')}</button>
      </div>
    </form>
  )
}

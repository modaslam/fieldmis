import { useMemo, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAccess } from '../../core/AccessContext'
import { canAt } from '../../core/access'
import { useAuth } from '../../core/auth'
import { supabase } from '../../core/supabase'
import Button from '../../ui/Button'
import EmptyState from '../../ui/EmptyState'
import Notice from '../../ui/Notice'
import PageHeader from '../../ui/PageHeader'
import Row from '../../ui/Row'
import Section from '../../ui/Section'
import Select from '../../ui/Select'
import SplitView from '../../ui/SplitView'
import Tabs from '../../ui/Tabs'
import TextField from '../../ui/TextField'
import Feedback, { type Message } from './Feedback'
import ItemsPanel from './ItemsPanel'
import PlacesPanel from './PlacesPanel'
import { assignmentMutations, loadUsers, pushOne, userAdmin, type AdminAction, type RoleRow, type UserRow } from './users'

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
    <section>
      <PageHeader title={t('nav.admin')} />
      {tabs.length > 1 ? (
        <Tabs label={t('nav.admin')} value={current?.key ?? ''} onChange={setChosen}
          tabs={tabs.map((x) => ({ id: x.key, label: t(`admin.tab.${x.key}`) }))}>
          <div className="pt-4">{current?.body}</div>
        </Tabs>
      ) : <div className="pt-1">{current?.body}</div>}
    </section>
  )
}

/** Users and their role-at-place assignments (online only; needs admin.users). */
function UsersPanel() {
  const { t } = useTranslation()
  const { access, types } = useAccess()
  const { session } = useAuth()
  const me = session?.user.id
  const [message, setMessage] = useState<Message>(null)
  // A password is shown once, right after it is made; it is not kept anywhere.
  const [password, setPassword] = useState<{ login: string; value: string } | null>(null)
  const [creating, setCreating] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)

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

  if (query.isError) return <Notice tone="red" role="alert">{t('admin.loadFailed')}</Notice>
  if (!users) return <p className="py-4 text-ink-2">{t('layout.loading')}</p>

  const user = users.find((u) => u.id === selected) ?? null
  const showDetail = creating || user !== null
  const back = () => { setSelected(null); setCreating(false) }

  const list = (
    <div>
      <div className="flex justify-end pb-2">
        <Button size="small" onClick={() => { setCreating(true); setSelected(null); setMessage(null); setPassword(null) }}>{t('admin.newUser')}</Button>
      </div>
      <div role="list" aria-label={t('admin.users')} className="border-t border-ink">
        {users.map((u) => (
          <div role="listitem" key={u.id}>
            <Row data-testid={`user-${u.id}`} onClick={() => { setSelected(u.id); setCreating(false); setMessage(null) }} selected={u.id === selected && !creating}
              name={u.full_name ?? ''}
              sub={u.assignments.length === 0 ? t('admin.noAssignments') : u.assignments.map((a) => `${roleLabel(a.role_key)} · ${placeName(a.place_id)}`).join(', ')}
              trailing={u.active ? undefined : <span className="text-14 text-ink-2">{t('admin.inactive')}</span>} />
          </div>
        ))}
      </div>
    </div>
  )

  return (
    <>
    <Feedback message={message} />
    {password && (
      <div className="pb-3">
        <Notice tone="amber">{t('admin.passwordShown', { name: password.login })} <strong data-testid="temp-password">{password.value}</strong></Notice>
      </div>
    )}
    <SplitView list={list} selected={showDetail} backLabel={t('admin.back')} onBack={back}
      title={creating ? t('admin.newUser') : user?.full_name ?? ''}
      subtitle={creating ? undefined : user && !user.active ? t('admin.inactive') : undefined}
      actions={user && !creating ? (
        <>
          {user.active
            ? <Button size="small" disabled={user.id === me} onClick={() => void act('deactivate', user)}>{t('admin.deactivate')}</Button>
            : <Button size="small" onClick={() => void act('reactivate', user)}>{t('admin.reactivate')}</Button>}
          <Button size="small" onClick={() => void act('reset_password', user)}>{t('admin.resetPassword')}</Button>
        </>
      ) : undefined}
      empty={<EmptyState>{t('admin.pickUser')}</EmptyState>}>
      {creating ? (
        <CreateForm roles={roles} places={places} placeText={placeText}
          onCancel={() => setCreating(false)}
          onCreated={async (login, pw) => {
            setCreating(false)
            setMessage({ kind: 'ok', text: t('admin.done.invite') })
            setPassword({ login, value: pw })
            await reload()
          }} />
      ) : user && (
        <Section title={t('admin.assignments')} level={3}>
          <div role="list" aria-label={t('admin.assignments')}>
            {user.assignments.map((a) => (
              <div role="listitem" key={a.id}>
                <Row name={roleLabel(a.role_key)} sub={placeText(a.place_id) || placeName(a.place_id)}
                  trailing={
                    <Button variant="quiet" size="small" aria-label={t('admin.removeAssignment', { role: roleLabel(a.role_key), place: placeName(a.place_id) })}
                      onClick={async () => done(await pushOne(supabase, assignmentMutations.remove(a.id)), t('admin.done.removed'))}>
                      {t('admin.remove')}
                    </Button>
                  } />
              </div>
            ))}
            {user.assignments.length === 0 && <p className="py-3 text-15 text-ink-2">{t('admin.noAssignments')}</p>}
          </div>
          <AddAssignment user={user} roles={roles} places={places} placeText={placeText}
            onAdd={async (role, place) => done(await pushOne(supabase, assignmentMutations.add(user.id, role, place)), t('admin.done.added'))} />
        </Section>
      )}
    </SplitView>
    </>
  )
}

interface PickProps { roles: RoleRow[]; places: { id: string }[]; placeText: (id: string) => string }

function AddAssignment({ user, roles, places, placeText, onAdd }: PickProps & { user: UserRow; onAdd: (role: string, place: string) => Promise<void> }) {
  const { t } = useTranslation()
  const [role, setRole] = useState('')
  const [place, setPlace] = useState('')
  return (
    <form className="space-y-3 pt-4" aria-label={t('admin.addAssignmentFor', { name: user.full_name ?? '' })}
      onSubmit={(e) => { e.preventDefault(); if (role && place) void onAdd(role, place).then(() => { setRole(''); setPlace('') }) }}>
      <Select label={t('admin.role')} value={role} onChange={(e) => setRole(e.target.value)}>
        <option value="" />
        {roles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
      </Select>
      <Select label={t('admin.place')} value={place} onChange={(e) => setPlace(e.target.value)}>
        <option value="" />
        {places.map((p) => <option key={p.id} value={p.id}>{placeText(p.id)}</option>)}
      </Select>
      <Button type="submit" disabled={!role || !place}>{t('admin.addAssignment')}</Button>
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
    <form className="space-y-4 pt-3" aria-label={t('admin.newUser')} onSubmit={submit}>
      <TextField label={t('admin.login')} value={v.login} onChange={set('login')} required autoComplete="off" />
      <TextField label={t('admin.fullName')} value={v.full_name} onChange={set('full_name')} required />
      <TextField label={t('admin.phone')} value={v.phone} onChange={set('phone')} />
      <Select label={t('admin.role')} value={v.role_key} onChange={set('role_key')} required>
        <option value="" />
        {roles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
      </Select>
      <Select label={t('admin.place')} value={v.place_id} onChange={set('place_id')} required>
        <option value="" />
        {places.map((p) => <option key={p.id} value={p.id}>{placeText(p.id)}</option>)}
      </Select>
      {error && <Notice tone="red" role="alert">{error}</Notice>}
      <div className="flex flex-wrap gap-3 pt-2">
        <Button type="submit" variant="primary" disabled={busy}>{t('admin.create')}</Button>
        <Button onClick={onCancel}>{t('admin.cancel')}</Button>
      </div>
    </form>
  )
}

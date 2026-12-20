import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAccess } from '../../core/AccessContext'
import { canAt } from '../../core/access'
import { useAuth } from '../../core/auth'
import { useLive } from '../../core/useLive'
import type { LocalStore } from '../../sync/db'
import { localStoreFor } from '../../sync/localStore'
import ApprovalsPanel from './ApprovalsPanel'
import InvoicesPanel from './InvoicesPanel'
import RequestDetail from './RequestDetail'
import RequisitionForm from './RequisitionForm'
import type { RequisitionRow } from './requisitions'

type Tab = 'mine' | 'approvals' | 'invoices'
interface TypeRow { key: string; holds_stock?: boolean }
interface CategoryRow { id: string; label: string; sort?: number; deleted_at?: string | null }

export default function ProcurementPage() {
  const { t } = useTranslation()
  const { session } = useAuth()
  const db = session ? localStoreFor(session.user.id) : null
  if (!db || !session) return <p className="py-4">{t('layout.nothing')}</p>
  return <Requisitions db={db} userId={session.user.id} />
}

function Requisitions({ db, userId }: { db: LocalStore; userId: string }) {
  const { t } = useTranslation()
  const { access, place: picked } = useAccess()
  // null: the list. 'new': a blank form. An id: that draft.
  const [open, setOpen] = useState<string | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('mine')
  const canApprove = access.grants.some((g) => g.permission === 'req.approve')
  const canInvoice = access.grants.some((g) => g.permission === 'invoice.manage')

  const localTypes = useLive(() => db.table('place_type').toArray() as Promise<TypeRow[]>, [db])
  const holderTypes = useMemo(() => new Set((localTypes ?? []).filter((x) => x.holds_stock).map((x) => x.key)), [localTypes])
  const holders = useMemo(
    () => access.places.filter((p) => holderTypes.has(p.type_key) && canAt(access, 'req.create', p.id)),
    [access, holderTypes],
  )
  const place = holders.find((h) => h.id === chosen) ?? holders.find((h) => h.id === picked?.id) ?? holders[0] ?? null

  const requests = useLive(
    place ? () => db.table('requisition').where('place_id').equals(place.id).toArray() as Promise<RequisitionRow[]> : null,
    [db, place?.id],
  )
  const categories = useLive(() => db.table('item_category').toArray() as Promise<CategoryRow[]>, [db])

  if (localTypes === undefined) return <p className="py-4">{t('layout.loading')}</p>
  if (!place && !canApprove && !canInvoice) return <p className="py-4">{t('procurement.noPlace')}</p>
  if (!place) {
    return (
      <section className="mx-auto max-w-2xl p-3">
        <h1 className="text-xl font-semibold">{t('nav.procurement')}</h1>
        {canApprove ? <ApprovalsPanel db={db} /> : <InvoicesPanel db={db} />}
      </section>
    )
  }

  const catLabel = (id: string) => categories?.find((c) => c.id === id)?.label ?? ''
  const mine = (requests ?? [])
    .filter((r) => !r.deleted_at && (!r.requested_by || r.requested_by === userId))
    .sort((a, b) => b.period_start.localeCompare(a.period_start) || (b.created_at ?? '~').localeCompare(a.created_at ?? '~'))

  const openRequest = open && open !== 'new' ? (requests ?? []).find((r) => r.id === open) ?? null : null
  if (openRequest && openRequest.status !== 'draft') {
    return (
      <section className="mx-auto max-w-2xl p-3">
        <RequestDetail key={openRequest.id} db={db} request={openRequest} category={catLabel(openRequest.category_id)}
          onBack={() => setOpen(null)} onReopened={() => undefined} />
      </section>
    )
  }
  if (open !== null) {
    return (
      <section className="mx-auto max-w-2xl p-3">
        <RequisitionForm key={open} db={db} placeId={place.id} editId={open === 'new' ? null : open} onDone={() => setOpen(null)} />
      </section>
    )
  }

  return (
    <section className="mx-auto max-w-2xl p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{t('nav.procurement')}</h1>
        {holders.length > 1 && (
          <select aria-label={t('procurement.place')} className="rounded border border-slate-300 p-2" value={place.id}
            onChange={(e) => setChosen(e.target.value)}>
            {holders.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
        )}
      </div>
      {canApprove || canInvoice ? (
        <div role="tablist" className="mt-3 flex gap-2">
          {(['mine', ...(canApprove ? ['approvals'] : []), ...(canInvoice ? ['invoices'] : [])] as Tab[]).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
              className={`min-h-12 flex-1 rounded border px-3 ${tab === k ? 'border-slate-900 font-semibold' : 'border-slate-300'}`}>
              {t(k === 'mine' ? 'procurement.mine' : k === 'approvals' ? 'procurement.approvals.title' : 'invoices.tab')}
            </button>
          ))}
        </div>
      ) : null}
      {tab === 'approvals' && canApprove ? <ApprovalsPanel db={db} /> : tab === 'invoices' && canInvoice ? <InvoicesPanel db={db} preferred={place.id} /> : <>
      <button type="button" className="mt-3 min-h-12 w-full rounded bg-slate-900 px-3 font-medium text-white"
        onClick={() => setOpen('new')}>{t('procurement.new')}</button>
      <h2 className="mt-4 font-semibold">{t('procurement.mine')}</h2>
      {mine.length === 0 ? <p className="mt-2 text-slate-600">{t('procurement.none')}</p> : (
        <ul className="mt-2 divide-y divide-slate-200 rounded border border-slate-200" aria-label={t('procurement.mine')}>
          {mine.map((r) => (
            <li key={r.id}>
              <button type="button" data-testid={`request-${r.id}`} data-status={r.status}
                className="flex min-h-12 w-full items-center justify-between gap-2 px-3 py-2 text-left"
                onClick={() => setOpen(r.id)}>
                <span>
                  <span className="block font-medium">{catLabel(r.category_id)}</span>
                  <span className="block text-sm text-slate-600">{r.period_start} – {r.period_end}</span>
                  {r.status === 'rejected' && r.decision_note
                    ? <span className="block text-sm text-red-700">{r.decision_note}</span> : null}
                </span>
                <span className="text-sm font-semibold">{t(`procurement.status.${r.status}`)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      </>}
    </section>
  )
}

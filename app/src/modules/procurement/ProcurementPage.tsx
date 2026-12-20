import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatRange } from '../../core/dates'
import { useAccess } from '../../core/AccessContext'
import { canAt } from '../../core/access'
import { useAuth } from '../../core/auth'
import { useLive } from '../../core/useLive'
import type { LocalStore } from '../../sync/db'
import { localStoreFor } from '../../sync/localStore'
import Button from '../../ui/Button'
import EmptyState from '../../ui/EmptyState'
import PageHeader from '../../ui/PageHeader'
import Row from '../../ui/Row'
import Select from '../../ui/Select'
import Tabs from '../../ui/Tabs'
import ApprovalsPanel from './ApprovalsPanel'
import InvoicesPanel from './InvoicesPanel'
import RequestDetail from './RequestDetail'
import RequestStatus from './RequestStatus'
import RequisitionForm from './RequisitionForm'
import type { RequisitionRow } from './requisitions'

type Tab = 'mine' | 'approvals' | 'invoices'
interface TypeRow { key: string; holds_stock?: boolean }
interface CategoryRow { id: string; label: string; sort?: number; deleted_at?: string | null }

export default function ProcurementPage() {
  const { t } = useTranslation()
  const { session } = useAuth()
  const db = session ? localStoreFor(session.user.id) : null
  if (!db || !session) return <p className="py-4 text-ink-2">{t('layout.nothing')}</p>
  return <Requisitions db={db} userId={session.user.id} />
}

function Requisitions({ db, userId }: { db: LocalStore; userId: string }) {
  const { t, i18n } = useTranslation()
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

  if (localTypes === undefined) return <p className="py-4 text-ink-2">{t('layout.loading')}</p>
  if (!place && !canApprove && !canInvoice) return <p className="py-4 text-ink-2">{t('procurement.noPlace')}</p>
  if (!place) {
    return (
      <section>
        <PageHeader title={t('nav.procurement')} />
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
      <RequestDetail key={openRequest.id} db={db} request={openRequest} category={catLabel(openRequest.category_id)}
        onBack={() => setOpen(null)} onReopened={() => undefined} />
    )
  }
  if (open !== null) {
    return <RequisitionForm key={open} db={db} placeId={place.id} editId={open === 'new' ? null : open} onDone={() => setOpen(null)} />
  }

  const tabs = [
    { id: 'mine', label: t('procurement.mine') },
    ...(canApprove ? [{ id: 'approvals', label: t('procurement.approvals.title') }] : []),
    ...(canInvoice ? [{ id: 'invoices', label: t('invoices.tab') }] : []),
  ]
  const list = (
    <div>
      <div className="pt-4"><Button variant="primary" className="w-full sm:w-auto" onClick={() => setOpen('new')}>{t('procurement.new')}</Button></div>
      {mine.length === 0 ? <EmptyState>{t('procurement.none')}</EmptyState> : (
        <div className="mt-2" role="list" aria-label={t('procurement.mine')}>
          {mine.map((r) => (
            <div role="listitem" key={r.id}>
              <Row data-testid={`request-${r.id}`} data-status={r.status} onClick={() => setOpen(r.id)}
                name={catLabel(r.category_id)}
                sub={r.status === 'rejected' && r.decision_note ? r.decision_note : formatRange(r.period_start, r.period_end, i18n.language)}
                subTone={r.status === 'rejected' && r.decision_note ? 'red' : 'faint'}
                trailing={<RequestStatus status={r.status} />} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
  const picker = holders.length > 1 ? (
    <Select dense hideLabel label={t('procurement.place')} value={place.id} onChange={(e) => setChosen(e.target.value)}>
      {holders.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
    </Select>
  ) : undefined

  return (
    <section>
      <PageHeader title={t('nav.procurement')} actions={picker} />
      {tabs.length > 1 ? (
        <Tabs tabs={tabs} value={tab} onChange={(id) => setTab(id as Tab)} label={t('nav.procurement')}>
          {tab === 'approvals' && canApprove ? <ApprovalsPanel db={db} />
            : tab === 'invoices' && canInvoice ? <InvoicesPanel db={db} preferred={place.id} /> : list}
        </Tabs>
      ) : list}
    </section>
  )
}

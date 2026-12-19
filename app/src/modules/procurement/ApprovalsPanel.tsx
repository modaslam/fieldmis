import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAccess } from '../../core/AccessContext'
import { canAt } from '../../core/access'
import { useLive } from '../../core/useLive'
import type { LocalStore } from '../../sync/db'
import {
  approvalLines, approvalProblem, approveRequisition, rejectRequisition, submittedQueue, vendorsFor,
  type ItemInfo, type VendorLinkRow, type VendorOption,
} from './approvals'
import type { RequisitionLineRow, RequisitionRow } from './requisitions'

interface CategoryRow { id: string; label: string }

/** The approver's queue of submitted requests, and one request opened for a decision. */
export default function ApprovalsPanel({ db }: { db: LocalStore }) {
  const { t } = useTranslation()
  const { access } = useAccess()
  const [openId, setOpenId] = useState<string | null>(null)

  const all = useLive(() => db.table('requisition').toArray() as Promise<RequisitionRow[]>, [db])
  const categories = useLive(() => db.table('item_category').toArray() as Promise<CategoryRow[]>, [db])
  const queue = useMemo(
    () => submittedQueue(all ?? []).filter((r) => canAt(access, 'req.approve', r.place_id)),
    [all, access],
  )
  const catLabel = (id: string) => categories?.find((c) => c.id === id)?.label ?? ''
  const placeName = (id: string) => access.places.find((p) => p.id === id)?.name ?? ''

  const open = queue.find((r) => r.id === openId) ?? null
  if (open) {
    return <Decision key={open.id} db={db} request={open} category={catLabel(open.category_id)}
      place={placeName(open.place_id)} onDone={() => setOpenId(null)} />
  }
  if (all === undefined) return <p className="mt-3">{t('layout.loading')}</p>
  return (
    <div>
      <h2 className="mt-4 font-semibold">{t('procurement.approvals.queue')}</h2>
      {queue.length === 0 ? <p className="mt-2 text-slate-600">{t('procurement.approvals.none')}</p> : (
        <ul className="mt-2 divide-y divide-slate-200 rounded border border-slate-200" aria-label={t('procurement.approvals.queue')}>
          {queue.map((r) => (
            <li key={r.id}>
              <button type="button" data-testid={`approval-${r.id}`} onClick={() => setOpenId(r.id)}
                className="flex min-h-12 w-full items-center justify-between gap-2 px-3 py-2 text-left">
                <span>
                  <span className="block font-medium">{catLabel(r.category_id)}</span>
                  <span className="block text-sm text-slate-600">{placeName(r.place_id)} · {r.period_start} – {r.period_end}</span>
                </span>
                <span className="text-sm font-semibold">{t('procurement.status.submitted')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Decision({ db, request, category, place, onDone }: {
  db: LocalStore; request: RequisitionRow; category: string; place: string; onDone: () => void
}) {
  const { t } = useTranslation()
  const lineRows = useLive(
    () => db.table('requisition_line').where('requisition_id').equals(request.id).toArray() as Promise<RequisitionLineRow[]>,
    [db, request.id],
  )
  const itemRows = useLive(() => db.table('item').toArray() as Promise<ItemInfo[]>, [db])
  const vendorRows = useLive(() => db.table('vendor').toArray() as Promise<VendorOption[]>, [db])
  const linkRows = useLive(() => db.table('vendor_category').toArray() as Promise<VendorLinkRow[]>, [db])

  const lines = useMemo(() => approvalLines(lineRows ?? [], itemRows ?? []), [lineRows, itemRows])
  const vendors = useMemo(
    () => vendorsFor(vendorRows ?? [], linkRows ?? [], request.category_id),
    [vendorRows, linkRows, request.category_id],
  )
  // Typed approved quantities by line id; a line not typed in starts at its default.
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [vendorId, setVendorId] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  if (lineRows === undefined || itemRows === undefined) return <p className="p-4">{t('layout.loading')}</p>
  const quantities: Record<string, string> = {}
  for (const l of lines) quantities[l.id] = typed[l.id] ?? String(l.approved)

  const approve = async () => {
    const problem = approvalProblem(vendorId, quantities)
    if (problem) { setError(t(`procurement.approvals.problem.${problem}`)); return }
    try {
      await approveRequisition(db, { id: request.id, vendorId, lines, quantities, note })
      onDone()
    } catch { setError(t('procurement.failed')) }
  }
  const reject = async () => {
    if (!note.trim()) { setError(t('procurement.approvals.problem.note')); return }
    try {
      await rejectRequisition(db, request.id, note)
      onDone()
    } catch { setError(t('procurement.failed')) }
  }

  return (
    <section aria-label={t('procurement.approvals.decide')} className="mt-3">
      <button type="button" className="min-h-12 px-2 text-slate-700 underline" onClick={onDone}>{t('procurement.back')}</button>
      <h2 className="text-lg font-semibold">{category}</h2>
      <p className="text-sm text-slate-600">{place} · {request.period_start} – {request.period_end}</p>
      {request.note ? <p className="mt-2 text-sm">{request.note}</p> : null}

      <table className="mt-3 w-full text-left text-sm">
        <thead>
          <tr>
            <th className="py-1">{t('procurement.lines')}</th>
            <th className="py-1">{t('procurement.approvals.requested')}</th>
            <th className="py-1">{t('procurement.approvals.approved')}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id} className="border-t border-slate-200">
              <td className="py-1">{l.name}</td>
              <td className="py-1" data-testid={`asked-${l.itemId}`}>{l.requested} {l.uom}</td>
              <td className="py-1">
                <input type="text" inputMode="decimal" className="w-24 rounded border border-slate-300 p-2"
                  aria-label={t('procurement.approvals.qtyApproved', { item: l.name })}
                  value={quantities[l.id]} onChange={(e) => setTyped({ ...typed, [l.id]: e.target.value })} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <label className="mt-3 block">
        <span className="mb-1 block text-sm">{t('procurement.approvals.vendor')}</span>
        <select className="w-full rounded border border-slate-300 p-2" value={vendorId}
          onChange={(e) => setVendorId(e.target.value)}>
          <option value="">{t('procurement.approvals.chooseVendor')}</option>
          {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      </label>
      {vendors.length === 0 ? <p className="mt-1 text-sm text-slate-600">{t('procurement.approvals.noVendors')}</p> : null}

      <label className="mt-3 block">
        <span className="mb-1 block text-sm">{t('procurement.approvals.note')}</span>
        <textarea className="w-full rounded border border-slate-300 p-2" rows={2} value={note}
          onChange={(e) => setNote(e.target.value)} />
      </label>
      {error ? <p role="alert" className="mt-2 text-sm text-red-700">{error}</p> : null}

      <div className="mt-3 flex gap-2">
        <button type="button" className="min-h-12 flex-1 rounded bg-slate-900 px-3 font-medium text-white"
          onClick={approve}>{t('procurement.approvals.approve')}</button>
        <button type="button" className="min-h-12 flex-1 rounded border border-red-700 px-3 font-medium text-red-700"
          onClick={reject}>
          {t('procurement.approvals.reject')}
        </button>
      </div>
    </section>
  )
}

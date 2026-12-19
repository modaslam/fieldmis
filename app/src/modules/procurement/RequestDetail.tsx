import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useLive } from '../../core/useLive'
import type { LocalStore } from '../../sync/db'
import { approvalLines, reopenRequisition, type ItemInfo, type VendorOption } from './approvals'
import type { RequisitionLineRow, RequisitionRow } from './requisitions'

/** A request that is no longer a draft, read-only: the decision, its note and the approved quantities. */
export default function RequestDetail({ db, request, category, onBack, onReopened }: {
  db: LocalStore; request: RequisitionRow; category: string; onBack: () => void; onReopened: () => void
}) {
  const { t } = useTranslation()
  const lineRows = useLive(
    () => db.table('requisition_line').where('requisition_id').equals(request.id).toArray() as Promise<RequisitionLineRow[]>,
    [db, request.id],
  )
  const itemRows = useLive(() => db.table('item').toArray() as Promise<ItemInfo[]>, [db])
  const vendorRows = useLive(() => db.table('vendor').toArray() as Promise<VendorOption[]>, [db])
  const lines = useMemo(() => approvalLines(lineRows ?? [], itemRows ?? []), [lineRows, itemRows])
  const vendor = vendorRows?.find((v) => v.id === request.vendor_id)
  const decided = request.status === 'approved' || request.status === 'sent' || request.status === 'closed'

  return (
    <section aria-label={t('procurement.detail')} className="mt-3">
      <button type="button" className="min-h-12 px-2 text-slate-700 underline" onClick={onBack}>{t('procurement.back')}</button>
      <h1 className="text-xl font-semibold">{category}</h1>
      <p className="text-sm text-slate-600">{request.period_start} – {request.period_end}</p>
      <p className="mt-1 font-semibold" data-testid="detail-status">{t(`procurement.status.${request.status}`)}</p>
      {vendor ? <p className="text-sm">{t('procurement.approvals.vendor')}: {vendor.name}</p> : null}
      {request.decision_note ? (
        <p className="mt-2 rounded border border-slate-300 p-2 text-sm" data-testid="decision-note">{request.decision_note}</p>
      ) : null}
      <table className="mt-3 w-full text-left text-sm">
        <thead>
          <tr>
            <th className="py-1">{t('procurement.lines')}</th>
            <th className="py-1">{t('procurement.approvals.requested')}</th>
            {decided ? <th className="py-1">{t('procurement.approvals.approved')}</th> : null}
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id} className="border-t border-slate-200">
              <td className="py-1">{l.name}</td>
              <td className="py-1">{l.requested} {l.uom}</td>
              {decided ? <td className="py-1" data-testid={`approved-${l.itemId}`}>{l.approved} {l.uom}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
      {request.status === 'rejected' ? (
        <button type="button" className="mt-3 min-h-12 w-full rounded bg-slate-900 px-3 font-medium text-white"
          onClick={async () => { await reopenRequisition(db, request.id); onReopened() }}>
          {t('procurement.reopen')}
        </button>
      ) : null}
    </section>
  )
}

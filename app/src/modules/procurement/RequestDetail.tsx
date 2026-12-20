import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { formatRange } from '../../core/dates'
import { useLive } from '../../core/useLive'
import type { LocalStore } from '../../sync/db'
import { approvalLines, reopenRequisition, type ItemInfo, type VendorOption } from './approvals'
import Button from '../../ui/Button'
import PageHeader from '../../ui/PageHeader'
import Row from '../../ui/Row'
import Section from '../../ui/Section'
import RequestStatus from './RequestStatus'
import type { RequisitionLineRow, RequisitionRow } from './requisitions'

/** A request that is no longer a draft, read-only: the decision, its note and the approved quantities. */
export default function RequestDetail({ db, request, category, onBack, onReopened }: {
  db: LocalStore; request: RequisitionRow; category: string; onBack: () => void; onReopened: () => void
}) {
  const { t, i18n } = useTranslation()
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
    <section aria-label={t('procurement.detail')}>
      <PageHeader title={category} subtitle={formatRange(request.period_start, request.period_end, i18n.language)}
        back={{ label: t('procurement.back'), onClick: onBack }} />
      <div>
        <Row name={t('procurement.statusLabel')} trailing={<RequestStatus status={request.status} testId="detail-status" />} />
        {vendor ? <Row name={t('procurement.approvals.vendor')} trailing={vendor.name} /> : null}
        {request.decision_note ? (
          <Row name={t('procurement.approvals.note')} trailing={<span data-testid="decision-note" className="text-15">{request.decision_note}</span>} />
        ) : null}
      </div>
      <Section title={t('procurement.lines')}>
        <table className="w-full border-collapse text-15 text-ink">
          <thead>
            <tr>
              <th scope="col" className="border-b border-rule pt-2.5 pb-1.5 text-left text-13 font-normal text-ink-3">{t('procurement.lines')}</th>
              <th scope="col" className="border-b border-rule pt-2.5 pb-1.5 text-right text-13 font-normal text-ink-3">{t('procurement.approvals.requested')}</th>
              {decided ? <th scope="col" className="border-b border-rule pt-2.5 pb-1.5 text-right text-13 font-normal text-ink-3">{t('procurement.approvals.approved')}</th> : null}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id} className="border-b border-rule">
                <td className="py-3">{l.name}</td>
                <td className="py-3 text-right">{l.requested} {l.uom}</td>
                {decided ? <td className="py-3 text-right" data-testid={`approved-${l.itemId}`}>{l.approved} {l.uom}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      {request.status === 'rejected' ? (
        <div className="pt-5 pb-6">
          <Button variant="primary" className="w-full sm:w-auto"
            onClick={async () => { await reopenRequisition(db, request.id); onReopened() }}>
            {t('procurement.reopen')}
          </Button>
        </div>
      ) : null}
    </section>
  )
}

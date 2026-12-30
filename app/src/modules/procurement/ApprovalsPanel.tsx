import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatRange } from '../../core/dates'
import { useAccess } from '../../core/AccessContext'
import { canAt } from '../../core/access'
import { useLive } from '../../core/useLive'
import type { LocalStore } from '../../sync/db'
import {
  approvalLines, approvalProblem, approvedQueue, approveRequisition, rejectRequisition, sentQueue, submittedQueue, vendorsFor,
  type ItemInfo, type VendorLinkRow, type VendorOption,
} from './approvals'
import type { RequisitionLineRow, RequisitionRow } from './requisitions'
import { previewRequisitionEmail, sendRequisitionEmail } from './sendRequisition'
import Button from '../../ui/Button'
import Dialog from '../../ui/Dialog'
import EmptyState from '../../ui/EmptyState'
import NumberField from '../../ui/NumberField'
import PageHeader from '../../ui/PageHeader'
import Row from '../../ui/Row'
import Section from '../../ui/Section'
import Select from '../../ui/Select'
import StatusDot from '../../ui/StatusDot'
import TextArea from '../../ui/TextArea'
import RequestDetail from './RequestDetail'
import RequestStatus from './RequestStatus'

interface CategoryRow { id: string; label: string }

/** The approver's requests: to decide, to send, and sent ones to close. One opens at a time. */
export default function ApprovalsPanel({ db }: { db: LocalStore }) {
  const { t, i18n } = useTranslation()
  const { access } = useAccess()
  const [openId, setOpenId] = useState<string | null>(null)

  const all = useLive(() => db.table('requisition').toArray() as Promise<RequisitionRow[]>, [db])
  const categories = useLive(() => db.table('item_category').toArray() as Promise<CategoryRow[]>, [db])
  const queue = useMemo(
    () => submittedQueue(all ?? []).filter((r) => canAt(access, 'req.approve', r.place_id)),
    [all, access],
  )
  const toSend = useMemo(
    () => approvedQueue(all ?? []).filter((r) => canAt(access, 'req.approve', r.place_id)),
    [all, access],
  )
  const toClose = useMemo(
    () => sentQueue(all ?? []).filter((r) => canAt(access, 'req.approve', r.place_id)),
    [all, access],
  )
  const catLabel = (id: string) => categories?.find((c) => c.id === id)?.label ?? ''
  const placeName = (id: string) => access.places.find((p) => p.id === id)?.name ?? ''

  const open = queue.find((r) => r.id === openId) ?? null
  if (open) {
    return <Decision key={open.id} db={db} request={open} category={catLabel(open.category_id)}
      place={placeName(open.place_id)} onDone={() => setOpenId(null)} />
  }
  const sending = toSend.find((r) => r.id === openId) ?? null
  if (sending) {
    return <SendEmail key={sending.id} request={sending} category={catLabel(sending.category_id)}
      place={placeName(sending.place_id)} onDone={() => setOpenId(null)} />
  }
  const closing = toClose.find((r) => r.id === openId) ?? null
  if (closing) {
    return <RequestDetail key={closing.id} db={db} request={closing} category={catLabel(closing.category_id)}
      approver={{ place: placeName(closing.place_id) }} onBack={() => setOpenId(null)} />
  }
  if (all === undefined) return <p className="py-4 text-ink-2">{t('layout.loading')}</p>
  const rows = (list: RequisitionRow[], label: string, prefix: string) => (
    <div role="list" aria-label={label}>
      {list.map((r) => (
        <div role="listitem" key={r.id}>
          <Row data-testid={`${prefix}-${r.id}`} onClick={() => setOpenId(r.id)} name={catLabel(r.category_id)}
            sub={`${placeName(r.place_id)} · ${formatRange(r.period_start, r.period_end, i18n.language)}`}
            trailing={<RequestStatus status={r.status} />} />
        </div>
      ))}
    </div>
  )
  return (
    <div>
      <Section title={t('procurement.approvals.queue')}>
        {queue.length === 0 ? <EmptyState>{t('procurement.approvals.none')}</EmptyState> : rows(queue, t('procurement.approvals.queue'), 'approval')}
      </Section>
      <Section title={t('procurement.send.ready')}>
        {toSend.length === 0 ? <EmptyState>{t('procurement.send.none')}</EmptyState> : rows(toSend, t('procurement.send.ready'), 'to-send')}
      </Section>
      <Section title={t('procurement.close.waiting')}>
        {toClose.length === 0 ? <EmptyState>{t('procurement.close.none')}</EmptyState> : rows(toClose, t('procurement.close.waiting'), 'to-close')}
      </Section>
    </div>
  )
}
/** An approved request: the email as the vendor will get it, and the Send button. Needs a connection. */
function SendEmail({ request, category, place, onDone }: {
  request: RequisitionRow; category: string; place: string; onDone: () => void
}) {
  const { t, i18n } = useTranslation()
  const [preview, setPreview] = useState<{ to: string | null; subject: string; html: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fail = (code: string) => {
    const known = ['network', 'not_approved', 'not_permitted', 'no_vendor', 'no_vendor_email', 'no_lines', 'send_failed']
    setError(t(`procurement.send.problem.${known.includes(code) ? code : 'failed'}`))
  }
  const show = async () => {
    setBusy(true); setError(null)
    const r = await previewRequisitionEmail(request.id)
    setBusy(false)
    if (r.ok) setPreview(r); else fail(r.error)
  }
  const send = async () => {
    setBusy(true); setError(null)
    const r = await sendRequisitionEmail(request.id)
    setBusy(false)
    if (r.ok) setSent(true); else fail(r.error)
  }
  return (
    <section aria-label={t('procurement.send.title')}>
      <PageHeader title={category} subtitle={`${place} · ${formatRange(request.period_start, request.period_end, i18n.language)}`}
        back={{ label: t('procurement.back'), onClick: onDone }} />
      {sent ? <p role="status" className="flex items-center gap-2 text-16 text-ink" data-testid="send-done"><StatusDot tone="accent" />{t('procurement.send.done')}</p> : (
        <>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button variant="primary" disabled={busy} className="flex-1" onClick={send}>{t('procurement.send.send')}</Button>
            <Button disabled={busy} className="flex-1" onClick={show}>{t('procurement.send.preview')}</Button>
          </div>
          {preview ? (
            <div className="mt-4" data-testid="email-preview">
              <p className="text-14 text-ink-2">{t('procurement.send.to')}: {preview.to ?? t('procurement.send.noAddress')}</p>
              <p className="text-15 font-semibold text-ink">{preview.subject}</p>
              <iframe title={t('procurement.send.preview')} sandbox="" srcDoc={preview.html}
                className="mt-2 h-72 w-full rounded-lg border border-rule-2" />
            </div>
          ) : null}
        </>
      )}
      {error ? <p role="alert" className="mt-3 flex items-center gap-2 text-15 text-red"><StatusDot tone="red" />{error}</p> : null}
    </section>
  )
}

function Decision({ db, request, category, place, onDone }: {
  db: LocalStore; request: RequisitionRow; category: string; place: string; onDone: () => void
}) {
  const { t, i18n } = useTranslation()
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
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [reasonError, setReasonError] = useState<string | null>(null)

  if (lineRows === undefined || itemRows === undefined) return <p className="py-4 text-ink-2">{t('layout.loading')}</p>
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
    if (!reason.trim()) { setReasonError(t('procurement.approvals.problem.note')); return }
    try {
      await rejectRequisition(db, request.id, reason)
      onDone()
    } catch { setReasonError(t('procurement.failed')) }
  }
  const th = 'border-b border-rule pt-2.5 pb-1.5 text-13 font-normal text-ink-3'

  return (
    <section aria-label={t('procurement.approvals.decide')}>
      <PageHeader title={category} subtitle={`${place} · ${formatRange(request.period_start, request.period_end, i18n.language)}`}
        back={{ label: t('procurement.back'), onClick: onDone }} />
      {request.note ? <p className="pb-3 text-15 text-ink-2">{request.note}</p> : null}

      <Section title={t('procurement.lines')}>
        <table className="w-full border-collapse text-15 text-ink">
          <thead>
            <tr>
              <th scope="col" className={`${th} text-left`}>{t('procurement.lines')}</th>
              <th scope="col" className={`${th} text-right`}>{t('procurement.approvals.requested')}</th>
              <th scope="col" className={`${th} text-right`}>{t('procurement.approvals.approved')}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id} className="border-b border-rule">
                <td className="py-2">{l.name}</td>
                <td className="py-2 text-right" data-testid={`asked-${l.itemId}`}>{l.requested} {l.uom}</td>
                <td className="py-2">
                  <div className="flex justify-end">
                    <NumberField label={t('procurement.approvals.qtyApproved', { item: l.name })} value={quantities[l.id]}
                      onChange={(v) => setTyped({ ...typed, [l.id]: v })} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <div className="max-w-[560px] space-y-4 pt-5">
        <Select label={t('procurement.approvals.vendor')} value={vendorId} onChange={(e) => setVendorId(e.target.value)}
          hint={vendors.length === 0 ? t('procurement.approvals.noVendors') : undefined}>
          <option value="">{t('procurement.approvals.chooseVendor')}</option>
          {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </Select>
        <TextArea label={t('procurement.approvals.note')} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        {error ? <p role="alert" className="flex items-center gap-2 text-15 text-red"><StatusDot tone="red" />{error}</p> : null}
        <div className="flex flex-col gap-2 pb-6 sm:flex-row">
          <Button variant="primary" className="flex-1" onClick={approve}>{t('procurement.approvals.approve')}</Button>
          <Button variant="danger" className="flex-1" onClick={() => { setReasonError(null); setRejecting(true) }}>{t('procurement.approvals.reject')}</Button>
        </div>
      </div>

      <Dialog open={rejecting} onClose={() => setRejecting(false)} title={t('procurement.approvals.rejectTitle')}
        actions={(
          <>
            <Button onClick={() => setRejecting(false)}>{t('procurement.approvals.cancel')}</Button>
            <Button variant="danger" onClick={() => void reject()}>{t('procurement.approvals.rejectConfirm')}</Button>
          </>
        )}>
        <TextArea label={t('procurement.approvals.rejectNote')} rows={3} value={reason} error={reasonError ?? undefined}
          onChange={(e) => setReason(e.target.value)} />
      </Dialog>
    </section>
  )
}

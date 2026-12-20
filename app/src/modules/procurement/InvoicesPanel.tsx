import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDayShort } from '../../core/dates'
import { useAccess } from '../../core/AccessContext'
import { canAt } from '../../core/access'
import { useLive } from '../../core/useLive'
import type { LocalStore } from '../../sync/db'
import InvoiceDetail from './InvoiceDetail'
import InvoiceForm from './InvoiceForm'
import type { InvoiceRow } from './invoices'
import Button from '../../ui/Button'
import Choice from '../../ui/Choice'
import EmptyState from '../../ui/EmptyState'
import Row from '../../ui/Row'
import Section from '../../ui/Section'
import Select from '../../ui/Select'

interface TypeRow { key: string; holds_stock?: boolean }
interface VendorRow { id: string; name: string }

/** The invoices at a stock-holding place the user manages, and the form for a new one.
 *  `preferred` is the place the page already shows; the panel follows it when it can. */
export default function InvoicesPanel({ db, preferred = null }: { db: LocalStore; preferred?: string | null }) {
  const { t, i18n } = useTranslation()
  const { access, place: picked } = useAccess()
  // null: the list. 'new': a blank form. An id: that invoice.
  const [open, setOpen] = useState<string | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const [flaggedOnly, setFlaggedOnly] = useState(false)

  const types = useLive(() => db.table('place_type').toArray() as Promise<TypeRow[]>, [db])
  const holderTypes = useMemo(() => new Set((types ?? []).filter((x) => x.holds_stock).map((x) => x.key)), [types])
  const holders = useMemo(
    () => access.places.filter((p) => holderTypes.has(p.type_key) && canAt(access, 'invoice.manage', p.id)),
    [access, holderTypes],
  )
  const followed = holders.find((h) => h.id === preferred) ?? null
  const place = followed ?? holders.find((h) => h.id === chosen) ?? holders.find((h) => h.id === picked?.id) ?? holders[0] ?? null

  const invoices = useLive(
    place ? () => db.table('invoice').where('place_id').equals(place.id).toArray() as Promise<InvoiceRow[]> : null,
    [db, place?.id],
  )
  const vendors = useLive(() => db.table('vendor').toArray() as Promise<VendorRow[]>, [db])

  if (types === undefined) return <p className="py-4 text-ink-2">{t('layout.loading')}</p>
  if (!place) return <p className="py-4 text-ink-2">{t('procurement.noPlace')}</p>

  const vendorName = (id: string) => vendors?.find((v) => v.id === id)?.name ?? t('invoices.detail.unknownVendor')
  const rows = (invoices ?? [])
    .filter((i) => !i.deleted_at && (!flaggedOnly || (i.flags ?? []).length > 0))
    .sort((a, b) => b.invoice_date.localeCompare(a.invoice_date) || (b.created_at ?? '~').localeCompare(a.created_at ?? '~'))

  if (open === 'new') {
    return <InvoiceForm key="new" db={db} placeId={place.id} onDone={() => setOpen(null)} />
  }
  const openInvoice = open ? rows.find((i) => i.id === open) ?? null : null
  if (openInvoice) {
    return <InvoiceDetail key={openInvoice.id} db={db} invoice={openInvoice} vendor={vendorName(openInvoice.vendor_id)}
      onBack={() => setOpen(null)} />
  }

  return (
    <div>
      <div className="flex flex-col gap-3 pt-4 sm:flex-row sm:items-end">
        {holders.length > 1 && !followed && (
          <Select dense hideLabel label={t('invoices.place')} value={place.id} onChange={(e) => setChosen(e.target.value)}>
            {holders.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
          </Select>
        )}
        <Button variant="primary" onClick={() => setOpen('new')}>{t('invoices.new')}</Button>
        <Choice label={t('invoices.flaggedOnly')} on={flaggedOnly} onChange={setFlaggedOnly} />
      </div>
      <Section title={t('invoices.tab')}>
        {rows.length === 0 ? <EmptyState>{t(flaggedOnly ? 'invoices.noneFlagged' : 'invoices.none')}</EmptyState> : (
          <div role="list" aria-label={t('invoices.tab')}>
            {rows.map((i) => {
              const flagged = (i.flags ?? []).length > 0
              return (
                <div role="listitem" key={i.id}>
                  <Row data-testid={`invoice-${i.id}`} onClick={() => setOpen(i.id)} name={i.invoice_no}
                    sub={(
                      <>
                        {vendorName(i.vendor_id)} · {formatDayShort(i.invoice_date, i18n.language, { year: true })}
                        {flagged && (
                          <span data-testid={`flagged-${i.id}`} className="block text-amber">
                            {i.status === 'reviewed' ? t('invoices.review.reviewedShort') : t('invoices.flagged')}
                          </span>
                        )}
                      </>
                    )}
                    trailing={`${Number(i.total_amount).toFixed(2)} ${i.currency_code}`} />
                </div>
              )
            })}
          </div>
        )}
      </Section>
    </div>
  )
}

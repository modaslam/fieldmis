import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAccess } from '../../core/AccessContext'
import { canAt } from '../../core/access'
import { useLive } from '../../core/useLive'
import type { LocalStore } from '../../sync/db'
import InvoiceDetail from './InvoiceDetail'
import InvoiceForm from './InvoiceForm'
import type { InvoiceRow } from './invoices'

interface TypeRow { key: string; holds_stock?: boolean }
interface VendorRow { id: string; name: string }

/** The invoices at a stock-holding place the user manages, and the form for a new one.
 *  `preferred` is the place the page already shows; the panel follows it when it can. */
export default function InvoicesPanel({ db, preferred = null }: { db: LocalStore; preferred?: string | null }) {
  const { t } = useTranslation()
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

  if (types === undefined) return <p className="mt-3">{t('layout.loading')}</p>
  if (!place) return <p className="mt-3">{t('procurement.noPlace')}</p>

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
      {holders.length > 1 && !followed && (
        <select aria-label={t('invoices.place')} className="mt-3 rounded border border-slate-300 p-2" value={place.id}
          onChange={(e) => setChosen(e.target.value)}>
          {holders.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
        </select>
      )}
      <button type="button" className="mt-3 min-h-12 w-full rounded bg-slate-900 px-3 font-medium text-white"
        onClick={() => setOpen('new')}>{t('invoices.new')}</button>
      <h2 className="mt-4 font-semibold">{t('invoices.tab')}</h2>
      <label className="mt-2 flex min-h-12 items-center gap-2">
        <input type="checkbox" checked={flaggedOnly} onChange={(e) => setFlaggedOnly(e.target.checked)} />
        <span>{t('invoices.flaggedOnly')}</span>
      </label>
      {rows.length === 0 ? <p className="mt-2 text-slate-600">{t(flaggedOnly ? 'invoices.noneFlagged' : 'invoices.none')}</p> : (
        <ul className="mt-2 divide-y divide-slate-200 rounded border border-slate-200" aria-label={t('invoices.tab')}>
          {rows.map((i) => (
            <li key={i.id}>
              <button type="button" data-testid={`invoice-${i.id}`}
                className="flex min-h-12 w-full items-center justify-between gap-2 px-3 py-2 text-left"
                onClick={() => setOpen(i.id)}>
                <span>
                  <span className="block font-medium">{i.invoice_no}</span>
                  <span className="block text-sm text-slate-600">{vendorName(i.vendor_id)} · {i.invoice_date}</span>
                  {(i.flags ?? []).length > 0 && (
                    <span data-testid={`flagged-${i.id}`} className="block text-sm font-medium text-amber-800">
                      {i.status === 'reviewed' ? t('invoices.review.reviewedShort') : t('invoices.flagged')}
                    </span>
                  )}
                </span>
                <span className="text-sm font-semibold">{Number(i.total_amount).toFixed(2)} {i.currency_code}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

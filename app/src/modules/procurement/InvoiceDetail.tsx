import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLive } from '../../core/useLive'
import { supabase } from '../../core/supabase'
import { INVOICE_BUCKET, type BlobQueueRow } from '../../sync/blobQueue'
import type { LocalStore } from '../../sync/db'
import type { InvoiceLineRow, InvoiceRow } from './invoices'

interface ItemRow { id: string; name: string }

type Photo = { state: 'none' | 'waiting' | 'loading' | 'offline' | 'failed' } | { state: 'ready'; url: string }

/** The photo of an invoice: the copy still waiting on this device, else the one in Storage. */
function usePhoto(db: LocalStore, invoice: InvoiceRow): Photo {
  const waiting = useLive(() => db.table('blob_queue').get(invoice.id) as Promise<BlobQueueRow | undefined>, [db, invoice.id])
  const [stored, setStored] = useState<Photo>({ state: 'loading' })
  const path = invoice.image_path ?? null

  useEffect(() => {
    if (!path) return
    let url: string | null = null
    let cancelled = false
    void supabase.storage.from(INVOICE_BUCKET).download(path).then(({ data, error }) => {
      if (cancelled) return
      if (error || !data) return setStored({ state: navigator.onLine ? 'failed' : 'offline' })
      url = URL.createObjectURL(data)
      setStored({ state: 'ready', url })
    }, () => { if (!cancelled) setStored({ state: 'offline' }) })
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url) }
  }, [path])

  const localUrl = useMemo(() => (waiting ? URL.createObjectURL(waiting.blob) : null), [waiting])
  useEffect(() => () => { if (localUrl) URL.revokeObjectURL(localUrl) }, [localUrl])

  if (waiting) return localUrl ? { state: 'ready', url: localUrl } : { state: 'waiting' }
  return path ? stored : { state: 'none' }
}

export default function InvoiceDetail({ db, invoice, vendor, onBack }: {
  db: LocalStore; invoice: InvoiceRow; vendor: string; onBack(): void
}) {
  const { t } = useTranslation()
  const lines = useLive(() => db.table('invoice_line').where('invoice_id').equals(invoice.id).toArray() as Promise<InvoiceLineRow[]>, [db, invoice.id])
  const items = useLive(() => db.table('item').toArray() as Promise<ItemRow[]>, [db])
  const photo = usePhoto(db, invoice)
  const itemName = (id: string) => items?.find((i) => i.id === id)?.name ?? t('invoices.detail.unknownItem')
  const shown = (lines ?? []).filter((l) => !l.deleted_at)

  return (
    <section className="space-y-3" aria-label={invoice.invoice_no}>
      <h1 className="text-xl font-semibold">{invoice.invoice_no}</h1>
      <p className="text-slate-700">{vendor} · {invoice.invoice_date}</p>
      <p className="font-medium">{Number(invoice.total_amount).toFixed(2)} {invoice.currency_code}</p>
      {shown.length > 0 && (
        <ul className="divide-y divide-slate-200 rounded border border-slate-200" aria-label={t('invoices.lines')}>
          {shown.map((l) => (
            <li key={l.id} className="flex justify-between gap-2 px-3 py-2">
              <span>{itemName(l.item_id)}: {Number(l.qty)} × {Number(l.unit_price).toFixed(2)}</span>
              <span>{Number(l.line_total).toFixed(2)}</span>
            </li>
          ))}
        </ul>
      )}
      {photo.state === 'ready' ? (
        <img src={photo.url} alt={t('invoices.photoPreview')} className="max-h-[70vh] w-full rounded border border-slate-200 object-contain" />
      ) : (
        <p className="text-sm text-slate-600">{t({
          none: 'invoices.detail.photoNone', waiting: 'invoices.detail.photoWaiting', loading: 'layout.loading',
          offline: 'invoices.detail.photoOffline', failed: 'invoices.detail.photoFailed',
        }[photo.state])}</p>
      )}
      <button type="button" className="min-h-12 rounded border border-slate-300 px-3" onClick={onBack}>{t('invoices.back')}</button>
    </section>
  )
}

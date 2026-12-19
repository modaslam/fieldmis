import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDay, formatMoney, formatNumber } from '../../core/placeSettings'
import { useAccess } from '../../core/AccessContext'
import { canAt } from '../../core/access'
import { useLive } from '../../core/useLive'
import { supabase } from '../../core/supabase'
import { INVOICE_BUCKET, type BlobQueueRow } from '../../sync/blobQueue'
import type { LocalStore } from '../../sync/db'
import {
  isPriceHigh, markReviewed, percentOver, standardPrice,
  type InvoiceLineRow, type InvoiceRow, type PlaceRow, type PriceRow,
} from './invoices'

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
  const { t, i18n } = useTranslation()
  const money = (n: number) => formatMoney(n, i18n.language, invoice.currency_code)
  const lines = useLive(() => db.table('invoice_line').where('invoice_id').equals(invoice.id).toArray() as Promise<InvoiceLineRow[]>, [db, invoice.id])
  const items = useLive(() => db.table('item').toArray() as Promise<ItemRow[]>, [db])
  const photo = usePhoto(db, invoice)
  const { access } = useAccess()
  const prices = useLive(() => db.table('item_price').toArray() as Promise<PriceRow[]>, [db])
  const places = useLive(() => db.table('place').toArray() as Promise<PlaceRow[]>, [db])
  const setting = useLive(() => db.table('app_setting').get('price_tolerance') as Promise<{ value: unknown } | undefined>, [db])
  const tolerance = Number(setting?.value) || 0
  const [note, setNote] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const flags = invoice.flags ?? []
  const canReview = invoice.status !== 'reviewed' && flags.length > 0 && canAt(access, 'invoice.manage', invoice.place_id)
  async function review() {
    if (!note.trim()) { setProblem(t('invoices.review.problem')); return }
    setProblem(null)
    try { await markReviewed(db, invoice.id, note) } catch { setProblem(t('invoices.review.failed')) }
  }
  const itemName = (id: string) => items?.find((i) => i.id === id)?.name ?? t('invoices.detail.unknownItem')
  const shown = (lines ?? []).filter((l) => !l.deleted_at)

  return (
    <section className="space-y-3" aria-label={invoice.invoice_no}>
      <h1 className="text-xl font-semibold">{invoice.invoice_no}</h1>
      <p className="text-slate-700">{vendor} · {formatDay(invoice.invoice_date, i18n.language)}</p>
      <p className="font-medium">{money(Number(invoice.total_amount))}</p>
      {flags.length > 0 && (
        <p role="status" data-testid="invoice-flags" className="rounded border border-amber-400 bg-amber-50 px-3 py-2 text-sm">
          {flags.map((f) => t(`invoices.flag.${f}`, { defaultValue: f })).join(' · ')}
        </p>
      )}
      {invoice.status === 'reviewed' && <p className="text-sm text-slate-700">{t('invoices.review.done')}</p>}
      {shown.length > 0 && (
        <ul className="divide-y divide-slate-200 rounded border border-slate-200" aria-label={t('invoices.lines')}>
          {shown.map((l) => {
            const standard = prices && places ? standardPrice(l.item_id, invoice.place_id, invoice.invoice_date, prices, places) : null
            const high = flags.includes('price_high') && isPriceHigh(Number(l.unit_price), standard, tolerance)
            const over = high ? percentOver(Number(l.unit_price), standard) : null
            return (
              <li key={l.id} data-flagged={high ? 'true' : undefined} className={`px-3 py-2 ${high ? 'bg-amber-50' : ''}`}>
                <div className="flex justify-between gap-2">
                  <span>{itemName(l.item_id)}: {formatNumber(Number(l.qty), i18n.language)} × {money(Number(l.unit_price))}</span>
                  <span>{money(Number(l.line_total))}</span>
                </div>
                {high && standard !== null && over !== null && (
                  <p className="text-sm text-amber-900">
                    {t('invoices.priceOver', { standard: money(standard), percent: over })}
                  </p>
                )}
              </li>
            )
          })}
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
      {canReview && (
        <div className="space-y-2">
          <label className="block">
            <span className="mb-1 block text-sm">{t('invoices.review.note')}</span>
            <textarea className="w-full rounded border border-slate-300 p-2" rows={2} value={note}
              onChange={(e) => setNote(e.target.value)} />
          </label>
          {problem && <p role="alert" className="text-sm text-red-700">{problem}</p>}
          <button type="button" className="min-h-12 rounded bg-slate-900 px-3 font-medium text-white" onClick={() => void review()}>
            {t('invoices.review.mark')}
          </button>
        </div>
      )}
      <button type="button" className="min-h-12 rounded border border-slate-300 px-3" onClick={onBack}>{t('invoices.back')}</button>
    </section>
  )
}

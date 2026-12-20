import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDayShort } from '../../core/dates'
import { formatMoney, formatNumber } from '../../core/placeSettings'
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

import Button from '../../ui/Button'
import Dialog from '../../ui/Dialog'
import Notice from '../../ui/Notice'
import PageHeader from '../../ui/PageHeader'
import Row from '../../ui/Row'
import Section from '../../ui/Section'
import StatusDot from '../../ui/StatusDot'
import TextArea from '../../ui/TextArea'
import TotalRow from '../../ui/TotalRow'
import { focusRing } from '../../ui/styles'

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
  const [zoom, setZoom] = useState(false)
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
    <section aria-label={invoice.invoice_no}>
      <PageHeader title={invoice.invoice_no} subtitle={`${vendor} · ${formatDayShort(invoice.invoice_date, i18n.language, { year: true })}`}
        back={{ label: t('invoices.back'), onClick: onBack }} />
      {flags.length > 0 && (
        <div data-testid="invoice-flags" className="mb-3">
          <Notice tone="amber">{flags.map((f) => t(`invoices.flag.${f}`, { defaultValue: f })).join(' · ')}</Notice>
        </div>
      )}
      {invoice.status === 'reviewed' && <p className="flex items-center gap-2 pb-2 text-15 text-ink-2"><StatusDot tone="accent" />{t('invoices.review.done')}</p>}
      <Section title={t('invoices.lines')}>
        {shown.length > 0 && (
          <div role="list" aria-label={t('invoices.lines')}>
            {shown.map((l) => {
              const standard = prices && places ? standardPrice(l.item_id, invoice.place_id, invoice.invoice_date, prices, places) : null
              const high = flags.includes('price_high') && isPriceHigh(Number(l.unit_price), standard, tolerance)
              const over = high ? percentOver(Number(l.unit_price), standard) : null
              return (
                <div role="listitem" key={l.id} data-flagged={high ? 'true' : undefined}>
                  <Row name={itemName(l.item_id)}
                    sub={(
                      <>
                        {formatNumber(Number(l.qty), i18n.language)} × {money(Number(l.unit_price))}
                        {high && standard !== null && over !== null && (
                          <span className="block text-red">{t('invoices.priceOver', { standard: money(standard), percent: over })}</span>
                        )}
                      </>
                    )}
                    trailing={money(Number(l.line_total))} />
                </div>
              )
            })}
          </div>
        )}
        <TotalRow label={t('invoices.total')} figure={money(Number(invoice.total_amount))} />
      </Section>
      <div className="pt-5">
        {photo.state === 'ready' ? (
          <>
            <button type="button" onClick={() => setZoom(true)} className={`block rounded-lg border border-rule-2 ${focusRing}`}>
              <img src={photo.url} alt={t('invoices.photoPreview')} className="h-24 w-24 rounded-lg object-cover" />
            </button>
            <Dialog open={zoom} onClose={() => setZoom(false)} title={t('invoices.photoPreview')}>
              <img src={photo.url} alt={t('invoices.photoPreview')} className="max-h-[70vh] w-full object-contain" />
            </Dialog>
          </>
        ) : (
          <p className="text-14 text-ink-2">{t({
            none: 'invoices.detail.photoNone', waiting: 'invoices.detail.photoWaiting', loading: 'layout.loading',
            offline: 'invoices.detail.photoOffline', failed: 'invoices.detail.photoFailed',
          }[photo.state])}</p>
        )}
      </div>
      {canReview && (
        <div className="max-w-[560px] space-y-3 pt-5 pb-6">
          <TextArea label={t('invoices.review.note')} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          {problem && <p role="alert" className="flex items-center gap-2 text-15 text-red"><StatusDot tone="red" />{problem}</p>}
          <Button variant="primary" onClick={() => void review()}>{t('invoices.review.mark')}</Button>
        </div>
      )}
    </section>
  )
}

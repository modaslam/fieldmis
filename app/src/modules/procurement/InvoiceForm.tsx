import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatNumber } from '../../core/placeSettings'
import { useLive } from '../../core/useLive'
import type { LocalStore } from '../../sync/db'
import {
  currencyFor, draftLineTotal, filledLines, invoiceProblem, resizePhoto, saveInvoice, sumLines,
  type DraftLine, type PlaceRow, type ResizedPhoto,
} from './invoices'
import { localToday, type RequisitionRow } from './requisitions'

interface VendorRow { id: string; name: string; active?: boolean; deleted_at?: string | null }
interface ItemRow { id: string; name: string; active?: boolean; deleted_at?: string | null }
interface CategoryRow { id: string; label: string }

const newLine = (): DraftLine => ({ key: crypto.randomUUID(), itemId: '', qty: '', unitPrice: '' })
const field = 'rounded border border-slate-300 p-2'

export default function InvoiceForm({ db, placeId, onDone }: { db: LocalStore; placeId: string; onDone(): void }) {
  const { t } = useTranslation()
  const data = useLive(async () => {
    const [vendors, items, places, requisitions, categories] = await Promise.all([
      db.table('vendor').toArray() as Promise<VendorRow[]>,
      db.table('item').toArray() as Promise<ItemRow[]>,
      db.table('place').toArray() as Promise<PlaceRow[]>,
      db.table('requisition').where('place_id').equals(placeId).toArray() as Promise<RequisitionRow[]>,
      db.table('item_category').toArray() as Promise<CategoryRow[]>,
    ])
    return { vendors, items, places, requisitions, categories }
  }, [db, placeId])

  if (!data) return <p className="p-4">{t('layout.loading')}</p>
  return <FormBody db={db} placeId={placeId} data={data} onDone={onDone} />
}

function FormBody({ db, placeId, data, onDone }: {
  db: LocalStore; placeId: string; onDone(): void
  data: { vendors: VendorRow[]; items: ItemRow[]; places: PlaceRow[]; requisitions: RequisitionRow[]; categories: CategoryRow[] }
}) {
  const { t, i18n } = useTranslation()
  const placeCurrency = currencyFor(placeId, data.places) ?? ''
  const [vendorId, setVendorId] = useState('')
  const [requisitionId, setRequisitionId] = useState('')
  const [invoiceNo, setInvoiceNo] = useState('')
  const [invoiceDate, setInvoiceDate] = useState(() => localToday())
  const [currency, setCurrency] = useState(placeCurrency)
  const [totalAmount, setTotalAmount] = useState('')
  const [lines, setLines] = useState<DraftLine[]>(() => [newLine()])
  const [photo, setPhoto] = useState<ResizedPhoto | null>(null)
  const [alsoReceive, setAlsoReceive] = useState(false)
  const [message, setMessage] = useState<{ kind: 'status' | 'alert'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const vendors = useMemo(
    () => data.vendors.filter((v) => !v.deleted_at && v.active !== false).sort((a, b) => a.name.localeCompare(b.name)),
    [data.vendors],
  )
  const items = useMemo(
    () => data.items.filter((i) => !i.deleted_at && i.active !== false).sort((a, b) => a.name.localeCompare(b.name)),
    [data.items],
  )
  const requests = data.requisitions.filter((r) => !r.deleted_at && (r.status === 'approved' || r.status === 'sent' || r.status === 'closed'))
  const categoryLabel = (id: string) => data.categories.find((c) => c.id === id)?.label ?? ''
  const photoUrl = useMemo(() => (photo ? URL.createObjectURL(photo.blob) : null), [photo])

  const draft = {
    placeId, vendorId, requisitionId: requisitionId || null, invoiceNo, invoiceDate, currency, totalAmount, lines, photo, alsoReceive,
  }
  const filled = filledLines(draft)
  const setLine = (key: string, patch: Partial<DraftLine>) => setLines(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return
    setMessage(null)
    try {
      setPhoto(await resizePhoto(file))
    } catch (e) {
      console.warn('photo', e)
      setMessage({ kind: 'alert', text: t('invoices.photoFailed') })
    }
  }

  const save = async () => {
    const problem = invoiceProblem(draft)
    if (problem) return setMessage({ kind: 'alert', text: t(`invoices.problem.${problem}`) })
    setBusy(true)
    try {
      await saveInvoice(db, draft, t('invoices.receiptReason', { number: invoiceNo.trim() }))
      onDone()
    } catch (e) {
      console.warn('invoice', e)
      setMessage({ kind: 'alert', text: t('invoices.failed') })
      setBusy(false)
    }
  }

  return (
    <form aria-label={t('invoices.new')} className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <h1 className="text-xl font-semibold">{t('invoices.new')}</h1>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">{t('invoices.vendor')}
          <select className={field} value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
            <option value="">{t('invoices.chooseVendor')}</option>
            {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">{t('invoices.number')}
          <input type="text" className={field} value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm">{t('invoices.date')}
          <input type="date" className={field} value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm">{t('invoices.total')}
          <input type="text" inputMode="decimal" className={`${field} text-right`} value={totalAmount}
            onChange={(e) => setTotalAmount(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm">{t('invoices.currency')}
          <input type="text" maxLength={3} className={`${field} uppercase`} value={currency} readOnly={Boolean(placeCurrency)}
            onChange={(e) => setCurrency(e.target.value)} />
        </label>
        {requests.length > 0 && (
          <label className="flex flex-col gap-1 text-sm">{t('invoices.request')}
            <select className={field} value={requisitionId} onChange={(e) => setRequisitionId(e.target.value)}>
              <option value="">{t('invoices.noRequest')}</option>
              {requests.map((r) => (
                <option key={r.id} value={r.id}>
                  {t('invoices.requestOption', { category: categoryLabel(r.category_id), from: r.period_start, to: r.period_end })}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <h2 className="font-semibold">{t('invoices.lines')}</h2>
      <ul className="space-y-2" aria-label={t('invoices.lines')}>
        {lines.map((l, idx) => {
          const n = idx + 1
          const total = draftLineTotal(l)
          return (
            <li key={l.key} className="grid grid-cols-2 items-end gap-2 rounded border border-slate-200 p-2 sm:grid-cols-5">
              <select aria-label={t('invoices.item', { n })} className={`${field} col-span-2`} value={l.itemId}
                onChange={(e) => setLine(l.key, { itemId: e.target.value })}>
                <option value="">{t('invoices.chooseItem')}</option>
                {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
              <input type="text" inputMode="decimal" aria-label={t('invoices.qty', { n })} className={`${field} text-right`}
                value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} />
              <input type="text" inputMode="decimal" aria-label={t('invoices.unitPrice', { n })} className={`${field} text-right`}
                value={l.unitPrice} onChange={(e) => setLine(l.key, { unitPrice: e.target.value })} />
              <span className="flex items-center justify-between gap-2 text-sm">
                <span>{t('invoices.lineTotal')}: <span data-testid={`line-total-${n}`}>{total === null ? '' : formatNumber(total, i18n.language, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></span>
                {lines.length > 1 && (
                  <button type="button" className="min-h-10 rounded border border-slate-300 px-2" aria-label={t('invoices.removeLine', { n })}
                    onClick={() => setLines(lines.filter((x) => x.key !== l.key))}>×</button>
                )}
              </span>
            </li>
          )
        })}
      </ul>
      <button type="button" className="min-h-12 rounded border border-slate-400 px-3" onClick={() => setLines([...lines, newLine()])}>
        {t('invoices.addLine')}</button>
      {filled.length > 0 && <p className="text-sm text-slate-700">{t('invoices.linesSum', { amount: sumLines(filled).toFixed(2) })}</p>}

      <h2 className="font-semibold">{t('invoices.photo')}</h2>
      <div className="flex flex-wrap gap-2">
        <label className="flex min-h-12 cursor-pointer items-center rounded border border-slate-400 px-3 font-medium">
          {t('invoices.takePhoto')}
          <input type="file" accept="image/*" capture="environment" className="sr-only" data-testid="photo-camera"
            onChange={(e) => { void pickPhoto(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        <label className="flex min-h-12 cursor-pointer items-center rounded border border-slate-400 px-3 font-medium">
          {t('invoices.choosePhoto')}
          <input type="file" accept="image/*" className="sr-only" data-testid="photo-file"
            onChange={(e) => { void pickPhoto(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        {photo && <button type="button" className="min-h-12 rounded border border-slate-300 px-3" onClick={() => setPhoto(null)}>
          {t('invoices.removePhoto')}</button>}
      </div>
      {photoUrl && <img src={photoUrl} alt={t('invoices.photoPreview')} className="max-h-48 rounded border border-slate-200" />}

      {filled.length > 0 && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={alsoReceive} onChange={(e) => setAlsoReceive(e.target.checked)} />
          {t('invoices.alsoReceive')}
        </label>
      )}
      {message && <p role={message.kind} className={message.kind === 'alert' ? 'text-red-700' : 'text-slate-700'}>{message.text}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className="min-h-12 flex-1 rounded bg-slate-900 px-3 font-medium text-white">
          {t('invoices.save')}</button>
        <button type="button" className="min-h-12 rounded border border-slate-300 px-3" onClick={onDone}>{t('invoices.back')}</button>
      </div>
    </form>
  )
}

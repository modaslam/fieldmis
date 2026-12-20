import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatNumber } from '../../core/placeSettings'
import { useLive } from '../../core/useLive'
import PhotoButtons from '../../ui/PhotoButtons'
import type { LocalStore } from '../../sync/db'
import {
  currencyFor, draftLineTotal, filledLines, invoiceProblem, resizePhoto, saveInvoice, sumLines,
  type DraftLine, type PlaceRow, type ResizedPhoto,
} from './invoices'
import { localToday, type RequisitionRow } from './requisitions'
import { X } from 'lucide-react'
import Button from '../../ui/Button'
import Choice from '../../ui/Choice'
import IconButton from '../../ui/IconButton'
import NumberField from '../../ui/NumberField'
import PageHeader from '../../ui/PageHeader'
import Section from '../../ui/Section'
import Select from '../../ui/Select'
import StatusDot from '../../ui/StatusDot'
import TextField from '../../ui/TextField'

interface VendorRow { id: string; name: string; active?: boolean; deleted_at?: string | null }
interface ItemRow { id: string; name: string; active?: boolean; deleted_at?: string | null }
interface CategoryRow { id: string; label: string }

const newLine = (): DraftLine => ({ key: crypto.randomUUID(), itemId: '', qty: '', unitPrice: '' })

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

  if (!data) return <p className="py-4 text-ink-2">{t('layout.loading')}</p>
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

  const pickPhoto = async (file: Blob | undefined) => {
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
    <form aria-label={t('invoices.new')} className="max-w-[560px]" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <PageHeader title={t('invoices.new')} back={{ label: t('invoices.back'), onClick: onDone }} />
      <div className="space-y-4">
        <Select label={t('invoices.vendor')} value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
          <option value="">{t('invoices.chooseVendor')}</option>
          {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </Select>
        <TextField label={t('invoices.number')} value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} />
        <TextField type="date" label={t('invoices.date')} value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
        <div className="grid grid-cols-[1fr_7rem] gap-3">
          <TextField inputMode="decimal" label={t('invoices.total')} value={totalAmount} className="[&_input]:text-right"
            onChange={(e) => setTotalAmount(e.target.value)} />
          <TextField label={t('invoices.currency')} maxLength={3} value={currency} readOnly={Boolean(placeCurrency)}
            onChange={(e) => setCurrency(e.target.value)} />
        </div>
        {requests.length > 0 && (
          <Select label={t('invoices.request')} value={requisitionId} onChange={(e) => setRequisitionId(e.target.value)}>
            <option value="">{t('invoices.noRequest')}</option>
            {requests.map((r) => (
              <option key={r.id} value={r.id}>
                {t('invoices.requestOption', { category: categoryLabel(r.category_id), from: r.period_start, to: r.period_end })}
              </option>
            ))}
          </Select>
        )}
      </div>

      <Section title={t('invoices.lines')}>
        <div role="list" aria-label={t('invoices.lines')}>
          {lines.map((l, idx) => {
            const n = idx + 1
            const total = draftLineTotal(l)
            return (
              <div role="listitem" key={l.key} className="space-y-2 border-b border-rule py-3">
                <div className="flex items-end gap-1">
                  <Select hideLabel dense label={t('invoices.item', { n })} className="flex-1" value={l.itemId}
                    onChange={(e) => setLine(l.key, { itemId: e.target.value })}>
                    <option value="">{t('invoices.chooseItem')}</option>
                    {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                  </Select>
                  {lines.length > 1 && (
                    <IconButton icon={X} label={t('invoices.removeLine', { n })} onClick={() => setLines(lines.filter((x) => x.key !== l.key))} />
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <NumberField label={t('invoices.qty', { n })} value={l.qty} onChange={(v) => setLine(l.key, { qty: v })} />
                  <NumberField label={t('invoices.unitPrice', { n })} value={l.unitPrice} onChange={(v) => setLine(l.key, { unitPrice: v })} />
                  <span className="min-w-20 text-right text-17 text-ink">
                    <span className="sr-only">{t('invoices.lineTotal')}: </span>
                    <span data-testid={`line-total-${n}`}>{total === null ? '' : formatNumber(total, i18n.language, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </span>
                </div>
              </div>
            )
          })}
        </div>
        <div className="pt-3"><Button onClick={() => setLines([...lines, newLine()])}>{t('invoices.addLine')}</Button></div>
        {filled.length > 0 && <p className="pt-3 text-14 text-ink-2">{t('invoices.linesSum', { amount: sumLines(filled).toFixed(2) })}</p>}
      </Section>

      <Section title={t('invoices.photo')}>
        <div className="flex flex-wrap gap-2 pt-3">
          <PhotoButtons takeLabel={t('invoices.takePhoto')} chooseLabel={t('invoices.choosePhoto')}
            onPick={(f) => void pickPhoto(f)}
            onError={(e) => { console.warn('photo', e); setMessage({ kind: 'alert', text: t('invoices.photoFailed') }) }} />
          {photo && <Button onClick={() => setPhoto(null)}>{t('invoices.removePhoto')}</Button>}
        </div>
        {photoUrl && <img src={photoUrl} alt={t('invoices.photoPreview')} className="mt-3 max-h-48 rounded-lg border border-rule-2" />}
      </Section>

      {filled.length > 0 && <div className="pt-4"><Choice label={t('invoices.alsoReceive')} on={alsoReceive} onChange={setAlsoReceive} /></div>}
      {message && (
        <p role={message.kind} className={`mt-3 flex items-center gap-2 text-15 ${message.kind === 'alert' ? 'text-red' : 'text-ink-2'}`}>
          <StatusDot tone={message.kind === 'alert' ? 'red' : 'accent'} />{message.text}
        </p>
      )}
      <div className="pt-5 pb-6">
        <Button type="submit" variant="primary" disabled={busy} className="w-full sm:w-auto">{t('invoices.save')}</Button>
      </div>
    </form>
  )
}

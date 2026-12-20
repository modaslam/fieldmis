import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLive } from '../../core/useLive'
import { formatDateTime, formatMoney, formatNumber } from '../../core/placeSettings'
import type { StockMovementRow } from '../../core/stockSums'
import type { LocalStore } from '../../sync/db'
import {
  addDays, draftProblem, formLines, localToday, quantitiesOf, saveDraft, submitRequisition, withdrawRequisition,
  type FormItem, type RequisitionLineRow, type RequisitionRow,
} from './requisitions'
import { currencyFor, standardPrice, type PlaceRow, type PriceRow } from './invoices'

interface CategoryRow { id: string; label: string; sort?: number; deleted_at?: string | null }
interface UomRow { code: string; label: string }

interface Props {
  db: LocalStore
  placeId: string
  /** An existing draft to continue, or null for a new request. */
  editId: string | null
  onDone(): void
}

export default function RequisitionForm({ db, placeId, editId, onDone }: Props) {
  const { t } = useTranslation()
  // The moment the balances are read, shown as "as of".
  const [openedAt] = useState(() => new Date())
  const today = localToday(openedAt)

  const data = useLive(async () => {
    const [items, categories, uoms, movements, existing, lines, prices, places] = await Promise.all([
      db.table('item').toArray() as Promise<FormItem[]>,
      db.table('item_category').toArray() as Promise<CategoryRow[]>,
      db.table('uom').toArray() as Promise<UomRow[]>,
      db.table('stock_movement').where('[place_id+item_id]').between([placeId, ''], [placeId, '\uffff']).toArray() as Promise<StockMovementRow[]>,
      editId ? (db.table('requisition').get(editId) as Promise<RequisitionRow | undefined>) : Promise.resolve(undefined),
      editId ? (db.table('requisition_line').where('requisition_id').equals(editId).toArray() as Promise<RequisitionLineRow[]>) : Promise.resolve([]),
      db.table('item_price').toArray() as Promise<PriceRow[]>,
      db.table('place').toArray() as Promise<PlaceRow[]>,
    ])
    return { items, categories, uoms, movements, existing, lines, prices, places }
  }, [db, placeId, editId])

  if (!data) return <p className="py-4">{t('layout.loading')}</p>
  return <FormBody key={data.existing?.id ?? 'new'} db={db} placeId={placeId} today={today} openedAt={openedAt} data={data} onDone={onDone} />
}

interface Loaded {
  items: FormItem[]
  categories: CategoryRow[]
  uoms: UomRow[]
  movements: StockMovementRow[]
  existing: RequisitionRow | undefined
  lines: RequisitionLineRow[]
  prices: PriceRow[]
  places: PlaceRow[]
}

function FormBody({ db, placeId, today, openedAt, data, onDone }: {
  db: LocalStore; placeId: string; today: string; openedAt: Date; data: Loaded; onDone(): void
}) {
  const { t, i18n } = useTranslation()
  const { existing } = data
  const categories = useMemo(
    () => data.categories.filter((c) => !c.deleted_at).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0)),
    [data.categories],
  )
  const [picked, setCategoryId] = useState(existing?.category_id ?? '')
  // A blank form opens on the first category once they have loaded.
  const categoryId = picked || categories[0]?.id || ''
  const [periodStart, setPeriodStart] = useState(existing?.period_start ?? today)
  const [periodEnd, setPeriodEnd] = useState(existing?.period_end ?? addDays(today, 6))
  const [note, setNote] = useState(existing?.note ?? '')
  const [quantities, setQuantities] = useState<Record<string, string>>(() => quantitiesOf(data.lines))
  const [message, setMessage] = useState<{ kind: 'status' | 'alert'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  // A new request keeps its id once saved, so saving again changes it rather than adding another.
  const [savedId, setSavedId] = useState<string | undefined>(undefined)

  const lines = useMemo(
    () => (categoryId ? formLines(data.items, data.movements, placeId, categoryId, today) : []),
    [data.items, data.movements, placeId, categoryId, today],
  )
  const uomLabel = (code: string) => data.uoms.find((u) => u.code === code)?.label ?? code
  const currency = currencyFor(placeId, data.places)
  const priceOf = (itemId: string) => standardPrice(itemId, placeId, today, data.prices, data.places)
  const asOf = formatDateTime(openedAt, i18n.language)

  const draft = { id: existing?.id ?? savedId, placeId, categoryId, periodStart, periodEnd, note, quantities, lines }

  const run = async (submit: boolean) => {
    const problem = draftProblem(draft, submit)
    if (problem) return setMessage({ kind: 'alert', text: t(`procurement.problem.${problem}`) })
    setBusy(true)
    try {
      const id = submit ? await submitRequisition(db, draft) : await saveDraft(db, draft)
      setSavedId(id)
      if (submit) return onDone()
      setMessage({ kind: 'status', text: t('procurement.saved') })
    } catch (e) {
      console.warn('requisition', e)
      setMessage({ kind: 'alert', text: t('procurement.failed') })
    } finally {
      setBusy(false)
    }
  }

  const withdraw = async () => {
    const id = existing?.id ?? savedId
    if (id) await withdrawRequisition(db, id)
    onDone()
  }

  const field = 'rounded border border-slate-300 p-2'
  return (
    <form aria-label={t('procurement.new')} className="space-y-3" onSubmit={(e) => { e.preventDefault(); void run(true) }}>
      <h1 className="text-xl font-semibold">{t('procurement.new')}</h1>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-sm">{t('procurement.category')}
          <select className={field} value={categoryId} disabled={Boolean(existing)}
            onChange={(e) => { setCategoryId(e.target.value); setQuantities({}) }}>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">{t('procurement.from')}
          <input type="date" className={field} value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm">{t('procurement.to')}
          <input type="date" className={field} value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
        </label>
      </div>
      <p className="text-sm text-slate-600">{t('procurement.asOf', { time: asOf })}</p>
      {lines.length === 0 ? <p>{t('procurement.noItems')}</p> : (
        <ul className="divide-y divide-slate-200 rounded border border-slate-200" aria-label={t('procurement.lines')}>
          {lines.map((l) => (
            <li key={l.itemId} data-testid={`line-${l.itemId}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span>
                <span className="block font-medium">{l.name}</span>
                <span className="block text-sm text-slate-600">
                  {t('procurement.onHand')}: <span data-testid={`onhand-${l.itemId}`}>{formatNumber(l.balance, i18n.language, { useGrouping: false })}</span> {uomLabel(l.uom)}
                  {' · '}{t('procurement.dailyUse')}: <span data-testid={`use-${l.itemId}`}>{formatNumber(l.dailyUse, i18n.language, { useGrouping: false })}</span>
                  {priceOf(l.itemId) !== null && (
                    <>{' · '}{t('procurement.price')}: <span data-testid={`price-${l.itemId}`}>{formatMoney(priceOf(l.itemId)!, i18n.language, currency)}</span></>
                  )}
                </span>
              </span>
              <label className="flex items-center gap-2 text-sm">
                <span>{t('procurement.qty', { item: l.name })}</span>
                <input type="text" inputMode="decimal" className={`${field} w-24 text-right`}
                  aria-label={t('procurement.qty', { item: l.name })}
                  value={quantities[l.itemId] ?? ''}
                  onChange={(e) => setQuantities({ ...quantities, [l.itemId]: e.target.value })} />
                <span>{uomLabel(l.uom)}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <label className="flex flex-col gap-1 text-sm">{t('procurement.note')}
        <textarea className={field} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {message && <p role={message.kind} className={message.kind === 'alert' ? 'text-red-700' : 'text-slate-700'}>{message.text}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} className="min-h-12 flex-1 rounded border border-slate-400 px-3 font-medium"
          onClick={() => void run(false)}>{t('procurement.saveDraft')}</button>
        <button type="submit" disabled={busy} className="min-h-12 flex-1 rounded bg-slate-900 px-3 font-medium text-white">
          {t('procurement.submit')}</button>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-12 rounded border border-slate-300 px-3" onClick={onDone}>{t('procurement.back')}</button>
        {(existing || savedId) && <button type="button" className="min-h-12 rounded border border-red-300 px-3 text-red-700"
          onClick={() => void withdraw()}>{t('procurement.withdraw')}</button>}
      </div>
    </form>
  )
}

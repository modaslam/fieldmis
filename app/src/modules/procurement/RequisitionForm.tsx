import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLive } from '../../core/useLive'
import { formatDateTime } from '../../core/dates'
import { formatMoney, formatNumber } from '../../core/placeSettings'
import type { StockMovementRow } from '../../core/stockSums'
import type { LocalStore } from '../../sync/db'
import {
  addDays, draftProblem, formLines, localToday, quantitiesOf, saveDraft, submitRequisition, withdrawRequisition,
  type FormItem, type RequisitionLineRow, type RequisitionRow,
} from './requisitions'
import { currencyFor, standardPrice, type PlaceRow, type PriceRow } from './invoices'
import Button from '../../ui/Button'
import EmptyState from '../../ui/EmptyState'
import NumberField from '../../ui/NumberField'
import Row from '../../ui/Row'
import PageHeader from '../../ui/PageHeader'
import Section from '../../ui/Section'
import Select from '../../ui/Select'
import StatusDot from '../../ui/StatusDot'
import TextArea from '../../ui/TextArea'
import TextField from '../../ui/TextField'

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

  if (!data) return <p className="py-4 text-ink-2">{t('layout.loading')}</p>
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

  return (
    <form aria-label={t('procurement.new')} className="max-w-[560px]" onSubmit={(e) => { e.preventDefault(); void run(true) }}>
      <PageHeader title={t('procurement.new')} back={{ label: t('procurement.back'), onClick: onDone }} />
      <div className="space-y-4">
        <Select label={t('procurement.category')} value={categoryId} disabled={Boolean(existing)}
          onChange={(e) => { setCategoryId(e.target.value); setQuantities({}) }}>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </Select>
        <div className="grid grid-cols-2 gap-3">
          <TextField type="date" label={t('procurement.from')} value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
          <TextField type="date" label={t('procurement.to')} value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
        </div>
      </div>
      <Section title={t('procurement.lines')} note={t('procurement.asOf', { time: asOf })}>
        {lines.length === 0 ? <EmptyState>{t('procurement.noItems')}</EmptyState> : (
          <div role="list" aria-label={t('procurement.lines')}>
            {lines.map((l) => (
              <div role="listitem" key={l.itemId}>
                <Row data-testid={`line-${l.itemId}`} tall name={l.name}
                  sub={(
                    <>
                      {t('procurement.onHand')}: <span data-testid={`onhand-${l.itemId}`}>{formatNumber(l.balance, i18n.language, { useGrouping: false })}</span> {uomLabel(l.uom)}
                      {' · '}{t('procurement.dailyUse')}: <span data-testid={`use-${l.itemId}`}>{formatNumber(l.dailyUse, i18n.language, { useGrouping: false })}</span>
                      {priceOf(l.itemId) !== null && (
                        <>{' · '}{t('procurement.price')}: <span data-testid={`price-${l.itemId}`}>{formatMoney(priceOf(l.itemId)!, i18n.language, currency)}</span></>
                      )}
                    </>
                  )}
                  trailing={(
                    <NumberField label={t('procurement.qty', { item: l.name })} unit={uomLabel(l.uom)}
                      value={quantities[l.itemId] ?? ''} onChange={(v) => setQuantities({ ...quantities, [l.itemId]: v })} />
                  )} />
              </div>
            ))}
          </div>
        )}
      </Section>
      <TextArea className="mt-5" label={t('procurement.note')} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      {message && (
        <p role={message.kind} className={`mt-3 flex items-center gap-2 text-15 ${message.kind === 'alert' ? 'text-red' : 'text-ink-2'}`}>
          <StatusDot tone={message.kind === 'alert' ? 'red' : 'accent'} />{message.text}
        </p>
      )}
      <div className="flex flex-col gap-2 pt-5 pb-6 sm:flex-row">
        <Button type="submit" variant="primary" disabled={busy} className="flex-1">{t('procurement.submit')}</Button>
        <Button disabled={busy} className="flex-1" onClick={() => void run(false)}>{t('procurement.saveDraft')}</Button>
        {(existing || savedId) && <Button variant="danger" onClick={() => void withdraw()}>{t('procurement.withdraw')}</Button>}
      </div>
    </form>
  )
}

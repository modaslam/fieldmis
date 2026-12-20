import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { LocalStore } from '../../sync/db'
import { useLive } from '../../core/useLive'
import { readStockInputs, saveStock } from './stockStore'
import {
  balanceAfter, dayRows, formFromRows, formToPlan, isValidCost, isValidQty, isValidStock, searchItems,
  suggestedItems, vendorChoices, type ItemRow, type ReceiptForm, type StockForm,
} from './stockDay'
import { reorderLevel } from './stockLedger'
import Button from '../../ui/Button'
import EmptyState from '../../ui/EmptyState'
import NumberField from '../../ui/NumberField'
import Row from '../../ui/Row'
import Select from '../../ui/Select'
import Tabs from '../../ui/Tabs'
import TextField from '../../ui/TextField'

/** What the day's screen keeps to drive this section. */
export interface StockHandle {
  /** Writes what changed, with the reason when the day was submitted. */
  flush(reason?: string): Promise<void>
  /** Drops a save waiting for a pause in typing. */
  cancel(): void
}

export interface StockDayProps {
  db: LocalStore
  placeId: string
  day: string
  /** The day's report, once it exists. */
  reportId: string | null
  /** Makes the report if there is none (a draft) and gives its id. */
  ensureReport(): Promise<string>
  /** The day cannot be changed now. */
  lock: boolean
  /** Changes wait for flush() (a submitted day being corrected). */
  held: boolean
  /** Gives the day's screen the way to drive this section; null when it goes. */
  onHandle(handle: StockHandle | null): void
  onState(state: { dirty: boolean; invalid: boolean }): void
}

function emptyReceipt(): ReceiptForm {
  return { id: crypto.randomUUID(), itemId: '', qty: '', vendor: '', unitCost: '' }
}

export default function StockDay(props: StockDayProps) {
  const { db, placeId, day, reportId, ensureReport, lock, held, onHandle, onState } = props
  const { t } = useTranslation()
  const inputs = useLive(() => readStockInputs(db, placeId), [db, placeId])
  const [edits, setEdits] = useState<StockForm | null>(null)
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [tab, setTab] = useState('used')

  const owned = useMemo(() => (inputs ? dayRows(inputs.movements, placeId, day, reportId) : []), [inputs, placeId, day, reportId])
  const stored = useMemo(() => formFromRows(owned, inputs?.vendors ?? []), [owned, inputs])
  const form = edits ?? stored
  const invalid = !isValidStock(form)

  const latest = useRef({ form, inputs, owned, invalid, held, lock, edits })
  useEffect(() => { latest.current = { form, inputs, owned, invalid, held, lock, edits } })
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const chain = useRef<Promise<void>>(Promise.resolve())

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }

  function flush(reason?: string): Promise<void> {
    cancel()
    chain.current = chain.current.then(async () => {
      const { form: f, inputs: inp, invalid: bad, lock: locked, edits: e } = latest.current
      if (!inp || !e || bad || locked) return
      // Read afresh: the report and rows may have been made since this render.
      const id = await ensureReport()
      const fresh = await readStockInputs(db, placeId)
      const rows = dayRows(fresh.movements, placeId, day, id)
      const plan = formToPlan(placeId, day, id, f, rows, fresh.vendors, fresh.vendorPlaceId ?? placeId)
      await saveStock(db, plan, reason)
    }).catch((err) => console.warn('stock save', err))
    return chain.current
  }

  useEffect(() => {
    onHandle({ flush, cancel })
    return () => onHandle(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onHandle, db, placeId, day])

  useEffect(() => { onState({ dirty: edits !== null, invalid }) }, [edits, invalid, onState])

  // Saved on every change, after a short pause for typing.
  useEffect(() => {
    if (!edits || held || lock || invalid) return
    cancel()
    timer.current = setTimeout(() => { timer.current = null; void flush() }, 300)
    return cancel
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edits])

  // Leaving the day must not lose a change still waiting.
  useEffect(() => () => {
    const l = latest.current
    if (timer.current && !l.held && !l.lock && !l.invalid) void flush()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const items = useMemo(() => inputs?.items ?? [], [inputs])
  const unit = (item: ItemRow | undefined) => {
    if (!item) return ''
    return inputs?.uoms.find((u) => u.code === item.uom_code)?.label ?? item.uom_code
  }
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items])

  const suggested = useMemo(
    () => (inputs ? suggestedItems(inputs.items, inputs.movements, placeId, day) : []),
    [inputs, placeId, day],
  )
  // Items with a quantity typed or stored stay listed even when no longer suggested.
  const listed = useMemo(() => {
    const ids = new Set(suggested.map((i) => i.id))
    const extra = Object.keys(form.used).map((id) => itemById.get(id)).filter((i): i is ItemRow => !!i && !ids.has(i.id))
    return [...suggested, ...extra].sort((a, b) => a.name.localeCompare(b.name))
  }, [suggested, form.used, itemById])
  const found = useMemo(
    () => searchItems(items, query, new Set(listed.map((i) => i.id))),
    [items, query, listed],
  )

  if (!inputs) return <p>{t('layout.loading')}</p>

  const change = (next: StockForm) => setEdits(next)
  const setUsed = (id: string, v: string) => change({ ...form, used: { ...form.used, [id]: v } })
  const setReceipt = (id: string, patch: Partial<ReceiptForm>) =>
    change({ ...form, receipts: form.receipts.map((r) => (r.id === id ? { ...r, ...patch } : r)) })
  const addReceipt = () => change({ ...form, receipts: [...form.receipts, emptyReceipt()] })
  const removeReceipt = (id: string) => change({ ...form, receipts: form.receipts.filter((r) => r.id !== id) })

  const balanceNote = (item: ItemRow) => {
    const qty = balanceAfter(inputs.movements, placeId, item.id, day, owned, form)
    const level = reorderLevel(inputs.settings, item.id, inputs.chain)
    const low = level !== null && qty < level
    return {
      low,
      text: low
        ? t('stock.day.balanceLow', { qty, unit: unit(item), level })
        : t('stock.day.balanceAfter', { qty, unit: unit(item) }),
    }
  }

  const usedRow = (item: ItemRow) => {
    const text = form.used[item.id] ?? ''
    const bad = !isValidQty(text)
    const note = balanceNote(item)
    return (
      <Row key={item.id} tall inputId={`u-${item.id}`} name={item.name}
        sub={<span data-testid={`balance-${item.id}`}>{note.text}</span>} subTone={note.low ? 'amber' : 'faint'}
        trailing={<NumberField id={`u-${item.id}`} label={t('stock.day.usedLabel', { item: item.name })}
          value={text} onChange={(v) => setUsed(item.id, v)} disabled={lock} invalid={bad} unit={unit(item)} />} />
    )
  }

  const showSearch = searching || listed.length === 0
  const activeItems = [...items].filter((i) => (i.active && !i.deleted_at))
    .sort((a, b) => a.name.localeCompare(b.name))

  return (
    <div className="pt-6">
      <Tabs label={t('stock.day.title')} value={tab} onChange={setTab}
        tabs={[{ id: 'used', label: t('stock.day.used') }, { id: 'received', label: t('stock.day.received') }]}>
        {tab === 'used' ? (
          <div>
            {inputs.items.length === 0 && <EmptyState>{t('stock.day.noItems')}</EmptyState>}
            {listed.map(usedRow)}
            {showSearch ? (
              <TextField className="pt-3" type="search" label={t('stock.day.search')} value={query}
                autoFocus={searching} onChange={(e) => setQuery(e.target.value)} />
            ) : !lock && (
              <Button variant="quiet" className="-ml-5 mt-1" onClick={() => setSearching(true)}>{t('stock.day.addItem')}</Button>
            )}
            {found.map(usedRow)}
          </div>
        ) : (
          <div>
            {form.receipts.length === 0 && <EmptyState>{t('stock.day.noReceipts')}</EmptyState>}
            {form.receipts.map((r, n) => {
              const item = itemById.get(r.itemId)
              const badQty = r.qty.trim() !== '' && !isValidQty(r.qty)
              const badCost = !isValidCost(r.unitCost)
              const choices = vendorChoices(inputs.vendors, inputs.vendorCategories, item?.category_id ?? null)
              const typed = r.vendor.trim().toLowerCase()
              const isNew = typed !== '' && !inputs.vendors.some((v) => !v.deleted_at && v.name.trim().toLowerCase() === typed)
              const note = item ? balanceNote(item) : null
              const options = item && !activeItems.includes(item) ? [...activeItems, item] : activeItems
              return (
                <div key={r.id} role="group" aria-label={t('stock.day.receiptN', { n: n + 1 })}
                  className="space-y-3 border-b border-rule pt-4 pb-4">
                  <Select label={t('stock.day.item')} value={r.itemId} disabled={lock}
                    onChange={(e) => setReceipt(r.id, { itemId: e.target.value })}>
                    <option value="">{t('stock.day.chooseItem')}</option>
                    {options.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                  </Select>
                  <Row inputId={`q-${r.id}`} name={t('stock.day.qty')}
                    sub={note ? <span data-testid={`balance-${item!.id}-received`}>{note.text}</span> : undefined}
                    subTone={note?.low ? 'amber' : 'faint'}
                    trailing={<NumberField id={`q-${r.id}`} value={r.qty} disabled={lock} invalid={badQty}
                      unit={unit(item)} onChange={(v) => setReceipt(r.id, { qty: v })} />} />
                  <TextField label={t('stock.day.vendor')} list={`vendors-${r.id}`} value={r.vendor} disabled={lock}
                    hint={isNew ? t('stock.day.newVendor') : undefined}
                    onChange={(e) => setReceipt(r.id, { vendor: e.target.value })} />
                  <datalist id={`vendors-${r.id}`}>
                    {choices.map((v) => <option key={v.id} value={v.name} />)}
                  </datalist>
                  <TextField label={t('stock.day.unitCost')} inputMode="decimal" value={r.unitCost} disabled={lock}
                    error={badCost ? t('stock.day.badCost') : undefined}
                    onChange={(e) => setReceipt(r.id, { unitCost: e.target.value })} />
                  {!lock && <Button variant="danger" onClick={() => removeReceipt(r.id)}>{t('stock.day.remove')}</Button>}
                </div>
              )
            })}
            {!lock && <Button className="mt-4 w-full" onClick={addReceipt}>{t('stock.day.addReceipt')}</Button>}
          </div>
        )}
      </Tabs>
      {invalid && <p role="alert" className="pt-3 text-14 text-red">{t('stock.day.invalid')}</p>}
    </div>
  )
}

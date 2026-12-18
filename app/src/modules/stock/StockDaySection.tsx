import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { LocalStore } from '../../sync/db'
import { useLive } from '../../core/useLive'
import { readStockInputs, saveStock } from './stockStore'
import {
  balanceAfter, dayRows, formFromRows, formToPlan, isValidCost, isValidQty, isValidStock, searchItems,
  suggestedItems, vendorChoices, type ItemRow, type ReceiptForm, type StockForm,
} from './stockDay'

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

  const balanceText = (item: ItemRow) =>
    t('stock.day.balanceAfter', {
      qty: balanceAfter(inputs.movements, placeId, item.id, day, owned, form),
      unit: unit(item),
    })

  const usedRow = (item: ItemRow) => {
    const text = form.used[item.id] ?? ''
    const bad = !isValidQty(text)
    return (
      <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
        <label htmlFor={`u-${item.id}`} className="min-w-0 flex-1 text-lg">{item.name}</label>
        <input id={`u-${item.id}`} type="text" inputMode="decimal" value={text} disabled={lock}
          aria-invalid={bad} aria-label={t('stock.day.usedLabel', { item: item.name })}
          className={`h-14 w-28 rounded border px-2 text-right text-2xl ${bad ? 'border-red-500' : 'border-slate-300'}`}
          onChange={(e) => setUsed(item.id, e.target.value)} />
        <span className="w-12 text-slate-600">{unit(item)}</span>
        <span data-testid={`balance-${item.id}`} className="w-full text-sm text-slate-600">{balanceText(item)}</span>
      </li>
    )
  }

  return (
    <div className="space-y-6">
      <section aria-labelledby="stock-used">
        <h2 id="stock-used" className="mb-1 text-lg font-semibold">{t('stock.day.used')}</h2>
        {inputs.items.length === 0 && <p>{t('stock.day.noItems')}</p>}
        <ul className="divide-y divide-slate-100 rounded border border-slate-200 px-3">
          {listed.map(usedRow)}
        </ul>
        <label className="mt-2 block">
          <span className="mb-1 block text-sm">{t('stock.day.search')}</span>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
            className="min-h-12 w-full rounded border border-slate-300 px-2" />
        </label>
        {found.length > 0 && <ul className="divide-y divide-slate-100 px-3">{found.map(usedRow)}</ul>}
      </section>

      <section aria-labelledby="stock-received">
        <h2 id="stock-received" className="mb-1 text-lg font-semibold">{t('stock.day.received')}</h2>
        <ul className="space-y-3">
          {form.receipts.map((r, n) => {
            const item = itemById.get(r.itemId)
            const badQty = r.qty.trim() !== '' && !isValidQty(r.qty)
            const badCost = !isValidCost(r.unitCost)
            const choices = vendorChoices(inputs.vendors, inputs.vendorCategories, item?.category_id ?? null)
            const typed = r.vendor.trim().toLowerCase()
            const isNew = typed !== '' && !inputs.vendors.some((v) => !v.deleted_at && v.name.trim().toLowerCase() === typed)
            return (
              <li key={r.id} role="group" aria-label={t('stock.day.receiptN', { n: n + 1 })}
                className="space-y-2 rounded border border-slate-200 p-3">
                <label className="block">
                  <span className="mb-1 block text-sm">{t('stock.day.item')}</span>
                  <select value={r.itemId} disabled={lock} onChange={(e) => setReceipt(r.id, { itemId: e.target.value })}
                    className="min-h-12 w-full rounded border border-slate-300 px-2">
                    <option value="">{t('stock.day.chooseItem')}</option>
                    {[...items].filter((i) => i.active && !i.deleted_at || i.id === r.itemId)
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                  </select>
                </label>
                <div className="flex items-end gap-2">
                  <label className="flex-1">
                    <span className="mb-1 block text-sm">{t('stock.day.qty')}</span>
                    <input type="text" inputMode="decimal" value={r.qty} disabled={lock} aria-invalid={badQty}
                      onChange={(e) => setReceipt(r.id, { qty: e.target.value })}
                      className={`h-14 w-full rounded border px-2 text-right text-2xl ${badQty ? 'border-red-500' : 'border-slate-300'}`} />
                  </label>
                  <span className="pb-4 text-slate-600">{unit(item)}</span>
                </div>
                <label className="block">
                  <span className="mb-1 block text-sm">{t('stock.day.vendor')}</span>
                  <input type="text" list={`vendors-${r.id}`} value={r.vendor} disabled={lock}
                    onChange={(e) => setReceipt(r.id, { vendor: e.target.value })}
                    className="min-h-12 w-full rounded border border-slate-300 px-2" />
                  <datalist id={`vendors-${r.id}`}>
                    {choices.map((v) => <option key={v.id} value={v.name} />)}
                  </datalist>
                </label>
                {isNew && <p className="text-sm text-amber-800">{t('stock.day.newVendor')}</p>}
                <label className="block">
                  <span className="mb-1 block text-sm">{t('stock.day.unitCost')}</span>
                  <input type="text" inputMode="decimal" value={r.unitCost} disabled={lock} aria-invalid={badCost}
                    onChange={(e) => setReceipt(r.id, { unitCost: e.target.value })}
                    className={`min-h-12 w-full rounded border px-2 ${badCost ? 'border-red-500' : 'border-slate-300'}`} />
                </label>
                {item && <p data-testid={`balance-${item.id}-received`} className="text-sm text-slate-600">{balanceText(item)}</p>}
                {!lock && (
                  <button type="button" onClick={() => removeReceipt(r.id)}
                    className="min-h-12 w-full rounded border border-slate-300">
                    {t('stock.day.remove')}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
        {!lock && (
          <button type="button" onClick={addReceipt}
            className="mt-2 min-h-14 w-full rounded border border-teal-700 text-lg font-semibold text-teal-800">
            {t('stock.day.addReceipt')}
          </button>
        )}
      </section>
      {invalid && <p role="alert" className="text-red-700">{t('stock.day.invalid')}</p>}
    </div>
  )
}

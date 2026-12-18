import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { LocalStore } from '../../sync/db'
import { adjustmentRow, todayLocal, type AdjustmentError } from './stockLedger'
import { saveAdjustment, type StockData } from './stockScreenData'

/** "Opening stock / adjustment" for those who hold stock.adjust. */
export default function AdjustmentForm({ db, data, placeId, onDone }: {
  db: LocalStore; data: StockData; placeId: string; onDone(): void
}) {
  const { t } = useTranslation()
  const [itemId, setItemId] = useState('')
  const [kind, setKind] = useState<'opening' | 'adjustment'>('adjustment')
  const [direction, setDirection] = useState<'add' | 'remove'>('add')
  const [date, setDate] = useState(todayLocal())
  const [qty, setQty] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<AdjustmentError | null>(null)
  const [saved, setSaved] = useState(false)

  const items = data.items.filter((i) => i.active && !i.deleted_at).sort((a, b) => a.name.localeCompare(b.name))
  const unit = (() => {
    const it = items.find((i) => i.id === itemId)
    return it ? data.uoms.find((u) => u.code === it.uom_code)?.label ?? it.uom_code : ''
  })()

  async function submit(e: FormEvent) {
    e.preventDefault()
    const typed = qty.trim()
    const result = adjustmentRow(
      { itemId, kind, date, qty: kind === 'adjustment' && direction === 'remove' ? `-${typed}` : typed, note },
      { placeId, today: todayLocal(), id: crypto.randomUUID() },
    )
    if (!result.ok) { setError(result.error); setSaved(false); return }
    setError(null)
    await saveAdjustment(db, result.row)
    setSaved(true)
    setQty('')
    setNote('')
  }

  return (
    <form onSubmit={(e) => void submit(e)} aria-label={t('stock.adjust.open')} className="space-y-3 rounded border border-slate-300 p-3">
      <h2 className="font-semibold">{t('stock.adjust.open')}</h2>
      <label className="block text-sm">{t('stock.adjust.item')}
        <select className="mt-1 block w-full rounded border border-slate-300 p-2" value={itemId} onChange={(e) => setItemId(e.target.value)}>
          <option value="">{t('stock.day.chooseItem')}</option>
          {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </select>
      </label>
      <label className="block text-sm">{t('stock.adjust.kind')}
        <select className="mt-1 block w-full rounded border border-slate-300 p-2" value={kind}
          onChange={(e) => setKind(e.target.value as 'opening' | 'adjustment')}>
          <option value="adjustment">{t('stock.kind.adjustment')}</option>
          <option value="opening">{t('stock.kind.opening')}</option>
        </select>
      </label>
      {kind === 'adjustment' && (
        <label className="block text-sm">{t('stock.adjust.direction')}
          <select className="mt-1 block w-full rounded border border-slate-300 p-2" value={direction}
            onChange={(e) => setDirection(e.target.value as 'add' | 'remove')}>
            <option value="add">{t('stock.adjust.add')}</option>
            <option value="remove">{t('stock.adjust.remove')}</option>
          </select>
        </label>
      )}
      <label className="block text-sm">{t('stock.adjust.date')}
        <input type="date" className="mt-1 block w-full rounded border border-slate-300 p-2" value={date} max={todayLocal()}
          onChange={(e) => setDate(e.target.value)} />
      </label>
      <label className="block text-sm">{unit ? t('stock.adjust.qtyIn', { unit }) : t('stock.day.qty')}
        <input inputMode="decimal" className="mt-1 block min-h-12 w-full rounded border border-slate-300 p-2 text-lg"
          value={qty} onChange={(e) => setQty(e.target.value)} />
      </label>
      <label className="block text-sm">{kind === 'adjustment' ? t('stock.adjust.noteRequired') : t('stock.adjust.note')}
        <input className="mt-1 block w-full rounded border border-slate-300 p-2" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <p role="alert" className="text-sm text-red-700">{t(`stock.adjust.error.${error}`)}</p>}
      {saved && <p role="status" className="text-sm text-green-800">{t('stock.adjust.saved')}</p>}
      <div className="flex gap-2">
        <button type="submit" className="min-h-12 flex-1 rounded bg-slate-800 px-3 font-medium text-white">{t('stock.adjust.save')}</button>
        <button type="button" className="min-h-12 rounded border border-slate-300 px-3" onClick={onDone}>{t('stock.adjust.close')}</button>
      </div>
    </form>
  )
}

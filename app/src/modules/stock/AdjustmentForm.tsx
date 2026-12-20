import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { LocalStore } from '../../sync/db'
import { adjustmentRow, todayLocal, withDirection, type AdjustmentError } from './stockLedger'
import { saveAdjustment, type StockData } from './stockScreenData'
import Button from '../../ui/Button'
import PageHeader from '../../ui/PageHeader'
import Select from '../../ui/Select'
import StatusDot from '../../ui/StatusDot'
import TextField from '../../ui/TextField'

/** "Opening stock / adjustment" for those who hold stock.adjust: a one-column form screen. */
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
    const result = adjustmentRow(
      { itemId, kind, date, qty: kind === 'adjustment' ? withDirection(qty, direction) : qty.trim(), note },
      { placeId, today: todayLocal(), id: crypto.randomUUID() },
    )
    if (!result.ok) { setError(result.error); setSaved(false); return }
    setError(null)
    await saveAdjustment(db, result.row)
    setSaved(true)
    setQty('')
    setNote('')
  }
  const err = (which: AdjustmentError) => (error === which ? t(`stock.adjust.error.${which}`) : undefined)

  return (
    <div className="max-w-[560px]">
      <PageHeader title={t('stock.adjust.open')} back={{ label: t('stock.back'), onClick: onDone }} />
      <form onSubmit={(e) => void submit(e)} aria-label={t('stock.adjust.open')} className="space-y-4 pb-6">
        <Select label={t('stock.adjust.item')} value={itemId} error={err('item')} onChange={(e) => setItemId(e.target.value)}>
          <option value="">{t('stock.day.chooseItem')}</option>
          {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </Select>
        <Select label={t('stock.adjust.kind')} value={kind} onChange={(e) => setKind(e.target.value as 'opening' | 'adjustment')}>
          <option value="adjustment">{t('stock.kind.adjustment')}</option>
          <option value="opening">{t('stock.kind.opening')}</option>
        </Select>
        {kind === 'adjustment' && (
          <Select label={t('stock.adjust.direction')} value={direction} onChange={(e) => setDirection(e.target.value as 'add' | 'remove')}>
            <option value="add">{t('stock.adjust.add')}</option>
            <option value="remove">{t('stock.adjust.remove')}</option>
          </Select>
        )}
        <TextField type="date" label={t('stock.adjust.date')} value={date} max={todayLocal()} error={err('date')}
          onChange={(e) => setDate(e.target.value)} />
        <TextField inputMode="decimal" label={unit ? t('stock.adjust.qtyIn', { unit }) : t('stock.day.qty')} value={qty}
          error={err('qty')} onChange={(e) => setQty(e.target.value)} />
        <TextField label={kind === 'adjustment' ? t('stock.adjust.noteRequired') : t('stock.adjust.note')} value={note}
          error={err('note')} onChange={(e) => setNote(e.target.value)} />
        {saved && (
          <p role="status" className="flex items-center gap-2 text-15 text-ink-2"><StatusDot tone="accent" />{t('stock.adjust.saved')}</p>
        )}
        <div className="flex flex-col gap-2 pt-2 sm:flex-row">
          <Button type="submit" variant="primary" className="flex-1">{t('stock.adjust.save')}</Button>
          <Button onClick={onDone}>{t('stock.adjust.close')}</Button>
        </div>
      </form>
    </div>
  )
}

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ItemRow } from './stockDay'
import { itemLedger, shiftDay, todayLocal } from './stockLedger'
import type { StockData } from './stockScreenData'
import DataTable from '../../ui/DataTable'
import { reportFileName } from '../../ui/tableExport'

interface LedgerLine {
  key: string
  date: string
  movement: string
  note: string
  qty: number | null
  balance: number
  testId: string
}

/** One item's ledger over a date range: opening, each movement with the balance after it, closing. */
export default function ItemLedgerView({ data, placeId, item, onBack }: {
  data: StockData; placeId: string; item: ItemRow; onBack(): void
}) {
  const { t } = useTranslation()
  const [to, setTo] = useState(todayLocal())
  const [from, setFrom] = useState(shiftDay(todayLocal(), -30))
  const unit = data.uoms.find((u) => u.code === item.uom_code)?.label ?? item.uom_code
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to
  const ledger = valid ? itemLedger(data.movements, placeId, item.id, from, to) : null
  const signed = (n: number) => (n > 0 ? `+${n}` : String(n))

  return (
    <div>
      <button type="button" className="min-h-12 rounded border border-slate-300 px-3" onClick={onBack}>{t('stock.back')}</button>
      <h2 className="mt-2 text-lg font-semibold">{item.name} <span className="text-sm font-normal text-slate-600">({unit})</span></h2>
      <div className="mt-2 flex flex-wrap gap-3">
        <label className="text-sm">{t('stock.from')}
          <input type="date" className="ml-2 rounded border border-slate-300 p-2" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="text-sm">{t('stock.to')}
          <input type="date" className="ml-2 rounded border border-slate-300 p-2" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      {!ledger ? <p role="alert" className="mt-3 text-red-700">{t('stock.badRange')}</p> : (
        <div className="mt-3">
          <DataTable<LedgerLine>
            testId="ledger"
            fileName={reportFileName(`${t('stock.ledger')} ${item.name}`, from, to)}
            rows={[
              { key: 'opening', date: from, movement: t('stock.opening'), note: '', qty: null, balance: ledger.opening, testId: 'ledger-opening' },
              ...ledger.entries.map((e) => ({
                key: e.id, date: e.date, movement: t(`stock.kind.${e.kind}`), note: e.note ?? '', qty: e.qty, balance: e.balance,
                testId: 'ledger-entry',
              })),
              { key: 'closing', date: to, movement: t('stock.closing'), note: '', qty: null, balance: ledger.closing, testId: 'ledger-closing' },
            ]}
            rowKey={(r) => r.key}
            rowProps={(r) => ({ 'data-testid': r.testId, className: r.testId === 'ledger-entry' ? '' : 'font-medium' })}
            columns={[
              { key: 'date', header: t('stock.date'), kind: 'date', value: (r) => r.date },
              { key: 'movement', header: t('stock.movement'), kind: 'text', value: (r) => r.movement },
              { key: 'note', header: t('stock.note'), kind: 'text', value: (r) => r.note },
              {
                key: 'qty', header: t('stock.qty'), kind: 'number', right: true, value: (r) => r.qty,
                render: (r) => (r.qty === null ? '' : signed(r.qty)),
              },
              { key: 'balance', header: t('stock.balance'), kind: 'number', right: true, value: (r) => r.balance },
            ]}
          />
        </div>
      )}
    </div>
  )
}

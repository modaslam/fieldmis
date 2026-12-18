import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ItemRow } from './stockDay'
import { itemLedger, shiftDay, todayLocal } from './stockLedger'
import type { StockData } from './stockScreenData'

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
        <table className="mt-3 w-full text-sm" data-testid="ledger">
          <thead>
            <tr className="text-left text-slate-600">
              <th className="py-1">{t('stock.date')}</th>
              <th>{t('stock.movement')}</th>
              <th className="text-right">{t('stock.qty')}</th>
              <th className="text-right">{t('stock.balance')}</th>
            </tr>
          </thead>
          <tbody>
            <tr className="font-medium" data-testid="ledger-opening">
              <td className="py-1">{from}</td><td>{t('stock.opening')}</td><td />
              <td className="text-right tabular-nums">{ledger.opening}</td>
            </tr>
            {ledger.entries.map((e) => (
              <tr key={e.id} className="border-t border-slate-100" data-testid="ledger-entry">
                <td className="py-1">{e.date}</td>
                <td>{t(`stock.kind.${e.kind}`)}{e.note ? <span className="block text-xs text-slate-600">{e.note}</span> : null}</td>
                <td className="text-right tabular-nums">{signed(e.qty)}</td>
                <td className="text-right tabular-nums">{e.balance}</td>
              </tr>
            ))}
            <tr className="border-t border-slate-300 font-medium" data-testid="ledger-closing">
              <td className="py-1">{to}</td><td>{t('stock.closing')}</td><td />
              <td className="text-right tabular-nums">{ledger.closing}</td>
            </tr>
          </tbody>
        </table>
      )}
    </div>
  )
}

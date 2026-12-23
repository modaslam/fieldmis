import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDayShort } from '../../core/dates'
import { formatNumber } from '../../core/placeSettings'
import type { ItemRow } from './stockDay'
import { itemLedger, shiftDay, todayLocal } from './stockLedger'
import type { StockData } from './stockScreenData'
import PageHeader from '../../ui/PageHeader'
import TextField from '../../ui/TextField'
import TotalRow from '../../ui/TotalRow'

const decimalsOf = (n: number) => (String(n).split('.')[1] ?? '').length

const head = 'py-2 text-13 font-normal text-ink-3'
const figureHead = `${head} pl-2 text-right`
const figureCell = 'py-2 pl-2 text-right text-15 text-ink-2'

/**
 * One item's ledger over a date range, ruled like the book: opening, each movement in the In or
 * the Out column with the balance after it, closing. The unit is in the subtitle, once.
 */
export default function ItemLedgerView({ data, placeId, item, onBack }: {
  data: StockData; placeId: string; item: ItemRow; onBack(): void
}) {
  const { t, i18n } = useTranslation()
  const [to, setTo] = useState(todayLocal())
  const [from, setFrom] = useState(shiftDay(todayLocal(), -30))
  const unit = data.uoms.find((u) => u.code === item.uom_code)?.label ?? item.uom_code
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to
  const ledger = valid ? itemLedger(data.movements, placeId, item.id, from, to) : null
  const day = (iso: string) => formatDayShort(iso, i18n.language, { year: true })
  // Every figure on the page has the same number of decimals, so the points line up down a column.
  const decimals = ledger ? Math.max(...[ledger.opening, ledger.closing, ...ledger.entries.flatMap((e) => [e.qty, e.balance])].map(decimalsOf)) : 0
  const figure = (n: number) => formatNumber(n, i18n.language, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })

  const line = (l: { key: string; testId: string; date: string; name: string; note?: string | null; qty?: number; balance: number }) => (
    <tr key={l.key} data-testid={l.testId} className="h-14 border-b border-rule">
      <td className="py-2 text-15 text-ink-2 max-md:hidden">{day(l.date)}</td>
      <td className="py-2 [overflow-wrap:anywhere]">
        <span className="block text-17 text-ink">{l.name}</span>
        <span className="block text-14 text-ink-3 md:hidden">{day(l.date)}</span>
        {l.note && <span className="block text-14 text-ink-3">{l.note}</span>}
      </td>
      <td data-testid="ledger-in" className={figureCell}>{l.qty !== undefined && l.qty > 0 ? figure(l.qty) : null}</td>
      <td data-testid="ledger-out" className={figureCell}>{l.qty !== undefined && l.qty < 0 ? figure(-l.qty) : null}</td>
      <td data-testid="ledger-balance" className={`py-2 pl-2 text-right text-17 ${l.balance < 0 ? 'text-red' : 'text-ink'}`}>{figure(l.balance)}</td>
    </tr>
  )

  const range = (
    <div className="grid w-full grid-cols-2 gap-3 md:w-80">
      <TextField type="date" dense label={t('stock.from')} value={from} onChange={(e) => setFrom(e.target.value)} />
      <TextField type="date" dense label={t('stock.to')} value={to} onChange={(e) => setTo(e.target.value)} />
    </div>
  )

  return (
    <div>
      <PageHeader title={item.name} subtitle={`${t('stock.ledger')} · ${unit}`} back={{ label: t('stock.back'), onClick: onBack }} actions={range} />
      {!ledger ? <p role="alert" className="text-15 text-red">{t('stock.badRange')}</p> : (
        <div data-testid="ledger">
          <table aria-label={`${t('stock.ledger')}: ${item.name}`} className="w-full table-fixed border-collapse border-t border-ink">
            <thead>
              <tr className="border-b border-rule">
                <th scope="col" className={`${head} w-36 text-left max-md:hidden`}>{t('stock.date')}</th>
                <th scope="col" className={`${head} text-left`}>{t('stock.movement')}</th>
                <th scope="col" className={`${figureHead} w-16 md:w-32`}>{t('stock.in')}</th>
                <th scope="col" className={`${figureHead} w-16 md:w-32`}>{t('stock.out')}</th>
                <th scope="col" className={`${figureHead} w-20 md:w-36`}>{t('stock.balance')}</th>
              </tr>
            </thead>
            <tbody>
              {line({ key: 'opening', testId: 'ledger-opening', date: from, name: t('stock.opening'), balance: ledger.opening })}
              {ledger.entries.map((e) => line({
                key: e.id, testId: 'ledger-entry', date: e.date, name: t(`stock.kind.${e.kind}`), note: e.note, qty: e.qty, balance: e.balance,
              }))}
            </tbody>
          </table>
          <TotalRow data-testid="ledger-closing" label={`${t('stock.closing')} · ${day(to)}`}
            figure={<span className={ledger.closing < 0 ? 'text-red' : undefined}>{figure(ledger.closing)}</span>} />
        </div>
      )}
    </div>
  )
}

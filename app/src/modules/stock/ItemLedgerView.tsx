import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ItemRow } from './stockDay'
import { itemLedger, shiftDay, todayLocal } from './stockLedger'
import type { StockData } from './stockScreenData'
import PageHeader from '../../ui/PageHeader'
import Row from '../../ui/Row'
import TextField from '../../ui/TextField'
import TotalRow from '../../ui/TotalRow'

/** One item's ledger over a date range: opening, each movement with the balance after it, closing. */
export default function ItemLedgerView({ data, placeId, item, onBack }: {
  data: StockData; placeId: string; item: ItemRow; onBack(): void
}) {
  const { t, i18n } = useTranslation()
  const [to, setTo] = useState(todayLocal())
  const [from, setFrom] = useState(shiftDay(todayLocal(), -30))
  const unit = data.uoms.find((u) => u.code === item.uom_code)?.label ?? item.uom_code
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to
  const ledger = valid ? itemLedger(data.movements, placeId, item.id, from, to) : null
  const signed = (n: number) => (n > 0 ? `+${n}` : String(n))
  const day = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number)
    return new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(y, m - 1, d))
  }
  const figure = (n: number) => <span className="tabular-nums">{n} <span className="inline-block w-20 text-left text-14 text-ink-2">{unit}</span></span>

  return (
    <div>
      <PageHeader title={item.name} subtitle={`${t('stock.ledger')} · ${unit}`} back={{ label: t('stock.back'), onClick: onBack }} />
      <div className="grid grid-cols-2 gap-3 pb-4">
        <TextField type="date" label={t('stock.from')} value={from} onChange={(e) => setFrom(e.target.value)} />
        <TextField type="date" label={t('stock.to')} value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      {!ledger ? <p role="alert" className="text-15 text-red">{t('stock.badRange')}</p> : (
        <div data-testid="ledger">
          <div className="border-t border-ink">
            <Row data-testid="ledger-opening" name={t('stock.opening')} sub={day(from)} trailing={figure(ledger.opening)} />
            {ledger.entries.map((e) => (
              <Row key={e.id} data-testid="ledger-entry" name={t(`stock.kind.${e.kind}`)}
                sub={[day(e.date), e.note].filter(Boolean).join(' · ')}
                note={<span className="text-ink">{signed(e.qty)}</span>}
                trailing={figure(e.balance)} />
            ))}
          </div>
          <TotalRow data-testid="ledger-closing" label={`${t('stock.closing')} · ${day(to)}`} figure={figure(ledger.closing)} />
        </div>
      )}
    </div>
  )
}

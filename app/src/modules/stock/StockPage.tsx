import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useAccess } from '../../core/AccessContext'
import { canAt } from '../../core/access'
import { useAuth } from '../../core/auth'
import { supabase } from '../../core/supabase'
import { useLive } from '../../core/useLive'
import type { LocalStore } from '../../sync/db'
import { localStoreFor } from '../../sync/localStore'
import { useOnline, useSyncStatus } from '../../sync/useSyncStatus'
import AdjustmentForm from './AdjustmentForm'
import ItemLedgerView from './ItemLedgerView'
import { balanceRows } from './stockLedger'
import Button from '../../ui/Button'
import PageHeader from '../../ui/PageHeader'
import Row from '../../ui/Row'
import Select from '../../ui/Select'
import Tabs from '../../ui/Tabs'
import { readLocalStockData, readServerStockData, type StockData } from './stockScreenData'

interface TypeRow { key: string; holds_stock?: boolean }

type Loaded = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; data: StockData }

export default function StockPage() {
  const { t } = useTranslation()
  const { session } = useAuth()
  const db = session ? localStoreFor(session.user.id) : null
  if (!db) return <p className="py-4">{t('layout.nothing')}</p>
  return <StockScreens db={db} />
}

function StockScreens({ db }: { db: LocalStore }) {
  const { t } = useTranslation()
  const { access, types, place: picked, reporting } = useAccess()
  const [chosen, setChosen] = useState<string | null>(null)
  const [openItem, setOpenItem] = useState<string | null>(null)
  const [categoryId, setCategoryId] = useState('')
  const [adjusting, setAdjusting] = useState(false)

  // Stock places: places of a type that holds stock, which the user may view stock at.
  const localTypes = useLive(() => db.table('place_type').toArray() as Promise<TypeRow[]>, [db])
  const holderTypes = useMemo(() => new Set((localTypes ?? []).filter((x) => x.holds_stock).map((x) => x.key)), [localTypes])
  const holders = useMemo(
    () => access.places.filter((p) => holderTypes.has(p.type_key)
      && (canAt(access, 'stock.view', p.id) || canAt(access, 'stock.adjust', p.id))),
    [access, holderTypes],
  )
  const place = holders.find((h) => h.id === chosen) ?? holders.find((h) => h.id === picked?.id) ?? holders[0] ?? null

  if (localTypes === undefined) return <p className="py-4">{t('layout.loading')}</p>
  if (!place) return <p className="py-4">{t('layout.nothing')}</p>
  const typeLabel = (key: string) => types.find((x) => x.key === key)?.label ?? ''

  // The top bar's place is the default. A picker here only chooses something else: a place the
  // user looks at stock for without reporting there.
  const others = holders.some((h) => !reporting.some((r) => r.id === h.id))
  const placeSwitch = holders.length > 1 && others ? (
    <Select label={t('stock.at')} value={place.id}
      onChange={(e) => { setChosen(e.target.value); setOpenItem(null); setAdjusting(false) }}>
      {holders.map((h) => <option key={h.id} value={h.id}>{typeLabel(h.type_key)} · {h.name}</option>)}
    </Select>
  ) : null

  return (
    <StockBody key={place.id} db={db} placeId={place.id} placeSwitch={placeSwitch}
      categoryId={categoryId} setCategoryId={setCategoryId}
      openItem={openItem} setOpenItem={setOpenItem}
      adjusting={adjusting} setAdjusting={setAdjusting} />
  )
}

interface BodyProps {
  db: LocalStore
  placeId: string
  placeSwitch: ReactNode
  categoryId: string
  setCategoryId(id: string): void
  openItem: string | null
  setOpenItem(id: string | null): void
  adjusting: boolean
  setAdjusting(on: boolean): void
}

function StockBody(p: BodyProps) {
  const { t } = useTranslation()
  const { access } = useAccess()
  const online = useOnline()
  const { unsent } = useSyncStatus(p.db)
  // The user's own place is read from the device; a place a manager looks
  // in from outside is read from the server.
  const own = canAt(access, 'daily.enter', p.placeId)
  const mayAdjust = canAt(access, 'stock.adjust', p.placeId)

  const local = useLive(own ? () => readLocalStockData(p.db, p.placeId) : null, [p.db, p.placeId, own])
  const [remote, setRemote] = useState<Loaded>({ kind: 'loading' })
  useEffect(() => {
    if (own || !online) return
    let live = true
    void readServerStockData(supabase, p.placeId)
      .then((data) => { if (live) setRemote({ kind: 'ready', data }) })
      .catch((e) => { console.warn('stock', e); if (live) setRemote({ kind: 'failed' }) })
    return () => { live = false }
    // `unsent` falling to nothing means our own write reached the server: read again.
  }, [own, online, p.placeId, unsent])

  const data: StockData | undefined = own ? local : remote.kind === 'ready' ? remote.data : undefined

  const header = (actions?: ReactNode) => <PageHeader title={t('nav.stock')} actions={actions} />
  if (!own && !online && !data) {
    return <>{header(p.placeSwitch)}<p role="status" className="text-15 text-ink-2">{t('stock.offlineServer')}</p></>
  }
  if (!own && remote.kind === 'failed' && !data) return <>{header(p.placeSwitch)}<p role="alert" className="text-15 text-red">{t('stock.failed')}</p></>
  if (!data) return <>{header(p.placeSwitch)}<p>{t('layout.loading')}</p></>

  const item = p.openItem ? data.items.find((i) => i.id === p.openItem) : undefined

  if (p.adjusting && mayAdjust) {
    return <AdjustmentForm db={p.db} data={data} placeId={p.placeId} onDone={() => p.setAdjusting(false)} />
  }
  if (item) return <ItemLedgerView data={data} placeId={p.placeId} item={item} onBack={() => p.setOpenItem(null)} />

  return (
    <div>
      {header(<>
        {p.placeSwitch}
        {mayAdjust && <Button onClick={() => p.setAdjusting(true)}>{t('stock.adjust.open')}</Button>}
      </>)}
      <div className="space-y-2 pb-3">
        {!own && !online && <p role="status" className="text-14 text-ink-2">{t('stock.offlineStale')}</p>}
        {!own && unsent > 0 && <p role="status" className="text-14 text-ink-2">{t('stock.waiting', { count: unsent })}</p>}
      </div>
      <BalanceList data={data} placeId={p.placeId} categoryId={p.categoryId} setCategoryId={p.setCategoryId} onOpen={p.setOpenItem} />
    </div>
  )
}

function BalanceList({ data, placeId, categoryId, setCategoryId, onOpen }: {
  data: StockData; placeId: string; categoryId: string; setCategoryId(id: string): void; onOpen(id: string): void
}) {
  const { t } = useTranslation()
  const { access } = useAccess()
  const rows = balanceRows({ ...data, places: access.places, placeId, categoryId })
  const categories = [...data.categories].sort((a, b) => a.sort - b.sort)
  const tabs = [{ id: '', label: t('stock.allCategories') }, ...categories.map((c) => ({ id: c.id, label: c.label }))]
  return (
    <Tabs tabs={tabs} value={categoryId} onChange={setCategoryId} label={t('stock.category')}>
      {rows.length === 0 ? <p className="pt-4 text-15 text-ink-2">{t('stock.noBalances')}</p> : (
        <ul aria-label={t('stock.balances')}>
          {rows.map((r) => (
            <li key={r.itemId} data-red={r.red ? 'true' : 'false'}>
              <Row data-testid={`balance-row-${r.itemId}`} onClick={() => onOpen(r.itemId)} name={r.name}
                sub={r.negative ? t('stock.negative') : r.low ? t('stock.low', { level: r.reorder }) : undefined}
                subTone={r.negative ? 'red' : 'amber'}
                trailing={
                  <span data-testid={`balance-${r.itemId}`} className={`tabular-nums ${r.negative ? 'text-red' : ''}`}>
                    {r.balance} <span className="inline-block w-20 text-left text-14 text-ink-2">{r.unit}</span>
                  </span>
                } />
            </li>
          ))}
        </ul>
      )}
    </Tabs>
  )
}

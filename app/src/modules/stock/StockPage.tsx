import { useEffect, useMemo, useState } from 'react'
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
import { readLocalStockData, readServerStockData, type StockData } from './stockScreenData'

interface TypeRow { key: string; holds_stock?: boolean }

type Loaded = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; data: StockData }

export default function StockPage() {
  const { t } = useTranslation()
  const { session } = useAuth()
  const db = session ? localStoreFor(session.user.id) : null
  if (!db) return <p className="p-4">{t('layout.nothing')}</p>
  return <StockScreens db={db} />
}

function StockScreens({ db }: { db: LocalStore }) {
  const { t } = useTranslation()
  const { access, types, place: picked } = useAccess()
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

  if (localTypes === undefined) return <p className="p-4">{t('layout.loading')}</p>
  if (!place) return <p className="p-4">{t('layout.nothing')}</p>
  const typeLabel = (key: string) => types.find((x) => x.key === key)?.label ?? ''

  return (
    <section className="mx-auto max-w-2xl p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{t('nav.stock')}</h1>
        {holders.length > 1 && (
          <label className="flex items-center gap-2 text-sm">
            <span>{typeLabel(place.type_key)}</span>
            <select className="rounded border border-slate-300 p-2" value={place.id}
              onChange={(e) => { setChosen(e.target.value); setOpenItem(null); setAdjusting(false) }}>
              {holders.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          </label>
        )}
      </div>
      <StockBody key={place.id} db={db} placeId={place.id} placeName={place.name}
        categoryId={categoryId} setCategoryId={setCategoryId}
        openItem={openItem} setOpenItem={setOpenItem}
        adjusting={adjusting} setAdjusting={setAdjusting} />
    </section>
  )
}

interface BodyProps {
  db: LocalStore
  placeId: string
  placeName: string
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

  if (!own && !online && !data) {
    return <p role="status" className="mt-4 text-slate-600">{t('stock.offlineServer')}</p>
  }
  if (!own && remote.kind === 'failed' && !data) return <p role="alert" className="mt-4 text-red-700">{t('stock.failed')}</p>
  if (!data) return <p className="mt-4">{t('layout.loading')}</p>

  const item = p.openItem ? data.items.find((i) => i.id === p.openItem) : undefined

  return (
    <div className="mt-3 space-y-4">
      {!own && !online && <p role="status" className="text-sm text-slate-600">{t('stock.offlineStale')}</p>}
      {!own && unsent > 0 && <p role="status" className="text-sm text-slate-600">{t('stock.waiting', { count: unsent })}</p>}
      {item ? (
        <ItemLedgerView data={data} placeId={p.placeId} item={item} onBack={() => p.setOpenItem(null)} />
      ) : (
        <BalanceList data={data} placeId={p.placeId} categoryId={p.categoryId} setCategoryId={p.setCategoryId} onOpen={p.setOpenItem} />
      )}
      {mayAdjust && (
        p.adjusting ? (
          <AdjustmentForm db={p.db} data={data} placeId={p.placeId} onDone={() => p.setAdjusting(false)} />
        ) : (
          <button type="button" className="min-h-12 w-full rounded border border-slate-400 px-3 font-medium"
            onClick={() => p.setAdjusting(true)}>{t('stock.adjust.open')}</button>
        )
      )}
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
  return (
    <div>
      <label className="flex items-center gap-2 text-sm">
        <span>{t('stock.category')}</span>
        <select className="rounded border border-slate-300 p-2" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          <option value="">{t('stock.allCategories')}</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </label>
      {rows.length === 0 ? <p className="mt-3">{t('stock.noBalances')}</p> : (
        <ul className="mt-3 divide-y divide-slate-200 rounded border border-slate-200" aria-label={t('stock.balances')}>
          {rows.map((r) => (
            <li key={r.itemId}>
              <button type="button" data-testid={`balance-row-${r.itemId}`} data-red={r.red ? 'true' : 'false'}
                className={`flex min-h-12 w-full items-center justify-between gap-2 px-3 py-2 text-left ${r.red ? 'bg-red-50 text-red-800' : ''}`}
                onClick={() => onOpen(r.itemId)}>
                <span>
                  <span className="block font-medium">{r.name}</span>
                  {r.negative ? <span className="text-xs font-semibold">{t('stock.negative')}</span>
                    : r.low ? <span className="text-xs font-semibold">{t('stock.low', { level: r.reorder })}</span> : null}
                </span>
                <span data-testid={`balance-${r.itemId}`} className="tabular-nums">{r.balance} {r.unit}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

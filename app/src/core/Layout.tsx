import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { visibleNav } from './access'
import { useAccess } from './AccessContext'
import { useAuth } from './auth'
import PlacePicker from './PlacePicker'
import LanguageSwitch from './LanguageSwitch'
import DailyPage from '../modules/daily/DailyPage'
import StockPage from '../modules/stock/StockPage'
import StockDay from '../modules/stock/StockDaySection'
import ProcurementPage from '../modules/procurement/ProcurementPage'
import WatchPage from '../modules/watch/WatchPage'
import CalendarPage from '../modules/watch/CalendarPage'
import MyPlacePage from '../modules/watch/MyPlacePage'
import AlertsPage from '../modules/watch/AlertsPage'
import AdminPage from '../modules/admin/AdminPage'
import OnlineOnly from '../ui/OnlineOnly'
import { localStoreFor } from '../sync/localStore'
import SyncStatus from './SyncStatus'
import RejectedPage from './RejectedPage'
import UpdatePrompt from './UpdatePrompt'
import UpdateRequired from './UpdateRequired'
import { isNativeApp } from './native'
import { useSyncStatus } from '../sync/useSyncStatus'
import NotificationBell from './NotificationBell'
import { reportPlaceOf, routeFor, targetOf, type NotificationRow } from './notifications'

export default function Layout() {
  const { t } = useTranslation()
  const { signOut, session } = useAuth()
  const db = session ? localStoreFor(session.user.id) : null
  const [showRejected, setShowRejected] = useState(false)
  const status = useSyncStatus(db)
  // Too old for the server: the blocking screen replaces every page and the menu.
  const blocked = status.updateRequired !== null
  const { access, ready, place, types, setPlaceId } = useAccess()
  const items = visibleNav(access)
  const [picked, setPicked] = useState<string | null>(null)
  // A day handed over by the calendar: the place and date the entry screen opens on.
  // n changes on every hand-over so the entry screen remounts on that day.
  const [opened, setOpened] = useState<{ day: string; n: number } | null>(null)
  const openDay = (placeId: string, day: string) => {
    setPlaceId(placeId)
    setOpened((cur) => ({ day, n: (cur?.n ?? 0) + 1 }))
    setPicked('daily')
  }
  // A tapped notification opens the day, the item's place or the alerts page.
  const openNotification = async (n: NotificationRow) => {
    const reportPlace = db ? await reportPlaceOf(db, n) : null
    const route = routeFor(access, targetOf(n, reportPlace))
    if (route.page === 'daily') return openDay(route.placeId, route.day)
    if (route.placeId) setPlaceId(route.placeId)
    setOpened(null)
    setPicked(route.page)
  }
  const pages: Record<string, ReactNode> = {
    daily: <DailyPage key={opened?.n ?? 0} initialDay={opened?.day} renderStock={(p) => <StockDay {...p} />} />,
    calendar: <OnlineOnly><CalendarPage onOpenDay={openDay} /></OnlineOnly>,
    myplace: <OnlineOnly><MyPlacePage /></OnlineOnly>,
    stock: <StockPage />,
    procurement: <ProcurementPage />,
    watch: <OnlineOnly><WatchPage /></OnlineOnly>,
    alerts: <OnlineOnly><AlertsPage /></OnlineOnly>,
    admin: <OnlineOnly><AdminPage /></OnlineOnly>,
  }
  const current = items.find((i) => i.key === picked) ?? items[0]
  const typeLabel = types.find((x) => x.key === place?.type_key)?.label
  // The label of the level the user's own assignment sits at, for "My ..." navigation.
  const ownPlace = access.places.find((p) => p.id === access.grants.find((g) => g.permission === 'daily.view')?.place_id)
  const ownType = types.find((x) => x.key === ownPlace?.type_key)?.label ?? ''

  const btn = (active: boolean) =>
    `px-3 py-3 text-sm ${active ? 'font-semibold text-slate-900' : 'text-slate-600'}`

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      {!blocked && <nav aria-label={t('layout.menu')}
        className="order-last flex justify-around border-t border-slate-200 bg-white md:order-first md:w-56 md:flex-col md:justify-start md:border-r md:border-t-0">
        {items.map((i) => (
          <button key={i.key} type="button" className={btn(i.key === current?.key)}
            aria-current={i.key === current?.key ? 'page' : undefined} onClick={() => { setPicked(i.key); setOpened(null) }}>
            {t(`nav.${i.key}`, { type: ownType })}
          </button>
        ))}
      </nav>}
      <div className="flex flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3">
          <div className="flex items-center gap-3">
            <span className="font-semibold">{t('app.name')}</span>
            {place && <span className="text-sm text-slate-600">{typeLabel} · {place.name}</span>}
          </div>
          <div className="flex items-center gap-2">
            {db ? <NotificationBell db={db} onOpen={(n) => void openNotification(n)} /> : null}
            <PlacePicker />
            <LanguageSwitch />
            <button type="button" className="rounded border border-slate-300 px-3 py-2 text-sm" onClick={() => void signOut()}>
              {t('auth.signOut')}
            </button>
          </div>
        </header>
        {/* The store app updates through the store: no service worker there. */}
        {!isNativeApp() && <UpdatePrompt />}
        <div className="border-b border-slate-200 px-3 py-2">
          <SyncStatus db={db} onShowRejected={() => setShowRejected(true)} />
        </div>
        <main className="flex-1">
          {showRejected && db ? <RejectedPage db={db} onBack={() => setShowRejected(false)} />
            : blocked ? <UpdateRequired status={status} />
            : !ready ? <p className="p-4">{t('layout.loading')}</p>
            : current ? pages[current.key] : <p className="p-4">{t('layout.nothing')}</p>}
        </main>
      </div>
    </div>
  )
}

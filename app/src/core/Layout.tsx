import { useState, type ReactNode } from 'react'
import { CalendarDays, ClipboardList, Ellipsis, FileText, LayoutDashboard, LogOut, MapPin, Package, Settings, TriangleAlert, type LucideIcon } from 'lucide-react'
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
import Button from '../ui/Button'
import Dialog from '../ui/Dialog'
import Icon from '../ui/Icon'
import BrandMark from './Brand'
import { useBrandName } from './brandName'
import { localStoreFor } from '../sync/localStore'
import SyncStatus from './SyncStatus'
import RejectedPage from './RejectedPage'
import UpdatePrompt from './UpdatePrompt'
import UpdateRequired from './UpdateRequired'
import { isNativeApp } from './native'
import { useSyncStatus } from '../sync/useSyncStatus'
import NotificationBell from './NotificationBell'
import { reportPlaceOf, routeFor, targetOf, type NotificationRow } from './notifications'

const ICONS: Record<string, LucideIcon> = {
  daily: ClipboardList, calendar: CalendarDays, myplace: MapPin, stock: Package,
  procurement: FileText, watch: LayoutDashboard, alerts: TriangleAlert, admin: Settings,
}
// The side bar groups what the user can see; a group label shows only when there is more than one group.
const GROUP: Record<string, string> = {
  daily: 'work', calendar: 'work', myplace: 'work', stock: 'stores', procurement: 'stores',
  watch: 'oversight', alerts: 'oversight', admin: 'setup',
}
const PHONE_BAR_MAX = 5

const focus = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink'

export default function Layout() {
  const { t } = useTranslation()
  const { signOut, session } = useAuth()
  const brandName = useBrandName()
  const [moreOpen, setMoreOpen] = useState(false)
  const db = session ? localStoreFor(session.user.id) : null
  const [showRejected, setShowRejected] = useState(false)
  const status = useSyncStatus(db)
  // Too old for the server: the blocking screen replaces every page and the menu.
  const blocked = status.updateRequired !== null
  const { access, ready, place, types, setPlaceId, reporting } = useAccess()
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

  const navLabel = (key: string) => t(`nav.${key}`, { type: ownType })
  const go = (key: string) => { setPicked(key); setOpened(null); setMoreOpen(false) }
  // At most five items in the phone bar: the fifth is always "More", which holds the rest and the language.
  // "More" is always there on phones: it also holds the language choice.
  const barItems = items.slice(0, PHONE_BAR_MAX - 1)
  const moreItems = items.slice(PHONE_BAR_MAX - 1)
  const groups = [...new Set(items.map((i) => GROUP[i.key]))]

  const barButton = (active: boolean) =>
    `flex min-h-15 flex-1 cursor-pointer flex-col items-center justify-center gap-1 text-12 active:bg-rule ${active ? 'font-semibold text-ink' : 'text-ink-3'} ${focus}`

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      {/* In the wrapper the page runs under the status bar: a paper strip keeps scrolled text from showing behind the clock. */}
      <div aria-hidden="true" className="fixed inset-x-0 top-0 z-30 h-[env(safe-area-inset-top)] bg-paper" />
      {!blocked && <nav aria-label={t('layout.menu')}
        className="hidden border-r border-rule-2 bg-surface md:flex md:w-56 md:shrink-0 md:flex-col">
        <div className="flex items-center gap-3 px-4 pt-6 pb-4">
          <BrandMark />
          <span className="min-w-0 text-15 font-semibold text-ink">{brandName}</span>
        </div>
        {groups.map((g) => (
          <div key={g}>
            {groups.length > 1 && <p className="px-4 pt-5 pb-1 text-13 text-ink-3">{t(`nav.group.${g}`)}</p>}
            {items.filter((i) => GROUP[i.key] === g).map((i) => {
              const on = i.key === current?.key
              return (
                <button key={i.key} type="button" aria-current={on ? 'page' : undefined} onClick={() => go(i.key)}
                  className={`block min-h-10 w-full cursor-pointer border-y px-4 text-left text-15 ${on ? 'border-rule-2 bg-paper font-semibold text-ink' : 'border-transparent text-ink-2 active:bg-rule'} ${focus}`}>
                  {navLabel(i.key)}
                </button>
              )
            })}
          </div>
        ))}
        <div className="mt-auto px-4 pt-6 pb-4"><LanguageSwitch hideLabel={false} className="w-full" /></div>
      </nav>}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-rule bg-paper px-4 pt-[max(0.25rem,env(safe-area-inset-top))] pb-0 md:gap-3 md:px-8 md:py-2">
          {/* One row: the place on the left with the sync state beside it (under it when the place is plain text). */}
          <div className={`flex min-w-0 flex-1 gap-x-4 ${reporting.length >= 2 ? 'items-center' : 'flex-col justify-center md:flex-row md:items-center'}`}>
            {reporting.length >= 2 ? <div className="min-w-0 flex-1 md:max-w-72"><PlacePicker /></div>
              : place && <span className="min-w-0 text-17 font-semibold text-ink [overflow-wrap:anywhere]">{typeLabel} · {place.name}</span>}
            <div className={`shrink-0 ${reporting.length >= 2 ? 'max-md:max-w-20' : ''}`}><SyncStatus db={db} onShowRejected={() => setShowRejected(true)} /></div>
          </div>
          <div className="flex shrink-0 items-center">
            {db ? <NotificationBell db={db} onOpen={(n) => void openNotification(n)} /> : null}
            <Button variant="quiet" aria-label={t('auth.signOut')} className="max-md:w-12 max-md:px-0" onClick={() => void signOut()}>
              <Icon icon={LogOut} className="md:hidden" /><span className="max-md:hidden">{t('auth.signOut')}</span>
            </Button>
          </div>
        </header>
        {/* The store app updates through the store: no service worker there. */}
        {!isNativeApp() && <UpdatePrompt />}
        {/* The page edge (design section 2): 16 on phones, 32 on wide screens, once for every screen. */}
        <main className="flex-1 px-4 md:px-8">
          {showRejected && db ? <RejectedPage db={db} onBack={() => setShowRejected(false)} />
            : blocked ? <UpdateRequired status={status} />
            : !ready ? <p className="py-4 text-16 text-ink-2">{t('layout.loading')}</p>
            : current ? pages[current.key] : <p className="py-4 text-16 text-ink-2">{t('layout.nothing')}</p>}
        </main>
      </div>
      {!blocked && <nav aria-label={t('layout.menu')}
        className="sticky bottom-0 z-10 flex border-t border-rule-2 bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">
        {barItems.map((i) => (
          <button key={i.key} type="button" className={barButton(i.key === current?.key)}
            aria-current={i.key === current?.key ? 'page' : undefined} onClick={() => go(i.key)}>
            <Icon icon={ICONS[i.key]} />
            <span>{navLabel(i.key)}</span>
          </button>
        ))}
        <button type="button" className={barButton(moreItems.some((i) => i.key === current?.key))}
          aria-haspopup="dialog" onClick={() => setMoreOpen(true)}>
          <Icon icon={Ellipsis} />
          <span>{t('layout.more')}</span>
        </button>
      </nav>}
      <Dialog open={moreOpen} onClose={() => setMoreOpen(false)} title={t('layout.more')}>
        <ul>
          {moreItems.map((i) => (
            <li key={i.key} className="border-b border-rule">
              <button type="button" aria-current={i.key === current?.key ? 'page' : undefined} onClick={() => go(i.key)}
                className={`flex min-h-14 w-full cursor-pointer items-center gap-3 text-left text-17 ${i.key === current?.key ? 'font-semibold' : ''} ${focus}`}>
                <Icon icon={ICONS[i.key]} />{navLabel(i.key)}
              </button>
            </li>
          ))}
        </ul>
        <div className="pt-4"><LanguageSwitch hideLabel={false} className="w-full" /></div>
      </Dialog>
    </div>
  )
}

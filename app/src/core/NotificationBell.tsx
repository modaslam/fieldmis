import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { LocalStore } from '../sync/db'
import { useLive } from './useLive'
import { formatDateTime } from './placeSettings'
import { kindOf, markRead, parseBody, type NotificationRow } from './notifications'

// The bell: the unread count from the local store, and the list of the user's
// notifications, newest first. Tapping one marks it read and hands it to the
// layout, which opens the day, item or page it points at.

interface Props {
  db: LocalStore
  onOpen: (n: NotificationRow) => void
}

export default function Notifications({ db, onOpen }: Props) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const all = useLive(
    () => db.table('notification').orderBy('created_at').reverse().toArray() as Promise<NotificationRow[]>,
    [db],
  )
  const unread = (all ?? []).filter((n) => !n.read_at).length
  const label = unread > 0 ? `${t('notify.bell')}, ${t('notify.unread', { count: unread })}` : t('notify.bell')

  return (
    <div className="relative">
      <button type="button" aria-label={label} aria-expanded={open} aria-controls="notifications-panel"
        className="flex items-center gap-1 rounded border border-slate-300 px-3 py-2 text-sm"
        onClick={() => setOpen((o) => !o)}>
        <span>{t('notify.bell')}</span>
        {unread > 0 ? (
          <span data-testid="notify-count" className="rounded-full bg-red-600 px-2 text-xs font-semibold text-white">{unread}</span>
        ) : null}
      </button>
      {open ? (
        <div id="notifications-panel" className="absolute right-0 z-10 mt-2 w-80 max-w-[90vw] rounded border border-slate-300 bg-white p-2 shadow">
          {all === undefined ? null : all.length === 0 ? (
            <p className="p-2 text-sm text-slate-600">{t('notify.empty')}</p>
          ) : (
            <ul className="max-h-96 overflow-y-auto">
              {all.map((n) => {
                const day = typeof parseBody(n).day === 'string' ? (parseBody(n).day as string) : null
                return (
                  <li key={n.id}>
                    <button type="button" data-testid={`notification-${n.id}`} data-unread={!n.read_at}
                      className={`w-full rounded px-2 py-2 text-left text-sm hover:bg-slate-100 ${n.read_at ? 'text-slate-600' : 'font-semibold text-slate-900'}`}
                      onClick={() => {
                        if (!n.read_at) void markRead(db, n.id)
                        setOpen(false)
                        onOpen(n)
                      }}>
                      <span className="block">{kindOf(n) ? t(n.title) : t('notify.other')}</span>
                      {day ? <span className="block text-xs text-slate-500">{t('notify.day', { day })}</span> : null}
                      <span className="block text-xs text-slate-500">{formatDateTime(new Date(n.created_at), i18n.language)}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  )
}

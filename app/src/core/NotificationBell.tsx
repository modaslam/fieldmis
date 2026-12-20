import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Bell } from 'lucide-react'
import Dialog from '../ui/Dialog'
import IconButton from '../ui/IconButton'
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
      <IconButton icon={Bell} label={label} aria-expanded={open} aria-controls="notifications-panel"
        onClick={() => setOpen((o) => !o)} />
      {unread > 0 ? (
        <span data-testid="notify-count" aria-hidden="true"
          className="pointer-events-none absolute top-1 right-1 min-w-4 rounded-sm bg-red px-1 text-center text-12 font-semibold text-surface">
          {unread}
        </span>
      ) : null}
      <Dialog open={open} onClose={() => setOpen(false)} title={t('notify.bell')}>
        <div id="notifications-panel">
          {all === undefined ? null : all.length === 0 ? (
            <p className="py-4 text-16 text-ink-2">{t('notify.empty')}</p>
          ) : (
            <ul>
              {all.map((n) => {
                const day = typeof parseBody(n).day === 'string' ? (parseBody(n).day as string) : null
                return (
                  <li key={n.id} className="border-b border-rule">
                    <button type="button" data-testid={`notification-${n.id}`} data-unread={!n.read_at}
                      className={`min-h-14 w-full cursor-pointer py-2 text-left text-16 active:bg-rule focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink ${n.read_at ? 'text-ink-2' : 'font-semibold text-ink'}`}
                      onClick={() => {
                        if (!n.read_at) void markRead(db, n.id)
                        setOpen(false)
                        onOpen(n)
                      }}>
                      <span className="block">{kindOf(n) ? t(n.title) : t('notify.other')}</span>
                      {day ? <span className="block text-14 font-normal text-ink-2">{t('notify.day', { day })}</span> : null}
                      <span className="block text-14 font-normal text-ink-3">{formatDateTime(new Date(n.created_at), i18n.language)}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </Dialog>
    </div>
  )
}

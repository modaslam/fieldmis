import { useTranslation } from 'react-i18next'
import type { LocalStore } from '../sync/db'
import { useSyncStatus } from '../sync/useSyncStatus'

/** Always-visible sync state: unsent count, last sent time, offline mark. */
export default function SyncStatus({ db, onShowRejected }: { db: LocalStore | null; onShowRejected: () => void }) {
  const { t, i18n } = useTranslation()
  const s = useSyncStatus(db)
  const last = s.lastSent
    ? new Date(s.lastSent).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' })
    : t('sync.never')
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
      {s.offline && <span className="rounded bg-amber-100 px-2 py-1 font-medium text-amber-900">{t('sync.offline')}</span>}
      <span>{t('sync.unsent', { count: s.unsent })}</span>
      <span>{t('sync.lastSent', { time: last })}</span>
      {s.rejected > 0 && (
        <button type="button" className="rounded bg-red-100 px-2 py-1 font-medium text-red-900" onClick={onShowRejected}>
          {t('sync.rejected', { count: s.rejected })}
        </button>
      )}
    </div>
  )
}

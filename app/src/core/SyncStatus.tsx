import { useTranslation } from 'react-i18next'
import Button from '../ui/Button'
import StatusDot from '../ui/StatusDot'
import { formatTime } from './placeSettings'
import type { LocalStore } from '../sync/db'
import { useSyncStatus } from '../sync/useSyncStatus'

/** Always-visible sync state in plain words: "All sent 14:32", "3 waiting to send", "Offline". */
export default function SyncStatus({ db, onShowRejected }: { db: LocalStore | null; onShowRejected: () => void }) {
  const { t, i18n } = useTranslation()
  const s = useSyncStatus(db)
  const time = s.lastSent ? formatTime(new Date(s.lastSent), i18n.language) : null
  const text = s.offline
    ? (s.unsent > 0 ? t('sync.offlineWaiting', { count: s.unsent }) : t('sync.offline'))
    : s.unsent > 0 ? t('sync.waiting', { count: s.unsent })
    : time ? t('sync.allSent', { time }) : t('sync.allSentNoTime')
  const tone = s.offline || s.unsent > 0 ? 'amber' : 'accent'
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 text-14 text-ink-2">
      <span className="flex items-center gap-2"><StatusDot tone={tone} />{text}</span>
      {s.rejected > 0 && (
        <Button variant="danger" size="small" onClick={onShowRejected}>
          {t('sync.rejected', { count: s.rejected })}
        </Button>
      )}
    </div>
  )
}

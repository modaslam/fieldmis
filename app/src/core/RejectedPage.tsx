import { useTranslation } from 'react-i18next'
import Button from '../ui/Button'
import EmptyState from '../ui/EmptyState'
import PageHeader from '../ui/PageHeader'
import Row from '../ui/Row'
import type { LocalStore } from '../sync/db'
import { discardRejected, listRejected } from '../sync/rejected'
import { syncNow } from '../sync/useSyncLoop'
import { useRejected } from '../sync/useSyncStatus'
import { refusalText } from './refusal'
import { formatDateTime } from './placeSettings'

/** Writes the server refused, with its reason, and a button to discard each. */
export default function RejectedPage({ db, onBack }: { db: LocalStore; onBack: () => void }) {
  const { t, i18n } = useTranslation()
  const rows = useRejected(db, listRejected)
  return (
    <section className="px-4 pb-8 md:px-8">
      <PageHeader title={t('sync.rejectedTitle')} back={{ label: t('sync.back'), onClick: onBack }} />
      {rows.length === 0 ? (
        <EmptyState>{t('sync.noRejected')}</EmptyState>
      ) : (
        <ul className="border-t border-ink">
          {rows.map((r) => {
            const text = refusalText(t, i18n, r)
            return (
              <li key={r.seq}>
                <Row
                  name={`${text.table} · ${formatDateTime(new Date(r.created_at), i18n.language)}`}
                  sub={<>{text.reason}{text.detail && <><br />{text.detail}</>}</>}
                  subTone="red"
                  trailing={
                    <Button variant="plain" size="small" className="max-md:h-12"
                      onClick={() => void discardRejected(db, r.seq!).then(syncNow)}>
                      {t('sync.discard')}
                    </Button>
                  }
                />
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
